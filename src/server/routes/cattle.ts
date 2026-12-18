import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { aidEstimate, lowestFrom, registerDays } from "../../shared/cattle";
import { addDays, daysBetween, isDay, todayIST } from "../../shared/dates";
import { can } from "../../shared/permissions";
import { cancelSchema, cattleEntrySchema, cattleMoveSchema } from "../../shared/schemas";
import type { CattleDaily, CattleEntry, CattleSummary } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit } from "../db/audit";
import { chunks } from "../db/chunks";
import { filesOf, linkFiles } from "../db/files";
import { personOfLogin } from "../db/lookup";
import { attachments, cattleMovements, masterItems, places } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { sortOf, type SortWay } from "../paging";
import { body } from "../validate";
import { readSettings } from "./lists";

type Row = typeof cattleMovements.$inferSelect;

const live = isNull(cattleMovements.cancelledAt);
const delta = sql<number>`sum(${cattleMovements.count} * ${cattleMovements.sign})`;

function dayParam(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!isDay(value)) throw new ApiError(400, "invalid_date");
  return value;
}

/**
 * Entries can be made this many days back, no further. Older days are closed: the register for them
 * has gone with claims and reports, and a wrong year typed by mistake would quietly change them all.
 */
export const OLDEST_ENTRY_DAYS = 366;

/**
 * The person who made an entry may cancel it the same day (while they still may record);
 * later, only someone who manages the cattle register.
 */
function mayCancel(auth: Auth, row: Row): boolean {
  if (row.cancelledAt) return false;
  if (can(auth.permissions, "cattle.manage")) return true;
  return can(auth.permissions, "cattle.record") && row.createdBy === auth.userId && todayIST(row.createdAt) === todayIST();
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
  // A move shows where the animals went to or came from, so the other half of each move is looked up.
  const transferIds = [...new Set(rows.flatMap((r) => (r.transferId ? [r.transferId] : [])))];
  const halves = (
    await Promise.all(
      chunks(transferIds, 1).map((ids) =>
        db
          .select({ id: cattleMovements.id, placeId: cattleMovements.placeId, transferId: cattleMovements.transferId })
          .from(cattleMovements)
          .where(inArray(cattleMovements.transferId, ids)),
      ),
    )
  ).flat();
  const other = (r: Row) => (r.transferId ? halves.find((h) => h.transferId === r.transferId && h.id !== r.id) : undefined);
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
    otherPlaceId: other(r)?.placeId ?? null,
    otherEntryId: other(r)?.id ?? null,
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

/**
 * New animals can only come to a place that is in use. Animals still at a place that was
 * switched off can still leave it or be moved away, so its count can be brought to zero.
 */
async function assertPlace(db: DB, id: string, mustBeActive: boolean) {
  const [row] = await db.select({ isActive: places.isActive }).from(places).where(eq(places.id, id));
  if (!row) throw new ApiError(400, "invalid_input");
  if (mustBeActive && !row.isActive) throw new ApiError(400, "place_inactive");
}

/** The same for kinds of animals: a hidden kind takes no new animals, but the ones there can leave. */
async function listItem(db: DB, id: string, list: string, mustBeActive = true) {
  const [row] = await db.select().from(masterItems).where(and(eq(masterItems.id, id), eq(masterItems.list, list)));
  if (!row) throw new ApiError(400, "invalid_input");
  if (mustBeActive && !row.isActive) throw new ApiError(400, list === "cattle_type" ? "type_inactive" : "invalid_input");
  return row;
}

function assertDate(date: string) {
  const today = todayIST();
  if (date > today) throw new ApiError(400, "date_in_future");
  if (date < addDays(today, -OLDEST_ENTRY_DAYS)) throw new ApiError(400, "date_too_old", { days: OLDEST_ENTRY_DAYS });
}

/**
 * The day-wise register for a range, for one place or for all together, with the government aid
 * those days would bring. The register screen, the expected amount and a saved claim all come from here,
 * so they cannot disagree.
 */
export async function cattleRegister(db: DB, placeId: string | null, from: string, to: string): Promise<CattleDaily> {
  const place = placeId ? eq(cattleMovements.placeId, placeId) : undefined;
  // For all places together a move is neither "came" nor "left": the animals stay with the trust.
  const notMove = placeId ? undefined : isNull(cattleMovements.transferId);
  const [before, during, types, settings] = await Promise.all([
    db
      .select({ typeId: cattleMovements.typeId, delta })
      .from(cattleMovements)
      .where(and(live, place, lt(cattleMovements.date, from)))
      .groupBy(cattleMovements.typeId),
    db
      .select({
        date: cattleMovements.date,
        typeId: cattleMovements.typeId,
        in: sql<number>`sum(case when ${cattleMovements.sign} = 1 then ${cattleMovements.count} else 0 end)`,
        out: sql<number>`sum(case when ${cattleMovements.sign} = -1 then ${cattleMovements.count} else 0 end)`,
      })
      .from(cattleMovements)
      .where(and(live, place, notMove, gte(cattleMovements.date, from), lte(cattleMovements.date, to)))
      .groupBy(cattleMovements.date, cattleMovements.typeId),
    db.select({ id: masterItems.id, flags: masterItems.flags }).from(masterItems).where(eq(masterItems.list, "cattle_type")),
    readSettings(db),
  ]);
  const opening = Object.fromEntries(before.filter((r) => r.delta !== 0).map((r) => [r.typeId, r.delta]));
  const days = registerDays(opening, during, from, to);
  // Every kind marked for aid counts, also one hidden later, for the days it still had animals.
  const aidedTypeIds = types.filter((t) => t.flags.aid).map((t) => t.id);
  const aid = aidEstimate(days, new Set(aidedTypeIds), settings.aidRatePaise, settings.aidMaxAnimals);
  return {
    from,
    to,
    days,
    aid: {
      animalDays: aid.animalDays,
      ratePaise: settings.aidRatePaise,
      maxAnimals: settings.aidMaxAnimals,
      expectedPaise: aid.amountPaise,
      aidedTypeIds,
    },
  };
}

type EntryRow = typeof cattleMovements.$inferSelect;
/** Entries by day, or by how many animals they were about. These pages go by offset, so no cursor is made. */
const ENTRY_SORTS: Record<"date" | "count", SortWay<EntryRow>> = {
  date: { by: [cattleMovements.date, cattleMovements.createdAt, cattleMovements.id], key: (r) => [r.date, r.createdAt, r.id] },
  count: {
    by: [cattleMovements.count, cattleMovements.date, cattleMovements.createdAt, cattleMovements.id],
    key: (r) => [r.count, r.date, r.createdAt, r.id],
  },
};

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
    const placeId = c.req.query("placeId") || null;
    if (!from || !to || from > to || daysBetween(from, to).length > 366) {
      throw new ApiError(400, "invalid_date");
    }
    if (placeId) await assertPlace(db, placeId, false);
    return c.json(await cattleRegister(db, placeId, from, to));
  })

  // How many animals of a kind can leave a place on a day without any later day going below zero.
  .get("/cattle/available", async (c) => {
    const db = c.get("db");
    const placeId = c.req.query("placeId") ?? "";
    const typeId = c.req.query("typeId") ?? "";
    const date = dayParam(c.req.query("date")) ?? todayIST();
    return c.json({ have: Math.max(0, await lowestCount(db, placeId, typeId, date)) });
  })

  // Newest first, a page at a time; `sort=count` (and `dir`) for the biggest or smallest first.
  .get("/cattle/entries", async (c) => {
    const db = c.get("db");
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 30, 1), 100);
    const offset = Math.max(Number(c.req.query("offset")) || 0, 0);
    const placeId = c.req.query("placeId");
    // `sign=1` for animals that came, `sign=-1` for those that left.
    const sign = c.req.query("sign");
    const rows = await db
      .select()
      .from(cattleMovements)
      .where(
        and(
          placeId ? eq(cattleMovements.placeId, placeId) : undefined,
          sign === "1" || sign === "-1" ? eq(cattleMovements.sign, Number(sign)) : undefined,
        ),
      )
      .orderBy(...sortOf(ENTRY_SORTS, "date", { sort: c.req.query("sort"), dir: c.req.query("dir") }).orderBy)
      .limit(limit)
      .offset(offset);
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
    assertDate(input.date);
    await assertPlace(db, input.placeId, direction === "in");
    await listItem(db, input.typeId, "cattle_type", direction === "in");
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
    assertDate(input.date);
    if (fromPlaceId === toPlaceId) throw new ApiError(400, "same_place");
    await assertPlace(db, fromPlaceId, false);
    await assertPlace(db, toPlaceId, true);
    await listItem(db, input.typeId, "cattle_type", false);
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
        after: { ...input, fromPlaceId, toPlaceId, transferId, inId },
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
    // A move's history is kept on its "left" half, where it was written when it was made.
    const historyId = rows.find((r) => r.transferId && r.sign === -1)?.id ?? row.id;
    await db.batch([
      db
        .update(cattleMovements)
        .set({ cancelledAt: Date.now(), cancelledBy: auth.userId, cancelReason: reason })
        .where(and(isNull(cattleMovements.cancelledAt), or(...ids.map((id) => eq(cattleMovements.id, id))))),
      audit(c, {
        action: "cancel",
        entity: "cattle_entry",
        entityId: historyId,
        before: { count: row.count, date: row.date },
        after: { cancelReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });
