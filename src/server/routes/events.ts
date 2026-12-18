import { and, desc, eq, ne, or, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { asciiDigits } from "../../shared/digits";
import { can } from "../../shared/permissions";
import { cancelSchema, eventPatchSchema, eventSchema, pledgePatchSchema, pledgeSchema } from "../../shared/schemas";
import type { EventAccount, EventPage, GsEvent, Pledge } from "../../shared/types";
import { audit, changed } from "../db/audit";
import { donations, events, expenses, people, pledges, teamMembers, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, forbidden, notFound } from "../errors";
import { sortOf, type SortWay } from "../paging";
import { body } from "../validate";

type EventRow = typeof events.$inferSelect;
type PledgeRow = typeof pledges.$inferSelect;

/** Every program and event, and closing or reopening their accounts: trustees, the treasurer, the manager. */
export const managesAllEvents = (auth: Auth) => can(auth.permissions, "events.manage_all");

/** The mandals a person leads or belongs to. */
export async function myTeamIds(db: DB, auth: Auth): Promise<string[]> {
  const [led, member] = await Promise.all([
    db.select({ id: teams.id }).from(teams).where(eq(teams.leadPersonId, auth.personId)),
    db.select({ id: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.personId, auth.personId)),
  ]);
  return [...new Set([...led, ...member].map((t) => t.id))];
}

/**
 * Who may edit an event, its duties and its announcements: those who manage every event,
 * the person named as its lead, and a mandal lead for the programs of their own mandal.
 */
export const canManageEvent = (auth: Auth, event: EventRow, teamIds: string[]) =>
  managesAllEvents(auth) ||
  event.leadPersonId === auth.personId ||
  (can(auth.permissions, "events.manage") &&
    ((!!event.teamId && teamIds.includes(event.teamId)) || event.createdBy === auth.userId));

/** Making a program for a mandal needs to be in that mandal; an event of the whole Gavshala needs the wider right. */
function assertMayPlanFor(auth: Auth, teamId: string | null, teamIds: string[]) {
  if (managesAllEvents(auth)) return;
  if (!can(auth.permissions, "events.manage") || !teamId || !teamIds.includes(teamId)) throw forbidden();
}

export async function loadEvent(db: DB, id: string): Promise<EventRow> {
  const [row] = await db.select().from(events).where(eq(events.id, id));
  if (!row) throw notFound();
  return row;
}

/**
 * Money can only be put against, changed in, or taken out of an event whose account is not closed.
 * Pass the event a record is in now and the one it is moving to.
 */
export async function assertOpenEvent(db: DB, ...eventIds: (string | null | undefined)[]) {
  const ids = [...new Set(eventIds.filter((id): id is string => !!id))];
  if (!ids.length) return;
  const rows = await db
    .select({ id: events.id, status: events.status })
    .from(events)
    .where(or(...ids.map((id) => eq(events.id, id))));
  if (rows.length !== ids.length) throw new ApiError(400, "invalid_input");
  if (rows.some((r) => r.status === "closed")) throw new ApiError(400, "event_closed");
}

/** Ids of the events whose account is closed, to tell the screens what can no longer change. */
export async function closedEventIds(db: DB): Promise<Set<string>> {
  const rows = await db.select({ id: events.id }).from(events).where(eq(events.status, "closed"));
  return new Set(rows.map((r) => r.id));
}

async function assertRefs(db: DB, input: { teamId?: string | null; leadPersonId?: string | null }) {
  if (input.teamId) {
    const [team] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, input.teamId));
    if (!team) throw new ApiError(400, "invalid_input");
  }
  if (input.leadPersonId) {
    const [person] = await db.select({ id: people.id }).from(people).where(eq(people.id, input.leadPersonId));
    if (!person) throw new ApiError(400, "invalid_input");
  }
}

const total = (column: typeof donations.amountPaise | typeof expenses.amountPaise) =>
  sql<number>`coalesce(sum(${column}), 0)`;
const counted = and(eq(donations.status, "ok"));
const spent = ne(expenses.status, "rejected");

const toPledge = (p: PledgeRow): Pledge => ({
  id: p.id,
  eventId: p.eventId,
  kind: p.kind,
  donorName: p.donorName,
  village: p.village,
  phone: p.phone,
  item: p.item,
  quantity: p.quantity,
  amountPaise: p.amountPaise,
  receivedPaise: p.receivedPaise,
  note: p.note,
  status: p.status,
  cancelReason: p.cancelReason,
});

async function loadPledge(db: DB, auth: Auth, id: string) {
  const [row] = await db.select().from(pledges).where(eq(pledges.id, id));
  if (!row) throw notFound();
  const event = await loadEvent(db, row.eventId);
  if (!canManageEvent(auth, event, await myTeamIds(db, auth))) throw forbidden();
  if (event.status === "closed") throw new ApiError(400, "event_closed");
  return row;
}

const toEvent = (e: EventRow, inPaise: number, outPaise: number, canManage: boolean): GsEvent => ({
  id: e.id,
  name: e.name,
  teamId: e.teamId,
  fromDate: e.fromDate,
  toDate: e.toDate,
  venue: e.venue,
  host: e.host,
  leadPersonId: e.leadPersonId,
  note: e.note,
  status: e.status,
  inPaise,
  outPaise,
  canManage,
});

/**
 * One event's money in and out, worked out inside the query so a page of events needs no list of ids.
 * The inner table gets its own short name: a bare "id" there would mean the donation's id, not the event's.
 */
const q = (name: string) => sql.identifier(name);
const moneyIn = sql<number>`(select coalesce(sum(d.${q(donations.amountPaise.name)}), 0) from ${donations} d where d.${q(donations.eventId.name)} = ${events}.${q(events.id.name)} and d.${q(donations.status.name)} = 'ok')`;
const moneyOut = sql<number>`(select coalesce(sum(x.${q(expenses.amountPaise.name)}), 0) from ${expenses} x where x.${q(expenses.eventId.name)} = ${events}.${q(events.id.name)} and x.${q(expenses.status.name)} != 'rejected')`;

/**
 * The orders a page of events may come in: by date, name, or the money that came in or went out.
 * These pages go by offset, so only the order is used (no cursor); each ends in the id, so no event is on two pages.
 */
const EVENT_SORTS: Record<"date" | "name" | "in" | "out", SortWay<EventRow>> = {
  date: { by: [events.fromDate, events.createdAt, events.id], key: (r) => [r.fromDate, r.createdAt, r.id] },
  name: { by: [events.name, events.fromDate, events.id], key: (r) => [r.name, r.fromDate, r.id] },
  // The money is worked out in the query, not kept on the row; with offset pages no cursor is made from it.
  in: { by: [moneyIn, events.fromDate, events.id], key: () => [] },
  out: { by: [moneyOut, events.fromDate, events.id], key: () => [] },
};

/** The most events one page may ask for, and how many come when the page does not say. */
export const EVENT_PAGE = { size: 50, max: 200 };
/** A search uses at most this many words, so a pasted paragraph cannot make a huge query. */
const MAX_WORDS = 6;

/**
 * Reads ?limit, ?offset and ?q for a page of events. Anything odd falls back to something safe:
 * a page of 1 to 200, never a negative start. The words are what was typed, Gujarati digits as 0-9.
 */
export function eventPageQuery(query: { limit?: string; offset?: string; q?: string }) {
  const asked = Math.trunc(Number(query.limit));
  const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, EVENT_PAGE.max) : EVENT_PAGE.size;
  const from = Math.trunc(Number(query.offset));
  const offset = Number.isFinite(from) && from > 0 ? from : 0;
  const words = asciiDigits(query.q ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_WORDS);
  return { limit, offset, words };
}

