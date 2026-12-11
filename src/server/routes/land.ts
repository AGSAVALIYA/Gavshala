import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { aidEstimate, dailyCounts } from "../../shared/cattle";
import { dayDiff, todayIST } from "../../shared/dates";
import { aidClaimSchema, aidReceiveSchema, cancelSchema, landPatchSchema, landSchema } from "../../shared/schemas";
import type { AidClaim, LandParcel } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { fileChange, filesOf, linkFiles } from "../db/files";
import { aidClaims, attachments, cattleMovements, landParcels, masterItems, places } from "../db/schema";
import type { AppEnv, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";
import { readSettings } from "./lists";

type Parcel = typeof landParcels.$inferSelect;
type Claim = typeof aidClaims.$inferSelect;

const toParcel = (r: Parcel, files: { id: string; entity: string | null; entityId: string | null }[]): LandParcel => ({
  id: r.id,
  placeId: r.placeId,
  name: r.name,
  surveyNo: r.surveyNo,
  village: r.village,
  areaValue: r.areaValue,
  areaUnit: r.areaUnit,
  ownership: r.ownership,
  fromWhom: r.fromWhom,
  note: r.note,
  uses: r.uses,
  isActive: r.isActive,
  attachmentIds: filesOf(files, "land", r.id),
});

const toClaim = (r: Claim): AidClaim => ({
  id: r.id,
  placeId: r.placeId,
  fromDate: r.fromDate,
  toDate: r.toDate,
  animalDays: r.animalDays,
  ratePaise: r.ratePaise,
  expectedPaise: r.expectedPaise,
  appliedOn: r.appliedOn,
  applicationNo: r.applicationNo,
  status: r.status,
  receivedPaise: r.receivedPaise,
  receivedOn: r.receivedOn,
  rejectReason: r.rejectReason,
  note: r.note,
});

async function assertPlace(db: DB, id: string) {
  const [row] = await db.select({ id: places.id }).from(places).where(eq(places.id, id));
  if (!row) throw new ApiError(400, "invalid_input");
}

/** What the register says a period should bring: aided animals, day by day, at today's rate. */
async function expectedAid(db: DB, placeId: string | null, from: string, to: string) {
  const live = isNull(cattleMovements.cancelledAt);
  const delta = sql<number>`sum(${cattleMovements.count} * ${cattleMovements.sign})`;
  const place = placeId ? eq(cattleMovements.placeId, placeId) : undefined;
  const [before, during, types, stored] = await Promise.all([
    db
      .select({ typeId: cattleMovements.typeId, delta })
      .from(cattleMovements)
      .where(and(live, place, lt(cattleMovements.date, from)))
      .groupBy(cattleMovements.typeId),
    db
      .select({ date: cattleMovements.date, typeId: cattleMovements.typeId, delta })
      .from(cattleMovements)
      .where(and(live, place, gte(cattleMovements.date, from), lte(cattleMovements.date, to)))
      .groupBy(cattleMovements.date, cattleMovements.typeId),
    db.select().from(masterItems).where(eq(masterItems.list, "cattle_type")),
    readSettings(db),
  ]);
  const ratePaise = stored.aidRatePaise;
  const days = dailyCounts(Object.fromEntries(before.map((r) => [r.typeId, r.delta])), during, from, to);
  const aided = new Set(types.filter((t) => t.flags.aid).map((t) => t.id));
  const { animalDays, amountPaise } = aidEstimate(days, aided, ratePaise, stored.aidMaxAnimals);
  return { animalDays, ratePaise, expectedPaise: amountPaise };
}

export const landRoutes = new Hono<AppEnv>()
  // ---- Land: every member can read it

  .get("/land", async (c) => {
    const db = c.get("db");
    const [rows, files] = await Promise.all([
      db.select().from(landParcels).orderBy(asc(landParcels.createdAt)),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .where(eq(attachments.entity, "land")),
    ]);
    return c.json(rows.map((r) => toParcel(r, files)));
  })

  .post("/land", requirePermission("land.manage"), body(landSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, ...input } = c.req.valid("json");
    await assertPlace(db, input.placeId);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(landParcels).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...linkFiles(db, auth, "land", id, attachmentIds),
      audit(c, { action: "create", entity: "land", entityId: id, after: { ...input, photos: attachmentIds.length } }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/land/:id", requirePermission("land.manage"), body(landPatchSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [row] = await db.select().from(landParcels).where(eq(landParcels.id, c.req.param("id")));
    if (!row) throw notFound();
    const { attachmentIds, ...patch } = c.req.valid("json");
    if (patch.placeId) await assertPlace(db, patch.placeId);
    const papers = await fileChange(db, auth, "land", row.id, attachmentIds);
    const diff = changed({ ...row, photos: papers.before }, { ...patch, photos: papers.after });
    if (!diff && !papers.touched) return c.json({ ok: true });
    await db.batch([
      db.update(landParcels).set({ ...patch, updatedAt: Date.now() }).where(eq(landParcels.id, row.id)),
      ...papers.statements,
      audit(c, { action: "update", entity: "land", entityId: row.id, ...(diff ?? { after: {} }) }),
    ]);
    return c.json({ ok: true });
  })

  // ---- Government aid: what was applied for, what came

  .get("/aid", async (c) => {
    const rows = await c.get("db").select().from(aidClaims).orderBy(desc(aidClaims.fromDate), desc(aidClaims.createdAt));
    return c.json(rows.map(toClaim));
  })

  // What a period would bring, before the claim is saved.
  .get("/aid/expected", async (c) => {
    const parsed = aidClaimSchema.safeParse({
      placeId: c.req.query("placeId") || null,
      fromDate: c.req.query("from"),
      toDate: c.req.query("to"),
      appliedOn: todayIST(),
    });
    if (!parsed.success || dayDiff(parsed.data.fromDate, parsed.data.toDate) > 366) throw new ApiError(400, "invalid_date");
    return c.json(await expectedAid(c.get("db"), parsed.data.placeId, parsed.data.fromDate, parsed.data.toDate));
  })

  .post("/aid", requirePermission("aid.manage"), body(aidClaimSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    const today = todayIST();
    if (input.toDate > today || input.appliedOn > today) throw new ApiError(400, "date_in_future");
    if (dayDiff(input.fromDate, input.toDate) > 366) throw new ApiError(400, "invalid_date");
    if (input.placeId) await assertPlace(db, input.placeId);
    // The same days must not be claimed twice. A claim for all places covers each place too.
    const open = await db
      .select({ placeId: aidClaims.placeId })
      .from(aidClaims)
      .where(and(ne(aidClaims.status, "rejected"), lte(aidClaims.fromDate, input.toDate), gte(aidClaims.toDate, input.fromDate)));
    if (open.some((o) => !o.placeId || !input.placeId || o.placeId === input.placeId)) throw new ApiError(400, "aid_overlap");
    const worked = await expectedAid(db, input.placeId, input.fromDate, input.toDate);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(aidClaims).values({ id, ...input, ...worked, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "aid_claim", entityId: id, after: { ...input, ...worked } }),
    ]);
    return c.json({ id, ...worked }, 201);
  })

  // The money came (all of it or less than expected).
  .post("/aid/:id/receive", requirePermission("aid.manage"), body(aidReceiveSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(aidClaims).where(eq(aidClaims.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status !== "applied") throw new ApiError(400, "aid_closed");
    const input = c.req.valid("json");
    if (input.receivedOn > todayIST()) throw new ApiError(400, "date_in_future");
    await db.batch([
      db.update(aidClaims).set({ ...input, status: "received", updatedAt: Date.now() }).where(eq(aidClaims.id, row.id)),
      audit(c, {
        action: "update",
        entity: "aid_claim",
        entityId: row.id,
        before: { status: row.status, receivedPaise: null, receivedOn: null },
        after: { status: "received", ...input },
      }),
    ]);
    return c.json({ ok: true });
  })

  // The claim was refused, or it was entered by mistake.
  .post("/aid/:id/reject", requirePermission("aid.manage"), body(cancelSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(aidClaims).where(eq(aidClaims.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "rejected") throw new ApiError(400, "already_cancelled");
    const { reason } = c.req.valid("json");
    await db.batch([
      db
        .update(aidClaims)
        .set({ status: "rejected", rejectReason: reason, receivedPaise: null, receivedOn: null, updatedAt: Date.now() })
        .where(eq(aidClaims.id, row.id)),
      audit(c, {
        action: "reject",
        entity: "aid_claim",
        entityId: row.id,
        before: { status: row.status, receivedPaise: row.receivedPaise },
        after: { status: "rejected", rejectReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });
