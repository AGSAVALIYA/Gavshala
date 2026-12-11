import { and, desc, eq, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { can } from "../../shared/permissions";
import { cancelSchema, eventPatchSchema, eventSchema, pledgePatchSchema, pledgeSchema } from "../../shared/schemas";
import type { EventAccount, GsEvent, Pledge } from "../../shared/types";
import { audit, changed } from "../db/audit";
import { donations, events, expenses, people, pledges, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, forbidden, notFound } from "../errors";
import { body } from "../validate";

type EventRow = typeof events.$inferSelect;
type PledgeRow = typeof pledges.$inferSelect;

/** Those with the right, and the person named as the event's lead. */
export const canManageEvent = (auth: Auth, event: EventRow) =>
  can(auth.permissions, "events.manage") || event.leadPersonId === auth.personId;

export async function loadEvent(db: DB, id: string): Promise<EventRow> {
  const [row] = await db.select().from(events).where(eq(events.id, id));
  if (!row) throw notFound();
  return row;
}

/** New money can only be put against an event that exists and is not yet closed. */
export async function assertOpenEvent(db: DB, eventId: string | null | undefined) {
  if (!eventId) return;
  const [row] = await db.select({ status: events.status }).from(events).where(eq(events.id, eventId));
  if (!row) throw new ApiError(400, "invalid_input");
  if (row.status === "closed") throw new ApiError(400, "event_closed");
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
  if (!canManageEvent(auth, event)) throw forbidden();
  if (event.status === "closed") throw new ApiError(400, "event_closed");
  return row;
}

export const eventRoutes = new Hono<AppEnv>()
  .get("/events", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [rows, moneyIn, moneyOut] = await Promise.all([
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
    ]);
    const out: GsEvent[] = rows.map((e) => ({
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
      inPaise: moneyIn.find((m) => m.eventId === e.id)?.paise ?? 0,
      outPaise: moneyOut.find((m) => m.eventId === e.id)?.paise ?? 0,
      canManage: canManageEvent(auth, e),
    }));
    return c.json(out);
  })

  .post("/events", body(eventSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    if (!can(auth.permissions, "events.manage")) throw forbidden();
    const input = c.req.valid("json");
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
    const row = await loadEvent(db, c.req.param("id"));
    if (!canManageEvent(c.get("auth"), row)) throw forbidden();
    if (row.status === "closed") throw new ApiError(400, "event_closed");
    const patch = c.req.valid("json");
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

  // Closing locks the account; reopening is for a late correction.
  .post("/events/:id/:step{close|reopen}", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadEvent(db, c.req.param("id"));
    if (!can(auth.permissions, "events.manage")) throw forbidden();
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
  .get("/events/:id/pledges", async (c) => {
    const rows = await c
      .get("db")
      .select()
      .from(pledges)
      .where(eq(pledges.eventId, c.req.param("id")))
      .orderBy(desc(pledges.createdAt));
    return c.json(rows.map(toPledge));
  })

  .post("/events/:id/pledges", body(pledgeSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const event = await loadEvent(db, c.req.param("id"));
    if (!canManageEvent(auth, event)) throw forbidden();
    if (event.status === "closed") throw new ApiError(400, "event_closed");
    const input = c.req.valid("json");
    if (input.kind === "item" && !input.item) throw new ApiError(400, "item_required");
    if (input.kind === "money" && !input.amountPaise) throw new ApiError(400, "amount_required");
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
