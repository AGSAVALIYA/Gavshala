import { type SQL, and, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { isDay, monthRange, todayIST } from "../../shared/dates";
import { expenseRights, oldestExpenseDay } from "../../shared/expenses";
import { FILE_KINDS, checkUpload, isFileType } from "../../shared/files";
import { type Permission, can } from "../../shared/permissions";
import { cancelSchema, expensePatchSchema, expenseSchema, reimbursementSchema } from "../../shared/schemas";
import type { Expense, PaybackRow, Reimbursement } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { chunks } from "../db/chunks";
import { fileChange, filesOf, linkFiles } from "../db/files";
import { personOfLogin } from "../db/lookup";
import { attachments, auditLog, expenses, masterItems, people, places, reimbursements, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { pageLimit, sortOf, type SortWay } from "../paging";
import { body } from "../validate";
import { assertOpenEvent, closedEventIds } from "./events";
import { assertSeesDeposits } from "./finance";
import { maySeeLandPapers } from "./land";
import { readSettings } from "./lists";
import { loadDonation, loadHandover } from "./slips";

type Row = typeof expenses.$inferSelect;


const isOwn = (auth: Auth, row: Row) => row.spentBy === auth.personId || row.createdBy === auth.userId;
const seesAll = (auth: Auth) => can(auth.permissions, "expenses.view_all");
/** Those who look after pay-backs see everyone's own-pocket money. */
const seesPayback = (auth: Auth) => seesAll(auth) || can(auth.permissions, "expenses.refund");
/** Whoever enters records that can carry a photo may upload one. */
const UPLOADERS: Permission[] = ["expenses.add", "expenses.refund", "slips.fill", "finance.manage", "cattle.record", "land.manage"];
/** The two groups of photos an expense has: the bill, and the payment screenshot. */
const EXPENSE_FILES = ["expense", "expense_pay"];
type FileRow = { id: string; entity: string | null; entityId: string | null };
type EditRow = { entityId: string | null; userId: string | null };

/** The mandals a person leads: a mandal lead sees what was spent for their mandal. */
async function ledTeams(db: DB, auth: Auth): Promise<string[]> {
  if (!auth.personId) return [];
  const rows = await db.select({ id: teams.id }).from(teams).where(eq(teams.leadPersonId, auth.personId));
  return rows.map((r) => r.id);
}

/** Who changed which of the expenses matching `where` after it was entered. */
const editsOf = (db: DB, where: SQL | undefined) =>
  db
    .selectDistinct({ entityId: auditLog.entityId, userId: auditLog.userId })
    .from(auditLog)
    .innerJoin(expenses, eq(expenses.id, auditLog.entityId))
    .where(and(eq(auditLog.entity, "expense"), eq(auditLog.action, "update"), where));

/** What the person asking may do with an expense. Nobody checks what they spent, entered or changed. */
function rights(auth: Auth, row: Row, trusteeAbovePaise: number, edits: EditRow[]) {
  const edited = edits.some((x) => x.entityId === row.id && x.userId === auth.userId);
  return expenseRights(row, { permissions: auth.permissions, own: isOwn(auth, row), edited }, trusteeAbovePaise);
}

async function toExpenses(db: DB, auth: Auth, rows: Row[], files: FileRow[], edits: EditRow[]) {
  const [{ expenseTrusteeAbovePaise }, personOf, closed] = await Promise.all([
    readSettings(db),
    personOfLogin(db),
    closedEventIds(db),
  ]);
  return rows.map((r): Expense => {
    const may = rights(auth, r, expenseTrusteeAbovePaise, edits);
    // A closed event's account is final, so the screens offer no edit or reject for its expenses.
    const locked = !!r.eventId && closed.has(r.eventId);
    return {
      id: r.id,
      date: r.date,
      amountPaise: r.amountPaise,
      categoryId: r.categoryId,
      placeId: r.placeId,
      teamId: r.teamId,
      eventId: r.eventId,
      paidFrom: r.paidFrom,
      spentBy: r.spentBy,
      vendor: r.vendor,
      note: r.note,
      status: r.status,
      checkedAt: r.checkedAt,
      checkedByPersonId: personOf(r.checkedBy),
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
      createdByPersonId: personOf(r.createdBy),
      attachmentIds: filesOf(files, "expense", r.id),
      payPhotoIds: filesOf(files, "expense_pay", r.id),
      reimbursementId: r.reimbursementId,
      ...may,
      canEdit: may.canEdit && !locked,
      canReject: may.canReject && !locked,
    };
  });
}

/** One expense, for someone who may see it: its spender, whoever entered it, a mandal's lead, or those who see all. */
async function loadOne(db: DB, auth: Auth, id: string): Promise<Row> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!row) throw notFound();
  if (seesAll(auth) || isOwn(auth, row)) return row;
  if (row.teamId && (await ledTeams(db, auth)).includes(row.teamId)) return row;
  throw new ApiError(403, "forbidden");
}

/** Everything about one expense the screens need, as the person asking sees it. */
async function describe(db: DB, auth: Auth, row: Row) {
  const [files, edits] = await Promise.all([
    db
      .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
      .from(attachments)
      .where(and(inArray(attachments.entity, EXPENSE_FILES), eq(attachments.entityId, row.id))),
    editsOf(db, eq(expenses.id, row.id)),
  ]);
  const [expense] = await toExpenses(db, auth, [row], files, edits);
  return expense!;
}

/** One page of pay-backs made, as the person asking may see them: everyone's, or only their own. */
type GivenRow = typeof reimbursements.$inferSelect;
/** Pay-backs by day, or by how much was given. */
const GIVEN_SORTS: Record<"date" | "amount", SortWay<GivenRow>> = {
  date: { by: [reimbursements.date, reimbursements.createdAt, reimbursements.id], key: (r) => [r.date, r.createdAt, r.id] },
  amount: {
    by: [reimbursements.amountPaise, reimbursements.date, reimbursements.createdAt, reimbursements.id],
    key: (r) => [r.amountPaise, r.date, r.createdAt, r.id],
  },
};

async function givenPage(
  db: DB,
  auth: Auth,
  opts: { personId?: string; limit: number; cursor?: string; sort?: string; dir?: string },
) {
  const order = sortOf(GIVEN_SORTS, "date", opts);
  const rows = await db
    .select()
    .from(reimbursements)
    .where(
      and(
        seesPayback(auth) ? undefined : eq(reimbursements.personId, auth.personId),
        opts.personId ? eq(reimbursements.personId, opts.personId) : undefined,
        order.after(opts.cursor),
      ),
    )
    .orderBy(...order.orderBy)
    .limit(opts.limit + 1);
  const page = order.page(rows, opts.limit);
  // Only the expenses and proof photos of the pay-backs on this page are read.
  const parts = await Promise.all(
    chunks(page.items.map((r) => r.id), 1).map((ids) =>
      Promise.all([
        db.select({ id: expenses.id, reimbursementId: expenses.reimbursementId }).from(expenses).where(inArray(expenses.reimbursementId, ids)),
        db
          .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
          .from(attachments)
          .where(and(eq(attachments.entity, "reimbursement"), inArray(attachments.entityId, ids))),
      ]),
    ),
  );
  const covered = parts.flatMap(([e]) => e);
  const files = parts.flatMap(([, f]) => f);
  const personOf = await personOfLogin(db);
  const items: Reimbursement[] = page.items.map((r) => ({
    id: r.id,
    personId: r.personId,
    date: r.date,
    amountPaise: r.amountPaise,
    mode: r.mode,
    note: r.note,
    status: r.status,
    cancelReason: r.cancelReason,
    paidByPersonId: personOf(r.createdBy),
    expenseIds: covered.filter((e) => e.reimbursementId === r.id).map((e) => e.id),
    attachmentIds: filesOf(files, "reimbursement", r.id),
  }));
  return { items, next: page.next };
}

/** Checks the things an expense points at really exist and are in use. */
async function assertRefs(
  db: DB,
  input: { categoryId?: string; placeId?: string | null; teamId?: string | null; spentBy?: string; date?: string },
) {
  if (input.date) {
    const today = todayIST();
    if (input.date > today) throw new ApiError(400, "date_in_future");
    // A mistyped year would hide the money in a book year nobody looks at any more.
    if (input.date < oldestExpenseDay(today)) throw new ApiError(400, "date_too_old");
  }
  if (input.placeId && input.teamId) throw new ApiError(400, "invalid_input");
  const found = await Promise.all([
    input.categoryId
      ? db
          .select({ id: masterItems.id })
          .from(masterItems)
          .where(and(eq(masterItems.id, input.categoryId), eq(masterItems.list, "expense_category")))
      : [true],
    input.placeId ? db.select({ id: places.id }).from(places).where(eq(places.id, input.placeId)) : [true],
    input.teamId ? db.select({ id: teams.id }).from(teams).where(eq(teams.id, input.teamId)) : [true],
    input.spentBy ? db.select({ id: people.id }).from(people).where(eq(people.id, input.spentBy)) : [true],
  ]);
  if (found.some((rows) => rows.length === 0)) throw new ApiError(400, "invalid_input");
}