/** A word to look for anywhere in a text with LIKE: % and _ typed by a person mean themselves. */
export const likeWord = (word: string) => `%${word.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

/** Every word must be found in the name, the place or the host (like the search on the screens). */
function eventSearch(words: string[]): SQL | undefined {
  if (!words.length) return undefined;
  const has = (column: typeof events.name | typeof events.venue | typeof events.host, word: string) =>
    sql`${column} like ${likeWord(word)} escape '\\'`;
  return and(...words.map((w) => or(has(events.name, w), has(events.venue, w), has(events.host, w))));
}

export const eventRoutes = new Hono<AppEnv>()
  // Without ?limit or ?q: every event, as the choices on other screens need.
  // With them: one page, newest first, as { items, next }; `next` is the offset of the next page, or null at the end.
  .get("/events", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const paged = c.req.query("limit") !== undefined || c.req.query("q") !== undefined || c.req.query("offset") !== undefined;
    if (paged) {
      const { limit, offset, words } = eventPageQuery(c.req.query());
      const [rows, teamIds] = await Promise.all([
        db
          .select({ e: events, inPaise: moneyIn, outPaise: moneyOut })
          .from(events)
          .where(eventSearch(words))
          .orderBy(...sortOf(EVENT_SORTS, "date", { sort: c.req.query("sort"), dir: c.req.query("dir") }).orderBy)
          // One more than asked tells whether there is a next page without counting them all.
          .limit(limit + 1)
          .offset(offset),
        myTeamIds(db, auth),
      ]);
      const page: EventPage = {
        items: rows.slice(0, limit).map((r) => toEvent(r.e, r.inPaise, r.outPaise, canManageEvent(auth, r.e, teamIds))),
        next: rows.length > limit ? offset + limit : null,
      };
      return c.json(page);
    }
    const [rows, moneyInRows, moneyOutRows, teamIds] = await Promise.all([
      db.select().from(events).orderBy(desc(events.fromDate), desc(events.createdAt)),
      db
        .select({ eventId: donations.eventId, paise: total(donations.amountPaise) })
        .from(donations)
        .where(counted)
        .groupBy(donations.eventId),
      db
        .select({ eventId: expenses.eventId, paise: total(expenses.amountPaise) })
        .from(expenses)
        .where(spent)
        .groupBy(expenses.eventId),
      myTeamIds(db, auth),
    ]);
    const out: GsEvent[] = rows.map((e) =>
      toEvent(
        e,
        moneyInRows.find((m) => m.eventId === e.id)?.paise ?? 0,
        moneyOutRows.find((m) => m.eventId === e.id)?.paise ?? 0,
        canManageEvent(auth, e, teamIds),
      ),
    );
    return c.json(out);
  })

  // One event, for its own page, without loading every event there ever was.
  .get("/events/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [[row], teamIds] = await Promise.all([
      db.select({ e: events, inPaise: moneyIn, outPaise: moneyOut }).from(events).where(eq(events.id, c.req.param("id"))),
      myTeamIds(db, auth),
    ]);
    if (!row) throw notFound();
    return c.json(toEvent(row.e, row.inPaise, row.outPaise, canManageEvent(auth, row.e, teamIds)));
  })

  .post("/events", body(eventSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const input = c.req.valid("json");
    assertMayPlanFor(auth, input.teamId, await myTeamIds(db, auth));
    await assertRefs(db, input);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(events).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      audit(c, { action: "create", entity: "event", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/events/:id", body(eventPatchSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadEvent(db, c.req.param("id"));
    const teamIds = await myTeamIds(db, auth);
    if (!canManageEvent(auth, row, teamIds)) throw forbidden();
    if (row.status === "closed") throw new ApiError(400, "event_closed");
    const patch = c.req.valid("json");
    // Moving a program to another mandal, or making it the whole Gavshala's, needs the same right as making it there.
    if (patch.teamId !== undefined && patch.teamId !== row.teamId) assertMayPlanFor(auth, patch.teamId, teamIds);
    if ((patch.toDate ?? row.toDate) < (patch.fromDate ?? row.fromDate)) throw new ApiError(400, "bad_dates");
    await assertRefs(db, patch);
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(events).set({ ...patch, updatedAt: Date.now() }).where(eq(events.id, row.id)),
        audit(c, { action: "update", entity: "event", entityId: row.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  // Closing locks the account; reopening is for a late correction. Both are for those who look after
  // every event's money, not for the program's own lead, so an account cannot be unlocked by the person it is about.
  .post("/events/:id/:step{close|reopen}", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadEvent(db, c.req.param("id"));
    if (!managesAllEvents(auth)) throw forbidden();
    const closing = c.req.param("step") === "close";
    if ((row.status === "closed") === closing) throw new ApiError(400, closing ? "event_closed" : "invalid_input");
    const now = Date.now();
    await db.batch([
      db
        .update(events)
        .set({
          status: closing ? "closed" : "open",
          closedAt: closing ? now : null,
          closedBy: closing ? auth.userId : null,
          updatedAt: now,
        })
        .where(eq(events.id, row.id)),
      audit(c, {
        action: closing ? "archive" : "reopen",
        entity: "event",
        entityId: row.id,
        before: { status: row.status },
        after: { status: closing ? "closed" : "open" },
      }),
    ]);
    return c.json({ ok: true });
  })

  // The account is totals only, so every member can see how the money was used.
  .get("/events/:id/account", async (c) => {
    const db = c.get("db");
    const row = await loadEvent(db, c.req.param("id"));
    const mine = and(eq(donations.eventId, row.id), counted);
    const out = and(eq(expenses.eventId, row.id), spent);
    const [byMode, byPurpose, byCategory] = await Promise.all([
      db
        .select({ key: donations.mode, paise: total(donations.amountPaise), n: sql<number>`count(*)` })
        .from(donations)
        .where(mine)
        .groupBy(donations.mode),
      db
        .select({ key: donations.purposeId, paise: total(donations.amountPaise) })
        .from(donations)
        .where(mine)
        .groupBy(donations.purposeId),
      db
        .select({ key: expenses.categoryId, paise: total(expenses.amountPaise), n: sql<number>`count(*)` })
        .from(expenses)
        .where(out)
        .groupBy(expenses.categoryId),
    ]);
    const sorted = <K>(rows: { key: K; paise: number }[]) =>
      rows.map((r): [K, number] => [r.key, r.paise]).sort((a, b) => b[1] - a[1]);
    const account: EventAccount = {
      inByMode: sorted(byMode),
      inByPurpose: sorted(byPurpose),
      outByCategory: sorted(byCategory),
      donationCount: byMode.reduce((s, r) => s + r.n, 0),
      expenseCount: byCategory.reduce((s, r) => s + r.n, 0),
    };
    return c.json(account);
  })

  // ---- Announced donations and things given
  // Everyone sees what was announced; the donors' phone numbers only those who follow up on them.
  .get("/events/:id/pledges", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const event = await loadEvent(db, c.req.param("id"));
    const manages = canManageEvent(auth, event, await myTeamIds(db, auth));
    const rows = await db.select().from(pledges).where(eq(pledges.eventId, event.id)).orderBy(desc(pledges.createdAt));
    return c.json(rows.map((p) => ({ ...toPledge(p), phone: manages ? p.phone : null })));
  })

  .post("/events/:id/pledges", body(pledgeSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const event = await loadEvent(db, c.req.param("id"));
    if (!canManageEvent(auth, event, await myTeamIds(db, auth))) throw forbidden();
    if (event.status === "closed") throw new ApiError(400, "event_closed");
    const input = c.req.valid("json");
    if (input.kind === "item" && !input.item) throw new ApiError(400, "item_required");
    if (input.kind === "money" && !input.amountPaise) throw new ApiError(400, "amount_required");
    // Things given have a rough value, never an amount "received".
    if (input.kind === "item") input.receivedPaise = 0;
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(pledges).values({ id, eventId: event.id, ...input, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      audit(c, { action: "create", entity: "pledge", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/pledges/:id", body(pledgePatchSchema), async (c) => {
    const db = c.get("db");
    const row = await loadPledge(db, c.get("auth"), c.req.param("id"));
    if (row.status === "cancelled") throw new ApiError(400, "already_cancelled");
    const patch = c.req.valid("json");
    if (row.kind === "money" && patch.amountPaise === 0) throw new ApiError(400, "amount_required");
    if (row.kind === "item") {
      if (patch.item !== undefined && !patch.item) throw new ApiError(400, "item_required");
      patch.receivedPaise = 0;
    }
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(pledges).set({ ...patch, updatedAt: Date.now() }).where(eq(pledges.id, row.id)),
        audit(c, { action: "update", entity: "pledge", entityId: row.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  .post("/pledges/:id/cancel", body(cancelSchema), async (c) => {
    const db = c.get("db");
    const row = await loadPledge(db, c.get("auth"), c.req.param("id"));
    if (row.status === "cancelled") throw new ApiError(400, "already_cancelled");
    const { reason } = c.req.valid("json");
    await db.batch([
      db.update(pledges).set({ status: "cancelled", cancelReason: reason, updatedAt: Date.now() }).where(eq(pledges.id, row.id)),
      audit(c, {
        action: "cancel",
        entity: "pledge",
        entityId: row.id,
        before: { status: "ok", amountPaise: row.amountPaise },
        after: { status: "cancelled", cancelReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });
