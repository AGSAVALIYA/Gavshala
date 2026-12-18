import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { isDay, monthRange, todayIST } from "../../shared/dates";
import { can } from "../../shared/permissions";
import { cashFree, donationProblem, inBookYear } from "../../shared/slips";
import {
  bookGiveSchema,
  bookPatchSchema,
  bookSchema,
  cancelSchema,
  donationPatchSchema,
  donationSchema,
  handoverSchema,
  spoiledSlipSchema,
} from "../../shared/schemas";
import type { CashRow, Donation, Handover, SlipBook } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { fileChange, filesOf, linkFiles } from "../db/files";
import { personOfLogin } from "../db/lookup";
import { chunks } from "../db/chunks";
import { attachments, cashHandovers, donations, masterItems, people, slipBooks } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, forbidden, notFound } from "../errors";
import { numberWord, pageLimit, rupeesWord, searchWhere, searchWords, sortOf, type SortWay } from "../paging";
import { body } from "../validate";
import { assertOpenEvent, closedEventIds } from "./events";

type BookRow = typeof slipBooks.$inferSelect;
type DonationRow = typeof donations.$inferSelect;
type HandoverRow = typeof cashHandovers.$inferSelect;

/** The orders a page of donations may come in. Each ends in the usual order, so equal amounts or names stay newest first. */
const DONATION_SORTS: Record<"date" | "amount" | "name" | "slip", SortWay<DonationRow>> = {
  date: { by: [donations.date, donations.createdAt, donations.id], key: (r) => [r.date, r.createdAt, r.id] },
  amount: {
    by: [donations.amountPaise, donations.date, donations.createdAt, donations.id],
    key: (r) => [r.amountPaise, r.date, r.createdAt, r.id],
  },
  // A slip without a name or a number sorts as an empty name or slip 0, so it still has a place in the order.
  name: {
    by: [sql`coalesce(${donations.donorName}, '')`, donations.date, donations.createdAt, donations.id],
    key: (r) => [r.donorName ?? "", r.date, r.createdAt, r.id],
  },
  slip: {
    by: [sql`coalesce(${donations.slipNo}, 0)`, donations.date, donations.createdAt, donations.id],
    key: (r) => [r.slipNo ?? 0, r.date, r.createdAt, r.id],
  },
};

/** Handovers by when they were made, or by how much money they carried. */
const HANDOVER_SORTS: Record<"date" | "amount", SortWay<HandoverRow>> = {
  date: { by: [cashHandovers.createdAt, cashHandovers.id], key: (h) => [h.createdAt, h.id] },
  amount: { by: [cashHandovers.amountPaise, cashHandovers.createdAt, cashHandovers.id], key: (h) => [h.amountPaise, h.createdAt, h.id] },
};

const manages = (auth: Auth) => can(auth.permissions, "slips.manage");
const seesAll = (auth: Auth) => can(auth.permissions, "slips.view_all") || manages(auth);
const seesCash = (auth: Auth) => seesAll(auth) || can(auth.permissions, "cash.confirm");

/** The holder writes slips while the book is with them; a manager can until it is archived. */
const canFill = (auth: Auth, book: BookRow) =>
  book.status !== "archived" &&
  (manages(auth) ||
    (book.status === "issued" && book.holderId === auth.personId && can(auth.permissions, "slips.fill")));

const isOwn = (auth: Auth, row: DonationRow) => row.collectedBy === auth.personId || row.createdBy === auth.userId;

/**
 * A slip can be corrected by whoever wrote it on the day it was written, and by a manager later,
 * but not once its book is closed for the year or its event's account is closed.
 * (Taking cash back out of what was already handed over is refused separately: see assertCashCovers.)
 */
function donationRights(auth: Auth, row: DonationRow, book: BookRow | undefined, closed: Set<string>) {
  const open = row.status === "ok" && book?.status !== "archived" && !(row.eventId && closed.has(row.eventId));
  const allowed = manages(auth) || (isOwn(auth, row) && todayIST(row.createdAt) === todayIST());
  return { canEdit: open && allowed, canCancel: open && allowed };
}

const total = (column: typeof donations.amountPaise | typeof cashHandovers.amountPaise) =>
  sql<number>`coalesce(sum(${column}), 0)`;

async function toBooks(db: DB, auth: Auth, rows: BookRow[]): Promise<SlipBook[]> {
  const sums = await db
    .select({ bookId: donations.bookId, status: donations.status, n: sql<number>`count(*)`, paise: total(donations.amountPaise) })
    .from(donations)
    .where(isNotNull(donations.bookId))
    .groupBy(donations.bookId, donations.status);
  const of = (id: string, status: "ok" | "cancelled") => sums.find((s) => s.bookId === id && s.status === status);
  return rows.map((b) => ({
    id: b.id,
    bookNo: b.bookNo,
    fromNo: b.fromNo,
    toNo: b.toNo,
    cycle: b.cycle,
    holderId: b.holderId,
    givenOn: b.givenOn,
    eventId: b.eventId,
    status: b.status,
    note: b.note,
    filled: of(b.id, "ok")?.n ?? 0,
    cancelled: of(b.id, "cancelled")?.n ?? 0,
    amountPaise: of(b.id, "ok")?.paise ?? 0,
    canFill: canFill(auth, b),
  }));
}

async function loadBook(db: DB, auth: Auth, id: string): Promise<BookRow> {
  const [row] = await db.select().from(slipBooks).where(eq(slipBooks.id, id));
  if (!row) throw notFound();
  if (!seesAll(auth) && row.holderId !== auth.personId) throw forbidden();
  return row;
}

/** Donations as the screens want them, with their photos and what the person asking may do. */
async function toDonations(db: DB, auth: Auth, rows: DonationRow[], where: SQL | undefined): Promise<Donation[]> {
  const [books, files, closed] = await Promise.all([
    db.select().from(slipBooks),
    db
      .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
      .from(attachments)
      .innerJoin(donations, eq(donations.id, attachments.entityId))
      .where(and(inArray(attachments.entity, ["donation", "donation_pay"]), where)),
    closedEventIds(db),
  ]);
  return rows.map((r) => ({
    id: r.id,
    bookId: r.bookId,
    bookNo: books.find((b) => b.id === r.bookId)?.bookNo ?? null,
    slipNo: r.slipNo,
    date: r.date,
    amountPaise: r.amountPaise,
    donorName: r.donorName,
    village: r.village,
    phone: r.phone,
    pan: r.pan,
    purposeId: r.purposeId,
    mode: r.mode,
    reference: r.reference,
    collectedBy: r.collectedBy,
    eventId: r.eventId,
    note: r.note,
    status: r.status,
    cancelReason: r.cancelReason,
    createdAt: r.createdAt,
    attachmentIds: filesOf(files, "donation", r.id),
    payPhotoIds: filesOf(files, "donation_pay", r.id),
    ...donationRights(auth, r, books.find((b) => b.id === r.bookId), closed),
  }));
}

export async function loadDonation(db: DB, auth: Auth, id: string): Promise<DonationRow> {
  const [row] = await db.select().from(donations).where(eq(donations.id, id));
  if (!row) throw notFound();
  if (!seesAll(auth) && !isOwn(auth, row)) throw forbidden();
  return row;
}

export async function loadHandover(db: DB, auth: Auth, id: string): Promise<HandoverRow> {
  const [row] = await db.select().from(cashHandovers).where(eq(cashHandovers.id, id));
  if (!row) throw notFound();
  if (!seesCash(auth) && row.personId !== auth.personId) throw forbidden();
  return row;
}

async function assertPurpose(db: DB, purposeId: string | null | undefined) {
  if (!purposeId) return;
  const [found] = await db
    .select({ id: masterItems.id })
    .from(masterItems)
    .where(and(eq(masterItems.id, purposeId), eq(masterItems.list, "donation_purpose")));
  if (!found) throw new ApiError(400, "invalid_input");
}

/** Cash from donations each person collected, and how much of it they have handed over. */
async function cashRows(db: DB, onlyPersonId?: string): Promise<CashRow[]> {
  const [collected, handed] = await Promise.all([
    db
      .select({ personId: donations.collectedBy, paise: total(donations.amountPaise) })
      .from(donations)
      .where(
        and(
          eq(donations.status, "ok"),
          eq(donations.mode, "cash"),
          onlyPersonId ? eq(donations.collectedBy, onlyPersonId) : undefined,
        ),
      )
      .groupBy(donations.collectedBy),
    db
      .select({ personId: cashHandovers.personId, status: cashHandovers.status, paise: total(cashHandovers.amountPaise) })
      .from(cashHandovers)
      .where(
        and(ne(cashHandovers.status, "rejected"), onlyPersonId ? eq(cashHandovers.personId, onlyPersonId) : undefined),
      )
      .groupBy(cashHandovers.personId, cashHandovers.status),
  ]);
  const ids = [...new Set([...collected.map((r) => r.personId), ...handed.map((r) => r.personId)])];
  return ids.map((personId) => ({
    personId,
    collectedPaise: collected.find((r) => r.personId === personId)?.paise ?? 0,
    confirmedPaise: handed.find((r) => r.personId === personId && r.status === "confirmed")?.paise ?? 0,
    waitingPaise: handed.find((r) => r.personId === personId && r.status === "open")?.paise ?? 0,
  }));
}

/**
 * Cash a person has already handed over cannot be taken back out by cancelling or lowering a slip:
 * the treasurer has it, so the slips behind it stand. `lessPaise` is how much less cash the change leaves.
 * A handover still waiting can be taken back first, which frees that cash again.
 */
async function assertCashCovers(db: DB, personId: string, lessPaise: number) {
  if (lessPaise <= 0) return;
  const [mine] = await cashRows(db, personId);
  const free = cashFree(mine);
  if (free < lessPaise) throw new ApiError(400, "cash_handed_over", { have: Math.max(free, 0) / 100 });
}

const cashIn = (d: { status?: string; mode: string; amountPaise: number }) =>
  d.status !== "cancelled" && d.mode === "cash" ? d.amountPaise : 0;

/** A book's numbers may not overlap another book of the same year, so a slip number names one slip. */
async function assertNoOverlap(db: DB, b: { cycle: string; fromNo: number; toNo: number }, exceptId?: string) {
  const [other] = await db
    .select({ bookNo: slipBooks.bookNo })
    .from(slipBooks)
    .where(
      and(
        eq(slipBooks.cycle, b.cycle),
        lte(slipBooks.fromNo, b.toNo),
        gte(slipBooks.toNo, b.fromNo),
        exceptId ? ne(slipBooks.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  if (other) throw new ApiError(400, "slips_overlap", { book: other.bookNo });
}

function assertMoney(d: Parameters<typeof donationProblem>[0]) {
  const problem = donationProblem(d);
  if (problem) throw new ApiError(400, problem);
}

/** The month asked for ("2026-12"), this month when none is given. */
function monthOf(raw: string | undefined) {
  const month = raw ?? todayIST().slice(0, 7);
  if (!isDay(`${month}-01`)) throw new ApiError(400, "invalid_date");
  return monthRange(month);
}

/** Everyone's donations for those who see all and asked for all; otherwise only what this person collected or wrote. */
const donationsOf = (auth: Auth, all: boolean) =>
  all ? undefined : or(eq(donations.collectedBy, auth.personId), eq(donations.createdBy, auth.userId));

/** Handovers as the screens want them, with their photos and whether this person may confirm them. */
async function toHandovers(db: DB, auth: Auth, rows: HandoverRow[]): Promise<Handover[]> {
  const [personOf, files] = await Promise.all([
    personOfLogin(db),
    Promise.all(
      chunks(rows.map((h) => h.id), 1).map((ids) =>
        db
          .select({ id: attachments.id, entityId: attachments.entityId })
          .from(attachments)
          .where(and(eq(attachments.entity, "handover"), inArray(attachments.entityId, ids))),
      ),
    ).then((parts) => parts.flat()),
  ]);
  return rows.map((h) => ({
    id: h.id,
    date: h.date,
    personId: h.personId,
    amountPaise: h.amountPaise,
    to: h.to,
    status: h.status,
    decidedAt: h.decidedAt,
    decidedByPersonId: personOf(h.decidedBy),
    rejectReason: h.rejectReason,
    note: h.note,
    createdAt: h.createdAt,
    attachmentIds: files.filter((f) => f.entityId === h.id).map((f) => f.id),
    canDecide: h.status === "open" && h.personId !== auth.personId && can(auth.permissions, "cash.confirm"),
  }));
}

export const slipRoutes = new Hono<AppEnv>()
  // ---- Books
  .get("/slips/books", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const rows = await db
      .select()
      .from(slipBooks)
      .where(seesAll(auth) ? undefined : eq(slipBooks.holderId, auth.personId))
      .orderBy(desc(slipBooks.cycle), slipBooks.fromNo, slipBooks.bookNo);
    return c.json(await toBooks(db, auth, rows));
  })

  .get("/slips/books/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadBook(db, auth, c.req.param("id"));
    const where = eq(donations.bookId, row.id);
    const slips = await db.select().from(donations).where(where).orderBy(donations.slipNo);
    const [book] = await toBooks(db, auth, [row]);
    return c.json({ book, slips: await toDonations(db, auth, slips, where) });
  })

  .post("/slips/books", requirePermission("slips.manage"), body(bookSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    const [same] = await db
      .select({ id: slipBooks.id })
      .from(slipBooks)
      .where(and(eq(slipBooks.cycle, input.cycle), eq(slipBooks.bookNo, input.bookNo)));
    if (same) throw new ApiError(400, "book_exists");
    await assertNoOverlap(db, input);
    await assertOpenEvent(db, input.eventId);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(slipBooks).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "slip_book", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/slips/books/:id", requirePermission("slips.manage"), body(bookPatchSchema), async (c) => {
    const db = c.get("db");
    const row = await loadBook(db, c.get("auth"), c.req.param("id"));
    if (row.status === "archived") throw new ApiError(400, "book_archived");
    const patch = c.req.valid("json");
    const fromNo = patch.fromNo ?? row.fromNo;
    const toNo = patch.toNo ?? row.toNo;
    if (toNo < fromNo) throw new ApiError(400, "bad_slip_range");
    const [outside] = await db
      .select({ id: donations.id })
      .from(donations)
      .where(and(eq(donations.bookId, row.id), or(sql`${donations.slipNo} < ${fromNo}`, sql`${donations.slipNo} > ${toNo}`)))
      .limit(1);
    if (outside) throw new ApiError(400, "slips_outside_range");
    const cycle = patch.cycle ?? row.cycle;
    const bookNo = patch.bookNo ?? row.bookNo;
    const [same] = await db
      .select({ id: slipBooks.id })
      .from(slipBooks)
      .where(and(eq(slipBooks.cycle, cycle), eq(slipBooks.bookNo, bookNo), ne(slipBooks.id, row.id)));
    if (same) throw new ApiError(400, "book_exists");
    await assertNoOverlap(db, { cycle, fromNo, toNo }, row.id);
    if (cycle !== row.cycle) {
      // Its slips are dated in the old year; moving the book would put them in the wrong year.
      const [any] = await db.select({ id: donations.id }).from(donations).where(eq(donations.bookId, row.id)).limit(1);
      if (any) throw new ApiError(400, "book_has_slips");
    }

    const retagged = patch.eventId !== undefined && patch.eventId !== row.eventId;
    // The slips move with the book, so neither the old nor the new event's account may be closed.
    if (retagged) await assertOpenEvent(db, row.eventId, patch.eventId);
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(slipBooks).set({ ...patch, updatedAt: Date.now() }).where(eq(slipBooks.id, row.id)),
        // The slips of a counter book follow the book to its event.
        ...(retagged ? [db.update(donations).set({ eventId: patch.eventId }).where(eq(donations.bookId, row.id))] : []),
        audit(c, { action: "update", entity: "slip_book", entityId: row.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  // Give the book to a volunteer, or move it from one volunteer to another.
  .post("/slips/books/:id/give", requirePermission("slips.manage"), body(bookGiveSchema), async (c) => {
    const db = c.get("db");
    const row = await loadBook(db, c.get("auth"), c.req.param("id"));
    if (row.status === "archived") throw new ApiError(400, "book_archived");
    const { personId, date } = c.req.valid("json");
    if (date > todayIST()) throw new ApiError(400, "date_in_future");
    const [person] = await db.select({ id: people.id, isActive: people.isActive }).from(people).where(eq(people.id, personId));
    if (!person?.isActive) throw new ApiError(400, "invalid_input");
    await db.batch([
      db
        .update(slipBooks)
        .set({ holderId: personId, givenOn: date, status: "issued", updatedAt: Date.now() })
        .where(eq(slipBooks.id, row.id)),
      audit(c, {
        action: "give",
        entity: "slip_book",
        entityId: row.id,
        before: { personId: row.holderId, status: row.status },
        after: { personId, status: "issued", date },
      }),
    ]);
    return c.json({ ok: true });
  })

  // returned = back with the office; archived = closed for the year; reopen undoes an archive.
  .post("/slips/books/:id/:step{return|archive|reopen}", requirePermission("slips.manage"), async (c) => {
    const db = c.get("db");
    const row = await loadBook(db, c.get("auth"), c.req.param("id"));
    const step = c.req.param("step") as "return" | "archive" | "reopen";
    const next = step === "archive" ? "archived" : row.holderId ? "returned" : "stock";
    const allowed =
      step === "return" ? row.status === "issued" : step === "archive" ? row.status !== "archived" : row.status === "archived";
    if (!allowed) throw new ApiError(400, row.status === "archived" ? "book_archived" : "invalid_input");
    await db.batch([
      db.update(slipBooks).set({ status: next, updatedAt: Date.now() }).where(eq(slipBooks.id, row.id)),
      audit(c, {
        action: step,
        entity: "slip_book",
        entityId: row.id,
        before: { status: row.status },
        after: { status: next },
      }),
    ]);
    return c.json({ ok: true });
  })

  // ---- Donations (slips, and direct donations without a book)
  .get("/donations", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { from, to } = monthOf(c.req.query("month"));
    const all = c.req.query("scope") === "all" && seesAll(auth);
    const where = and(gte(donations.date, from), lte(donations.date, to), donationsOf(auth, all));
    const rows = await db
      .select()
      .from(donations)
      .where(where)
      .orderBy(desc(donations.date), desc(donations.createdAt))
      .limit(3000);
    return c.json(await toDonations(db, auth, rows, where));
  })

  // A page of donations, newest first: one month's, or, when something is searched, those of every month
  // that match (donor, village, phone, reference, slip number or amount). `book=none`: only those without a book.
  .get("/donations/page", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { from, to } = monthOf(c.req.query("month"));
    const all = c.req.query("scope") === "all" && seesAll(auth);
    const words = searchWords(c.req.query("q"));
    const limit = pageLimit(c.req.query("limit"));
    const order = sortOf(DONATION_SORTS, "date", { sort: c.req.query("sort"), dir: c.req.query("dir") });
    const rows = await db
      .select()
      .from(donations)
      .where(
        and(
          words.length ? undefined : and(gte(donations.date, from), lte(donations.date, to)),
          c.req.query("book") === "none" ? isNull(donations.bookId) : undefined,
          donationsOf(auth, all),
          searchWhere(words, [donations.donorName, donations.village, donations.phone, donations.reference], (w) => {
            const no = numberWord(w);
            const paise = rupeesWord(w);
            return [no === null ? undefined : eq(donations.slipNo, no), paise === null ? undefined : eq(donations.amountPaise, paise)];
          }),
          order.after(c.req.query("cursor")),
        ),
      )
      .orderBy(...order.orderBy)
      .limit(limit + 1);
    const page = order.page(rows, limit);
    const parts = await Promise.all(
      chunks(page.items, 1).map((part) => toDonations(db, auth, part, inArray(donations.id, part.map((r) => r.id)))),
    );
    return c.json({ items: parts.flat(), next: page.next });
  })

  // A month's totals, worked out here so the screen need not load every slip of the month.
  .get("/donations/summary", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { from, to } = monthOf(c.req.query("month"));
    const all = c.req.query("scope") === "all" && seesAll(auth);
    const where = and(gte(donations.date, from), lte(donations.date, to), donationsOf(auth, all));
    const ok = and(where, eq(donations.status, "ok"));
    const paise = total(donations.amountPaise);
    const [[counts], byMode, byPurpose, byPerson] = await Promise.all([
      db
        .select({
          rows: sql<number>`count(*)`,
          count: sql<number>`coalesce(sum(case when ${donations.status} = 'ok' then 1 else 0 end), 0)`,
          totalPaise: sql<number>`coalesce(sum(case when ${donations.status} = 'ok' then ${donations.amountPaise} else 0 end), 0)`,
        })
        .from(donations)
        .where(where),
      db.select({ key: donations.mode, paise }).from(donations).where(ok).groupBy(donations.mode),
      db.select({ key: donations.purposeId, paise }).from(donations).where(ok).groupBy(donations.purposeId),
      db.select({ key: donations.collectedBy, paise }).from(donations).where(ok).groupBy(donations.collectedBy),
    ]);
    return c.json({
      rows: counts?.rows ?? 0,
      count: counts?.count ?? 0,
      totalPaise: counts?.totalPaise ?? 0,
      byMode,
      byPurpose,
      byPerson: all ? byPerson : [],
    });
  })

  .get("/donations/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadDonation(db, auth, c.req.param("id"));
    const [donation] = await toDonations(db, auth, [row], eq(donations.id, row.id));
    return c.json(donation);
  })

  .post("/donations", requirePermission("slips.fill"), body(donationSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, payPhotoIds, ...input } = c.req.valid("json");
    if (input.date > todayIST()) throw new ApiError(400, "date_in_future");
    assertMoney({ ...input, payPhotos: payPhotoIds.length });
    await assertPurpose(db, input.purposeId);

    // The cash from a slip is with whoever holds the book, even when a manager types it in.
    let collectedBy = auth.personId;
    if (input.bookId) {
      const book = await loadBook(db, auth, input.bookId);
      await assertFreeSlip(db, auth, book, input.slipNo);
      if (!inBookYear(book.cycle, input.date)) throw new ApiError(400, "slip_wrong_year", { cycle: book.cycle });
      collectedBy = book.holderId ?? auth.personId;
      // A slip from an event's counter book counts in that event's account.
      input.eventId ??= book.eventId;
    } else if (input.slipNo !== null) {
      throw new ApiError(400, "invalid_input");
    }
    await assertOpenEvent(db, input.eventId);

    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(donations).values({ id, ...input, collectedBy, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...linkFiles(db, auth, "donation", id, attachmentIds),
      ...linkFiles(db, auth, "donation_pay", id, payPhotoIds),
      audit(c, {
        action: "create",
        entity: "donation",
        entityId: id,
        after: { ...input, collectedBy, photos: attachmentIds.length, payPhotos: payPhotoIds.length },
      }),
    ]);
    return c.json({ id }, 201);
  })

  // A torn or spoiled paper slip. No money, but the number is accounted for.
  .post("/donations/spoiled", requirePermission("slips.fill"), body(spoiledSlipSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { bookId, slipNo, reason, attachmentIds } = c.req.valid("json");
    const book = await loadBook(db, auth, bookId);
    await assertFreeSlip(db, auth, book, slipNo);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(donations).values({
        id,
        bookId,
        slipNo,
        date: todayIST(),
        amountPaise: 0,
        mode: "cash",
        collectedBy: book.holderId ?? auth.personId,
        status: "cancelled",
        cancelledAt: now,
        cancelledBy: auth.userId,
        cancelReason: reason,
        createdAt: now,
        updatedAt: now,
        createdBy: auth.userId,
      }),
      ...linkFiles(db, auth, "donation", id, attachmentIds),
      audit(c, { action: "cancel", entity: "donation", entityId: id, after: { bookId, slipNo, cancelReason: reason } }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/donations/:id", body(donationPatchSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadDonation(db, auth, c.req.param("id"));
    const [book] = row.bookId ? await db.select().from(slipBooks).where(eq(slipBooks.id, row.bookId)) : [];
    if (!donationRights(auth, row, book, new Set()).canEdit) throw forbidden();
    const { attachmentIds, payPhotoIds, ...patch } = c.req.valid("json");
    if (patch.date && patch.date > todayIST()) throw new ApiError(400, "date_in_future");
    if (book && patch.date && !inBookYear(book.cycle, patch.date)) {
      throw new ApiError(400, "slip_wrong_year", { cycle: book.cycle });
    }
    await assertPurpose(db, patch.purposeId);
    // Neither the event it is in now nor the one it moves to may be closed.
    await assertOpenEvent(db, row.eventId, patch.eventId);

    const [slipPhotos, pays] = await Promise.all([
      fileChange(db, auth, "donation", row.id, attachmentIds),
      fileChange(db, auth, "donation_pay", row.id, payPhotoIds),
    ]);
    const after = {
      mode: patch.mode ?? row.mode,
      amountPaise: patch.amountPaise ?? row.amountPaise,
      reference: patch.reference !== undefined ? patch.reference : row.reference,
      payPhotos: pays.after ?? pays.before,
    };
    assertMoney(after);
    await assertCashCovers(db, row.collectedBy, cashIn(row) - cashIn(after));
    const diff = changed(
      { ...row, photos: slipPhotos.before, payPhotos: pays.before },
      { ...patch, photos: slipPhotos.after, payPhotos: pays.after },
    );
    if (!diff && !slipPhotos.touched && !pays.touched) return c.json({ ok: true });
    await db.batch([
      db.update(donations).set({ ...patch, updatedAt: Date.now() }).where(eq(donations.id, row.id)),
      ...slipPhotos.statements,
      ...pays.statements,
      audit(c, { action: "update", entity: "donation", entityId: row.id, ...(diff ?? { after: {} }) }),
    ]);
    return c.json({ ok: true });
  })

  .post("/donations/:id/cancel", body(cancelSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadDonation(db, auth, c.req.param("id"));
    if (row.status === "cancelled") throw new ApiError(400, "already_cancelled");
    const [book] = row.bookId ? await db.select().from(slipBooks).where(eq(slipBooks.id, row.bookId)) : [];
    if (!donationRights(auth, row, book, new Set()).canCancel) throw forbidden();
    await assertOpenEvent(db, row.eventId);
    await assertCashCovers(db, row.collectedBy, cashIn(row));
    const { reason } = c.req.valid("json");
    const now = Date.now();
    await db.batch([
      db
        .update(donations)
        .set({ status: "cancelled", cancelledAt: now, cancelledBy: auth.userId, cancelReason: reason, updatedAt: now })
        .where(eq(donations.id, row.id)),
      audit(c, {
        action: "cancel",
        entity: "donation",
        entityId: row.id,
        before: { status: "ok", amountPaise: row.amountPaise },
        after: { status: "cancelled", cancelReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  })

  // ---- Cash with each person, and handing it over
  .get("/cash", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const all = seesCash(auth);
    const [rows, handed] = await Promise.all([
      cashRows(db, all ? undefined : auth.personId),
      db
        .select()
        .from(cashHandovers)
        .where(all ? undefined : eq(cashHandovers.personId, auth.personId))
        .orderBy(desc(cashHandovers.createdAt))
        .limit(200),
    ]);
    return c.json({ rows, handovers: await toHandovers(db, auth, handed) });
  })

  // Handovers already confirmed or refused, newest first, a page at a time.
  .get("/cash/handovers", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const limit = pageLimit(c.req.query("limit"));
    const order = sortOf(HANDOVER_SORTS, "date", { sort: c.req.query("sort"), dir: c.req.query("dir") });
    const rows = await db
      .select()
      .from(cashHandovers)
      .where(
        and(
          ne(cashHandovers.status, "open"),
          seesCash(auth) ? undefined : eq(cashHandovers.personId, auth.personId),
          order.after(c.req.query("cursor")),
        ),
      )
      .orderBy(...order.orderBy)
      .limit(limit + 1);
    const page = order.page(rows, limit);
    return c.json({ items: await toHandovers(db, auth, page.items), next: page.next });
  })

  .post("/cash/handovers", requirePermission("slips.fill"), body(handoverSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, ...input } = c.req.valid("json");
    if (input.date > todayIST()) throw new ApiError(400, "date_in_future");
    const [mine] = await cashRows(db, auth.personId);
    const have = mine ? mine.collectedPaise - mine.confirmedPaise - mine.waitingPaise : 0;
    if (input.amountPaise > have) throw new ApiError(400, "more_than_holding", { have: Math.max(have, 0) / 100 });

    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(cashHandovers).values({ id, ...input, personId: auth.personId, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...linkFiles(db, auth, "handover", id, attachmentIds),
      audit(c, { action: "create", entity: "handover", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .post("/cash/handovers/:id/confirm", requirePermission("cash.confirm"), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadHandover(db, auth, c.req.param("id"));
    if (row.status !== "open") throw new ApiError(400, "not_open");
    // The person who gave the cash cannot be the one who says it arrived.
    if (row.personId === auth.personId) throw new ApiError(403, "own_handover");
    const now = Date.now();
    await db.batch([
      db
        .update(cashHandovers)
        .set({ status: "confirmed", decidedAt: now, decidedBy: auth.userId, updatedAt: now })
        .where(and(eq(cashHandovers.id, row.id), eq(cashHandovers.status, "open"))),
      audit(c, { action: "check", entity: "handover", entityId: row.id, after: { amountPaise: row.amountPaise } }),
    ]);
    return c.json({ ok: true });
  })

  // The treasurer says the cash did not arrive, or the giver takes back a wrong entry.
  .post("/cash/handovers/:id/reject", body(cancelSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadHandover(db, auth, c.req.param("id"));
    if (row.status !== "open") throw new ApiError(400, "not_open");
    if (row.personId !== auth.personId && !can(auth.permissions, "cash.confirm")) throw forbidden();
    const { reason } = c.req.valid("json");
    const now = Date.now();
    await db.batch([
      db
        .update(cashHandovers)
        .set({ status: "rejected", rejectReason: reason, decidedAt: now, decidedBy: auth.userId, updatedAt: now })
        .where(eq(cashHandovers.id, row.id)),
      audit(c, {
        action: "reject",
        entity: "handover",
        entityId: row.id,
        before: { status: "open", amountPaise: row.amountPaise },
        after: { status: "rejected", rejectReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });

/** The slip number must be in the book, not used yet, and the person must be allowed to write in it. */
async function assertFreeSlip(db: DB, auth: Auth, book: BookRow, slipNo: number | null) {
  if (book.status === "archived") throw new ApiError(400, "book_archived");
  if (!canFill(auth, book)) throw forbidden();
  if (slipNo === null || slipNo < book.fromNo || slipNo > book.toNo) {
    throw new ApiError(400, "slip_out_of_range", { from: book.fromNo, to: book.toNo });
  }
  const [used] = await db
    .select({ id: donations.id })
    .from(donations)
    .where(and(eq(donations.bookId, book.id), eq(donations.slipNo, slipNo)));
  if (used) throw new ApiError(400, "slip_used", { no: slipNo });
}