/** A batch stopped on purpose by a guard statement (see the pay-back) shows up as this database error. */
const isGuardStop = (err: unknown) => /NOT NULL constraint failed/i.test(`${err} ${(err as { cause?: unknown })?.cause ?? ""}`);

export const expenseRoutes = new Hono<AppEnv>()
  // ---- Files
  .post("/files", async (c) => {
    // Photos go with expenses, slips and cash handed over.
    const held = c.get("auth").permissions;
    if (!UPLOADERS.some((p) => can(held, p))) {
      throw new ApiError(403, "forbidden");
    }
    const contentType = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!isFileType(contentType)) throw new ApiError(400, "file_type");
    // The size is known before the body is read; a file too big is refused without reading it.
    if (Number(c.req.header("content-length") ?? 0) > FILE_KINDS[contentType].maxBytes) throw new ApiError(400, "file_too_big");
    const data = await c.req.arrayBuffer();
    // Photos and PDFs only, each within its size, and really what it says it is (a PDF starts with "%PDF").
    const check = checkUpload(contentType, new Uint8Array(data));
    if (!check.ok) throw new ApiError(400, check.error);
    const { ext } = check;

    const id = crypto.randomUUID();
    const key = `${todayIST().slice(0, 7)}/${id}.${ext}`;
    await c.env.FILES.put(key, data, { httpMetadata: { contentType } });
    await c.get("db").insert(attachments).values({
      id,
      key,
      contentType,
      size: data.byteLength,
      createdAt: Date.now(),
      createdBy: c.get("auth").userId,
    });
    return c.json({ id }, 201);
  })

  .get("/files/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [file] = await db.select().from(attachments).where(eq(attachments.id, c.req.param("id")));
    if (!file) throw notFound();
    // A file is shown to whoever may see the record it belongs to.
    if ((file.entity === "expense" || file.entity === "expense_pay") && file.entityId) await loadOne(db, auth, file.entityId);
    else if (file.entity === "reimbursement" && file.entityId) await loadReimbursement(db, auth, file.entityId);
    else if ((file.entity === "donation" || file.entity === "donation_pay") && file.entityId) await loadDonation(db, auth, file.entityId);
    else if (file.entity === "handover" && file.entityId) await loadHandover(db, auth, file.entityId);
    else if (file.entity === "deposit") assertSeesDeposits(auth);
    // Photos of animals are open to every member, like the cattle register.
    else if (file.entity === "cattle") void 0;
    // Land papers only to those who may see them (see maySeeLandPapers).
    else if (file.entity === "land" && !maySeeLandPapers(auth)) throw new ApiError(403, "forbidden");
    else if (file.entity === "land") void 0;
    else if (file.createdBy !== auth.userId) throw new ApiError(403, "forbidden");
    const object = await c.env.FILES.get(file.key);
    if (!object) throw notFound();
    return new Response(object.body, {
      headers: {
        "Content-Type": file.contentType,
        "Cache-Control": "private, max-age=86400",
        // On a shared phone, one person's saved copy must not be shown to the next person who logs in.
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  })

  // ---- Expenses
  .get("/expenses", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const month = c.req.query("month") ?? todayIST().slice(0, 7);
    if (!isDay(`${month}-01`)) throw new ApiError(400, "invalid_date");
    const { from, to } = monthRange(month);
    const all = c.req.query("scope") === "all" && seesAll(auth);
    const led = all ? [] : await ledTeams(db, auth);
    const where = and(
      gte(expenses.date, from),
      lte(expenses.date, to),
      all
        ? undefined
        : or(
            eq(expenses.spentBy, auth.personId),
            eq(expenses.createdBy, auth.userId),
            led.length ? inArray(expenses.teamId, led) : undefined,
          ),
    );
    const [rows, files, edits] = await Promise.all([
      db.select().from(expenses).where(where).orderBy(desc(expenses.date), desc(expenses.createdAt)).limit(1000),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .innerJoin(expenses, eq(expenses.id, attachments.entityId))
        .where(and(inArray(attachments.entity, EXPENSE_FILES), where)),
      editsOf(db, where),
    ]);
    return c.json(await toExpenses(db, auth, rows, files, edits));
  })

  .get("/expenses/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    return c.json(await describe(db, auth, row));
  })

  .post("/expenses", requirePermission("expenses.add"), body(expenseSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, payPhotoIds: sentPayPhotos, spentBy, ...input } = c.req.valid("json");
    // Entering an expense in someone else's name is for those who see all expenses.
    if (spentBy && spentBy !== auth.personId && !seesAll(auth)) throw new ApiError(403, "forbidden");
    const spender = spentBy ?? auth.personId;
    // Cash from the Gavshala's box has no payment screenshot.
    const payPhotoIds = input.paidFrom === "cash" ? [] : sentPayPhotos;
    await assertRefs(db, { ...input, spentBy: spender });
    await assertOpenEvent(db, input.eventId);

    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(expenses).values({ id, ...input, spentBy: spender, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...linkFiles(db, auth, "expense", id, attachmentIds),
      ...linkFiles(db, auth, "expense_pay", id, payPhotoIds),
      audit(c, {
        action: "create",
        entity: "expense",
        entityId: id,
        after: { ...input, spentBy: spender, bills: attachmentIds.length, payPhotos: payPhotoIds.length },
      }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/expenses/:id", body(expensePatchSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const { expenseTrusteeAbovePaise } = await readSettings(db);
    if (!rights(auth, row, expenseTrusteeAbovePaise, []).canEdit) {
      throw new ApiError(row.reimbursementId ? 400 : 403, row.reimbursementId ? "already_paid_back" : "forbidden");
    }
    const { attachmentIds, payPhotoIds: sentPayPhotos, ...patch } = c.req.valid("json");
    if (patch.spentBy && patch.spentBy !== row.spentBy && !seesAll(auth)) throw new ApiError(403, "forbidden");
    // Cash from the Gavshala's box has no payment screenshot: switching to cash lets go of any.
    const payPhotoIds = (patch.paidFrom ?? row.paidFrom) === "cash" ? [] : sentPayPhotos;
    await assertRefs(db, {
      ...patch,
      placeId: patch.placeId === undefined ? row.placeId : patch.placeId,
      teamId: patch.teamId === undefined ? row.teamId : patch.teamId,
    });

    const [bills, pays] = await Promise.all([
      fileChange(db, auth, "expense", row.id, attachmentIds),
      fileChange(db, auth, "expense_pay", row.id, payPhotoIds),
    ]);
    const diff = changed(
      { ...row, bills: bills.before, payPhotos: pays.before },
      { ...patch, bills: bills.after, payPhotos: pays.after },
    );
    if (!diff && !bills.touched && !pays.touched) return c.json({ ok: true });
    // A closed event's account is final; reopen the event for a late correction.
    await assertOpenEvent(db, row.eventId);
    if (patch.eventId !== undefined && patch.eventId !== row.eventId) await assertOpenEvent(db, patch.eventId);
    // What was checked is no longer what is there: it goes back to be checked again, by someone else.
    const reopen = row.status === "checked";
    const history = diff ?? { before: {}, after: {} };
    await db.batch([
      db
        .update(expenses)
        .set({ ...patch, ...(reopen ? { status: "open", checkedAt: null, checkedBy: null } : {}), updatedAt: Date.now() })
        .where(and(eq(expenses.id, row.id), isNull(expenses.reimbursementId), ne(expenses.status, "rejected"))),
      ...bills.statements,
      ...pays.statements,
      audit(c, {
        action: "update",
        entity: "expense",
        entityId: row.id,
        before: reopen ? { ...history.before, status: "checked" } : history.before,
        after: reopen ? { ...history.after, status: "open" } : history.after,
      }),
    ]);
    return c.json({ ok: true, reopened: reopen });
  })

  .post("/expenses/:id/check", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const { expenseTrusteeAbovePaise } = await readSettings(db);
    if (row.status !== "open") throw new ApiError(400, "not_open");
    const edits = await editsOf(db, eq(expenses.id, row.id));
    if (!rights(auth, row, expenseTrusteeAbovePaise, edits).canCheck) {
      const edited = edits.some((x) => x.userId === auth.userId);
      throw new ApiError(403, isOwn(auth, row) ? "own_expense" : edited ? "own_edit" : "forbidden");
    }
    await db.batch([
      db
        .update(expenses)
        .set({ status: "checked", checkedAt: Date.now(), checkedBy: auth.userId, updatedAt: Date.now() })
        .where(and(eq(expenses.id, row.id), eq(expenses.status, "open"), eq(expenses.amountPaise, row.amountPaise))),
      audit(c, { action: "check", entity: "expense", entityId: row.id, after: { amountPaise: row.amountPaise } }),
    ]);
    return c.json({ ok: true });
  })

  .post("/expenses/:id/reject", body(cancelSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const { expenseTrusteeAbovePaise } = await readSettings(db);
    if (row.reimbursementId) throw new ApiError(400, "already_paid_back");
    if (row.status === "rejected") throw new ApiError(400, "not_open");
    const edits = await editsOf(db, eq(expenses.id, row.id));
    if (!rights(auth, row, expenseTrusteeAbovePaise, edits).canReject) throw new ApiError(403, "forbidden");
    // Rejecting takes money out of an event's account, which is final once the event is closed.
    await assertOpenEvent(db, row.eventId);
    const { reason } = c.req.valid("json");
    await db.batch([
      db
        .update(expenses)
        .set({ status: "rejected", rejectReason: reason, checkedAt: Date.now(), checkedBy: auth.userId, updatedAt: Date.now() })
        .where(and(eq(expenses.id, row.id), isNull(expenses.reimbursementId), ne(expenses.status, "rejected"))),
      audit(c, {
        action: "reject",
        entity: "expense",
        entityId: row.id,
        before: { status: row.status },
        after: { status: "rejected", rejectReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  })

  // ---- Giving back money a member spent from their own pocket

  // Who is owed how much, and the latest pay-backs made. A member without the right sees only their own.
  .get("/payback", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const all = seesPayback(auth);
    const [owed, given] = await Promise.all([
      db
        .select({ id: expenses.id, spentBy: expenses.spentBy, amountPaise: expenses.amountPaise, status: expenses.status })
        .from(expenses)
        .where(
          and(
            eq(expenses.paidFrom, "own"),
            ne(expenses.status, "rejected"),
            isNull(expenses.reimbursementId),
            all ? undefined : eq(expenses.spentBy, auth.personId),
          ),
        ),
      givenPage(db, auth, { limit: pageLimit(c.req.query("limit")) }),
    ]);
    const byPerson = new Map<string, PaybackRow>();
    for (const e of owed) {
      const row = byPerson.get(e.spentBy) ?? { personId: e.spentBy, readyPaise: 0, readyCount: 0, waitingPaise: 0 };
      if (e.status === "checked") {
        row.readyPaise += e.amountPaise;
        row.readyCount += 1;
      } else row.waitingPaise += e.amountPaise;
      byPerson.set(e.spentBy, row);
    }
    return c.json({ rows: [...byPerson.values()], reimbursements: given.items, next: given.next });
  })

  // Pay-backs made, newest first, a page at a time; `personId` for one member's only.
  .get("/payback/given", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const personId = c.req.query("personId") || undefined;
    if (personId && !seesPayback(auth) && personId !== auth.personId) throw new ApiError(403, "forbidden");
    return c.json(
      await givenPage(db, auth, {
        personId,
        limit: pageLimit(c.req.query("limit")),
        cursor: c.req.query("cursor"),
        sort: c.req.query("sort"),
        dir: c.req.query("dir"),
      }),
    );
  })

  // The checked own-pocket expenses of one member that are still to be paid back.
  .get("/payback/:personId", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const personId = c.req.param("personId");
    if (!seesPayback(auth) && personId !== auth.personId) throw new ApiError(403, "forbidden");
    const where = and(
      eq(expenses.spentBy, personId),
      eq(expenses.paidFrom, "own"),
      ne(expenses.status, "rejected"),
      isNull(expenses.reimbursementId),
    );
    const [rows, files, edits] = await Promise.all([
      db.select().from(expenses).where(where).orderBy(desc(expenses.date), desc(expenses.createdAt)),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .innerJoin(expenses, eq(expenses.id, attachments.entityId))
        .where(and(inArray(attachments.entity, EXPENSE_FILES), where)),
      editsOf(db, where),
    ]);
    return c.json(await toExpenses(db, auth, rows, files, edits));
  })

  .post("/payback", requirePermission("expenses.refund"), body(reimbursementSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, expenseIds, ...input } = c.req.valid("json");
    if (input.date > todayIST()) throw new ApiError(400, "date_in_future");
    // Nobody records paying money back to themselves.
    if (input.personId === auth.personId) throw new ApiError(403, "own_payback");
    const wanted = [...new Set(expenseIds)];
    const rows = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.spentBy, input.personId), eq(expenses.paidFrom, "own"), isNull(expenses.reimbursementId)));
    const chosen = rows.filter((r) => wanted.includes(r.id));
    if (chosen.length !== wanted.length) throw new ApiError(400, "already_paid_back");
    if (chosen.some((r) => r.status !== "checked")) throw new ApiError(400, "not_checked");
    const amountPaise = chosen.reduce((s, r) => s + r.amountPaise, 0);
    const id = crypto.randomUUID();
    const now = Date.now();
    try {
      await db.batch([
        db.insert(reimbursements).values({ id, ...input, amountPaise, createdAt: now, updatedAt: now, createdBy: auth.userId }),
        ...chosen.map((r) =>
          db
            .update(expenses)
            .set({ reimbursementId: id, updatedAt: now })
            .where(and(eq(expenses.id, r.id), isNull(expenses.reimbursementId), eq(expenses.status, "checked"))),
        ),
        // Two people saving at the same moment must not both pay the same expense. If any expense was taken
        // (or rejected) in between, this blanks a required field, the database refuses and nothing is saved.
        db
          .update(reimbursements)
          .set({ amountPaise: sql`NULL` })
          .where(
            and(
              eq(reimbursements.id, id),
              sql`(SELECT count(*) FROM ${expenses} WHERE ${expenses.reimbursementId} = ${id}) <> ${chosen.length}`,
            ),
          ),
        ...linkFiles(db, auth, "reimbursement", id, attachmentIds),
        audit(c, {
          action: "create",
          entity: "reimbursement",
          entityId: id,
          after: { ...input, amountPaise, expenses: chosen.length, photos: attachmentIds.length },
        }),
      ]);
    } catch (err) {
      if (isGuardStop(err)) throw new ApiError(400, "already_paid_back");
      throw err;
    }
    return c.json({ id, amountPaise }, 201);
  })

  // A pay-back entered by mistake. Its expenses go back to "still to pay".
  .post("/payback/:id/cancel", requirePermission("expenses.refund"), body(cancelSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(reimbursements).where(eq(reimbursements.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "cancelled") throw new ApiError(400, "already_cancelled");
    // Undoing money given to oneself would put it back on the owed list to be paid again.
    if (row.personId === c.get("auth").personId) throw new ApiError(403, "own_payback");
    const { reason } = c.req.valid("json");
    // The history keeps which expenses it covered; the expenses themselves forget it and are owed again.
    const covered = await db.select({ id: expenses.id }).from(expenses).where(eq(expenses.reimbursementId, row.id));
    const now = Date.now();
    await db.batch([
      db
        .update(reimbursements)
        .set({ status: "cancelled", cancelReason: reason, updatedAt: now })
        .where(and(eq(reimbursements.id, row.id), eq(reimbursements.status, "ok"))),
      db.update(expenses).set({ reimbursementId: null, updatedAt: now }).where(eq(expenses.reimbursementId, row.id)),
      audit(c, {
        action: "cancel",
        entity: "reimbursement",
        entityId: row.id,
        before: { status: "ok", personId: row.personId, amountPaise: row.amountPaise, expenses: covered.length },
        after: { status: "cancelled", cancelReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });

/** A pay-back's screenshot is for the member it was paid to and those who look after pay-backs. */
async function loadReimbursement(db: DB, auth: Auth, id: string) {
  const [row] = await db.select().from(reimbursements).where(eq(reimbursements.id, id));
  if (!row) throw notFound();
  if (!seesPayback(auth) && row.personId !== auth.personId) throw new ApiError(403, "forbidden");
  return row;
}
