import { and, desc, eq, gte, isNull, lt, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { dailyCounts, lowestFrom } from "../../shared/cattle";
import { daysBetween, isDay, todayIST } from "../../shared/dates";
import { can } from "../../shared/permissions";
import { cancelSchema, cattleEntrySchema, cattleMoveSchema } from "../../shared/schemas";
import type { CattleDaily, CattleEntry, CattleSummary } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit } from "../db/audit";
import { filesOf, linkFiles } from "../db/files";
import { personOfLogin } from "../db/lookup";
import { attachments, cattleMovements, masterItems, places } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";

type Row = typeof cattleMovements.$inferSelect;

const live = isNull(cattleMovements.cancelledAt);
const delta = sql<number>`sum(${cattleMovements.count} * ${cattleMovements.sign})`;

function dayParam(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!isDay(value)) throw new ApiError(400, "invalid_date");
  return value;
}

/** The person who made an entry may cancel it the same day; later, only a manager. */
function mayCancel(auth: Auth, row: Row): boolean {
  if (row.cancelledAt) return false;
  if (can(auth.permissions, "cattle.manage")) return true;
  return row.createdBy === auth.userId && todayIST(row.createdAt) === todayIST();
}

async function toEntries(db: DB, auth: Auth, rows: Row[]): Promise<CattleEntry[]> {
  const personOf = await personOfLogin(db);
  // Few entries carry a photo, so the whole short list of cattle photos is read once.
  const files = rows.length
    ? await db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .where(eq(attachments.entity, "cattle"))
    : [];
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    placeId: r.placeId,
    typeId: r.typeId,
    sign: r.sign === 1 ? 1 : -1,
    count: r.count,
    reasonId: r.reasonId,
    note: r.note,
    transferId: r.transferId,
    createdAt: r.createdAt,
    byPersonId: personOf(r.createdBy),
    cancelledAt: r.cancelledAt,
    cancelledByPersonId: personOf(r.cancelledBy),
    cancelReason: r.cancelReason,
    canCancel: mayCancel(auth, r),
    attachmentIds: filesOf(files, "cattle", r.id),
  }));
}

/** The fewest animals of one type at one place on `from` or any later day. */
async function lowestCount(db: DB, placeId: string, typeId: string, from: string): Promise<number> {
  const changes = await db
    .select({ date: cattleMovements.date, delta })
    .from(cattleMovements)
    .where(and(live, eq(cattleMovements.placeId, placeId), eq(cattleMovements.typeId, typeId)))
    .groupBy(cattleMovements.date);
  return lowestFrom(changes, from);
}

async function assertEnough(db: DB, placeId: string, typeId: string, from: string, needed: number) {
  const have = await lowestCount(db, placeId, typeId, from);
  if (have < needed) throw new ApiError(400, "not_enough_animals", { have: Math.max(have, 0) });
}

async function assertPlace(db: DB, id: string) {
  const [row] = await db.select({ id: places.id }).from(places).where(and(eq(places.id, id), eq(places.isActive, true)));
  if (!row) throw new ApiError(400, "invalid_input");
}

async function listItem(db: DB, id: string, list: string) {
  const [row] = await db
    .select()
    .from(masterItems)
    .where(and(eq(masterItems.id, id), eq(masterItems.list, list), eq(masterItems.isActive, true)));
  if (!row) throw new ApiError(400, "invalid_input");
  return row;
}

function assertNotFuture(date: string) {
  if (date > todayIST()) throw new ApiError(400, "date_in_future");
}

export const cattleRoutes = new Hono<AppEnv>()
  // How many animals there are on a day, by place and type.
  .get("/cattle/summary", async (c) => {
    const date = dayParam(c.req.query("date")) ?? todayIST();
    const rows = await c
      .get("db")
      .select({ placeId: cattleMovements.placeId, typeId: cattleMovements.typeId, count: delta })
      .from(cattleMovements)
      .where(and(live, lte(cattleMovements.date, date)))
      .groupBy(cattleMovements.placeId, cattleMovements.typeId);
    const out: CattleSummary = { date, rows: rows.filter((r) => r.count !== 0) };
    return c.json(out);
  })

  // The day-wise register for a date range, for one place or all together.
  .get("/cattle/daily", async (c) => {
    const db = c.get("db");
    const from = dayParam(c.req.query("from"));
    const to = dayParam(c.req.query("to"));
    const placeId = c.req.query("placeId");
    if (!from || !to || from > to || daysBetween(from, to).length > 366) {
      throw new ApiError(400, "invalid_date");
    }
    const place = placeId ? eq(cattleMovements.placeId, placeId) : undefined;
    const [before, during] = await Promise.all([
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
    ]);
    const opening = Object.fromEntries(before.map((r) => [r.typeId, r.delta]));
    const out: CattleDaily = { from, to, days: dailyCounts(opening, during, from, to) };
    return c.json(out);
  })

  .get("/cattle/entries", async (c) => {
    const db = c.get("db");
    const limit = Math.min(Number(c.req.query("limit")) || 30, 500);
    const rows = await db
      .select()
      .from(cattleMovements)
      .orderBy(desc(cattleMovements.date), desc(cattleMovements.createdAt))
      .limit(limit);
    return c.json(await toEntries(db, c.get("auth"), rows));
  })

  .get("/cattle/entries/:id", async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(cattleMovements).where(eq(cattleMovements.id, c.req.param("id")));
    if (!row) throw notFound();
    const [entry] = await toEntries(db, c.get("auth"), [row]);
    return c.json(entry);
  })

  .post("/cattle/entries", requirePermission("cattle.record"), body(cattleEntrySchema), async (c) => {
    const db = c.get("db");
    const { direction, attachmentIds, ...input } = c.req.valid("json");
    assertNotFuture(input.date);
    await assertPlace(db, input.placeId);
    await listItem(db, input.typeId, "cattle_type");
    const reason = await listItem(db, input.reasonId, direction === "in" ? "cattle_in" : "cattle_out");
    // Moves between places have their own screen, which writes both sides.
    if (reason.key === "transfer") throw new ApiError(400, "invalid_input");
    if (direction === "out") {
      await assertEnough(db, input.placeId, input.typeId, input.date, input.count);
    }

    const id = crypto.randomUUID();
    const values = {
      id,
      ...input,
      sign: direction === "in" ? 1 : -1,
      createdAt: Date.now(),
      createdBy: c.get("auth").userId,
    };
    await db.batch([
      db.insert(cattleMovements).values(values),
      ...linkFiles(db, c.get("auth"), "cattle", id, attachmentIds),
      audit(c, {
        action: "create",
        entity: "cattle_entry",
        entityId: id,
        after: { ...input, direction, ...(attachmentIds.length ? { photos: attachmentIds.length } : {}) },
      }),
    ]);
    return c.json({ id }, 201);
  })

  // Moving animals between two places is one action that writes both sides.
  .post("/cattle/moves", requirePermission("cattle.record"), body(cattleMoveSchema), async (c) => {
    const db = c.get("db");
    const { fromPlaceId, toPlaceId, ...input } = c.req.valid("json");
    assertNotFuture(input.date);
    if (fromPlaceId === toPlaceId) throw new ApiError(400, "same_place");
    await assertPlace(db, fromPlaceId);
    await assertPlace(db, toPlaceId);
    await listItem(db, input.typeId, "cattle_type");
    await assertEnough(db, fromPlaceId, input.typeId, input.date, input.count);
    const reasons = await db
      .select({ id: masterItems.id, list: masterItems.list })
      .from(masterItems)
      .where(eq(masterItems.key, "transfer"));
    const outReason = reasons.find((r) => r.list === "cattle_out")?.id;
    const inReason = reasons.find((r) => r.list === "cattle_in")?.id;
    if (!outReason || !inReason) throw new ApiError(500, "server_error");

    const transferId = crypto.randomUUID();
    const common = { ...input, transferId, createdAt: Date.now(), createdBy: c.get("auth").userId };
    const outId = crypto.randomUUID();
    const inId = crypto.randomUUID();
    await db.batch([
      db.insert(cattleMovements).values({ ...common, id: outId, placeId: fromPlaceId, sign: -1, reasonId: outReason }),
      db.insert(cattleMovements).values({ ...common, id: inId, placeId: toPlaceId, sign: 1, reasonId: inReason }),
      audit(c, {
        action: "create",
        entity: "cattle_entry",
        entityId: outId,
        after: { ...input, fromPlaceId, toPlaceId, transferId },
      }),
    ]);
    return c.json({ id: outId }, 201);
  })

  .post("/cattle/entries/:id/cancel", body(cancelSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { reason } = c.req.valid("json");
    const [row] = await db.select().from(cattleMovements).where(eq(cattleMovements.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.cancelledAt) throw new ApiError(400, "already_cancelled");
    if (!mayCancel(auth, row)) throw new ApiError(403, "forbidden");

    // A move is cancelled as a whole, both places together.
    const rows = row.transferId
      ? await db.select().from(cattleMovements).where(eq(cattleMovements.transferId, row.transferId))
      : [row];
    // Taking back animals that came in must not leave any later day below zero.
    for (const r of rows) {
      if (r.sign === 1) await assertEnough(db, r.placeId, r.typeId, r.date, r.count);
    }
    const ids = rows.map((r) => r.id);
    await db.batch([
      db
        .update(cattleMovements)
        .set({ cancelledAt: Date.now(), cancelledBy: auth.userId, cancelReason: reason })
        .where(or(...ids.map((id) => eq(cattleMovements.id, id)))),
      audit(c, { action: "cancel", entity: "cattle_entry", entityId: row.id, after: { cancelReason: reason } }),
    ]);
    return c.json({ ok: true });
  });
