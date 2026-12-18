import { and, asc, desc, eq, gte, lte, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { dayDiff, isDay, monthRange, todayIST } from "../../shared/dates";
import { overUsed } from "../../shared/land";
import { can } from "../../shared/permissions";
import { aidClaimSchema, aidReceiveSchema, cancelSchema, landPatchSchema, landSchema } from "../../shared/schemas";
import type { AidClaim, LandParcel } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { fileChange, filesOf, linkFiles } from "../db/files";
import { aidClaims, attachments, landParcels, places } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { pageLimit, sortOf, type SortWay } from "../paging";
import { body } from "../validate";
import { cattleRegister } from "./cattle";

type Parcel = typeof landParcels.$inferSelect;
type Claim = typeof aidClaims.$inferSelect;

/** Claims by their period, or by the money they ask for. */
const CLAIM_SORTS: Record<"period" | "amount", SortWay<Claim>> = {
  period: { by: [aidClaims.fromDate, aidClaims.createdAt, aidClaims.id], key: (r) => [r.fromDate, r.createdAt, r.id] },
  amount: {
    by: [aidClaims.expectedPaise, aidClaims.fromDate, aidClaims.createdAt, aidClaims.id],
    key: (r) => [r.expectedPaise, r.fromDate, r.createdAt, r.id],
  },
};

/**
 * Land papers (7/12, deeds, lease and gift papers) can carry owners' and donors' private details,
 * so only those who keep the land and the trustees and treasurer (who see the history) may open them.
 * Everyone else sees that papers are kept, not the papers.
 */
export const maySeeLandPapers = (auth: Auth): boolean => can(auth.permissions, "land.manage") || can(auth.permissions, "audit.view");

const toParcel = (r: Parcel, files: { id: string; entity: string | null; entityId: string | null }[], seesPapers: boolean): LandParcel => {
  const papers = filesOf(files, "land", r.id);
  return {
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
    boundary: r.boundary ?? null,
    isActive: r.isActive,
    attachmentIds: seesPapers ? papers : [],
    paperCount: papers.length,
  };
};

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

/** New land, or land moved to another place, must be at a place that is in use. */
async function assertPlace(db: DB, id: string, mustBeActive = false) {
  const [row] = await db.select({ isActive: places.isActive }).from(places).where(eq(places.id, id));
  if (!row) throw new ApiError(400, "invalid_input");
  if (mustBeActive && !row.isActive) throw new ApiError(400, "place_inactive");
}

/** What the register says a period should bring: aided animals, day by day, at today's rate. */
async function expectedAid(db: DB, placeId: string | null, from: string, to: string) {
  const { aid } = await cattleRegister(db, placeId, from, to);
  return { animalDays: aid.animalDays, ratePaise: aid.ratePaise, expectedPaise: aid.expectedPaise };
}

/** Claims that hold these days for this place (or for all places). Refused claims hold nothing. */
async function overlapping(db: DB, placeId: string | null, from: string, to: string, except?: string) {
  const open = await db
    .select({ id: aidClaims.id, placeId: aidClaims.placeId })
    .from(aidClaims)
    .where(and(ne(aidClaims.status, "rejected"), lte(aidClaims.fromDate, to), gte(aidClaims.toDate, from)));
  // A claim for all places covers each place too.
  return open.some((o) => o.id !== except && (!o.placeId || !placeId || o.placeId === placeId));
}

/**
 * A claim is made for whole months that are over: from the 1st of a month to the last day of the same
 * or a later month (at most a year), and it is made after the period ended.
 */
function assertClaimPeriod(input: { fromDate: string; toDate: string; appliedOn: string }) {
  const today = todayIST();
  const { fromDate, toDate } = input;
  if (input.appliedOn > today) throw new ApiError(400, "date_in_future");
  if (monthRange(fromDate.slice(0, 7)).from !== fromDate || monthRange(toDate.slice(0, 7)).to !== toDate) {
    throw new ApiError(400, "aid_whole_months");
  }
  if (dayDiff(fromDate, toDate) > 366) throw new ApiError(400, "invalid_date");
  if (toDate >= today) throw new ApiError(400, "aid_not_finished");
  if (input.appliedOn <= toDate) throw new ApiError(400, "aid_applied_early");
}

export const landRoutes = new Hono<AppEnv>()
  // ---- Land: every member can read it

  .get("/land", async (c) => {
    const db = c.get("db");
    const seesPapers = maySeeLandPapers(c.get("auth"));
    const [rows, files] = await Promise.all([
      db.select().from(landParcels).orderBy(asc(landParcels.createdAt)),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .where(eq(attachments.entity, "land")),
    ]);
    return c.json(rows.map((r) => toParcel(r, files, seesPapers)));
  })

  .post("/land", requirePermission("land.manage"), body(landSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, ...input } = c.req.valid("json");
    await assertPlace(db, input.placeId, true);
    if (overUsed(input, input.uses)) throw new ApiError(400, "land_overused");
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
    if (patch.placeId && patch.placeId !== row.placeId) await assertPlace(db, patch.placeId, true);
    const after = { ...row, ...patch };
    if (overUsed(after, after.uses)) throw new ApiError(400, "land_overused");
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
    if (parsed.data.placeId) await assertPlace(c.get("db"), parsed.data.placeId);
    return c.json(await expectedAid(c.get("db"), parsed.data.placeId, parsed.data.fromDate, parsed.data.toDate));
  })

  // Whether these days are already in another claim, so the form can say so before it is filled in.
  .get("/aid/taken", async (c) => {
    const placeId = c.req.query("placeId") || null;
    const from = c.req.query("from") ?? "";
    const to = c.req.query("to") ?? "";
    if (!isDay(from) || !isDay(to) || from > to) throw new ApiError(400, "invalid_date");
    return c.json({ taken: await overlapping(c.get("db"), placeId, from, to) });
  })

  // Claims a page at a time, newest period first: `status=applied` for those still waiting,
  // `status=done` for those that came or were refused. Every page carries the totals of all claims.
  .get("/aid/claims", async (c) => {
    const db = c.get("db");
    const status = c.req.query("status");
    const limit = pageLimit(c.req.query("limit"));
    const order = sortOf(CLAIM_SORTS, "period", { sort: c.req.query("sort"), dir: c.req.query("dir") });
    const [rows, [totals]] = await Promise.all([
      db
        .select()
        .from(aidClaims)
        .where(
          and(
            status === "applied" ? eq(aidClaims.status, "applied") : status === "done" ? ne(aidClaims.status, "applied") : undefined,
            order.after(c.req.query("cursor")),
          ),
        )
        .orderBy(...order.orderBy)
        .limit(limit + 1),
      db
        .select({
          waitingCount: sql<number>`coalesce(sum(case when ${aidClaims.status} = 'applied' then 1 else 0 end), 0)`,
          waitingPaise: sql<number>`coalesce(sum(case when ${aidClaims.status} = 'applied' then ${aidClaims.expectedPaise} else 0 end), 0)`,
          receivedPaise: sql<number>`coalesce(sum(case when ${aidClaims.status} = 'received' then ${aidClaims.receivedPaise} else 0 end), 0)`,
          count: sql<number>`count(*)`,
        })
        .from(aidClaims),
    ]);
    const page = order.page(rows, limit);
    return c.json({
      items: page.items.map(toClaim),
      next: page.next,
      totals: totals ?? { waitingCount: 0, waitingPaise: 0, receivedPaise: 0, count: 0 },
    });
  })

  .get("/aid/:id", async (c) => {
    const [row] = await c.get("db").select().from(aidClaims).where(eq(aidClaims.id, c.req.param("id")));
    if (!row) throw notFound();
    return c.json(toClaim(row));
  })

  .post("/aid", requirePermission("aid.manage"), body(aidClaimSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    assertClaimPeriod(input);
    // A place switched off since can still be claimed for the months it had animals.
    if (input.placeId) await assertPlace(db, input.placeId);
    // The same days must not be claimed twice.
    if (await overlapping(db, input.placeId, input.fromDate, input.toDate)) throw new ApiError(400, "aid_overlap");
    // The claim keeps the numbers it was made with, even if the register is corrected later.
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
    if (input.receivedOn < row.appliedOn) throw new ApiError(400, "aid_received_early");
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
    // Money that came is first taken back (undo), so a refusal never hides a payment that was entered.
    if (row.status !== "applied") throw new ApiError(400, "aid_closed");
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
  })

  // Back to "money still to come": the money was entered by mistake, or the refusal was.
  .post("/aid/:id/undo", requirePermission("aid.manage"), body(cancelSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(aidClaims).where(eq(aidClaims.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "applied") throw new ApiError(400, "aid_closed");
    // A refused claim gave its days back; if another claim has taken them since, it cannot come back.
    if (row.status === "rejected" && (await overlapping(db, row.placeId, row.fromDate, row.toDate, row.id))) {
      throw new ApiError(400, "aid_overlap");
    }
    const { reason } = c.req.valid("json");
    await db.batch([
      db
        .update(aidClaims)
        .set({ status: "applied", receivedPaise: null, receivedOn: null, rejectReason: null, updatedAt: Date.now() })
        .where(eq(aidClaims.id, row.id)),
      audit(c, {
        action: "update",
        entity: "aid_claim",
        entityId: row.id,
        before: { status: row.status, receivedPaise: row.receivedPaise, receivedOn: row.receivedOn, rejectReason: row.rejectReason },
        after: { status: "applied", receivedPaise: null, receivedOn: null, rejectReason: null, cancelReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });
