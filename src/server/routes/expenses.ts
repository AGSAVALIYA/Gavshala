import { and, desc, eq, gte, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { Hono } from "hono";
import { isDay, monthRange, todayIST } from "../../shared/dates";
import { type Permission, can } from "../../shared/permissions";
import { cancelSchema, expensePatchSchema, expenseSchema, reimbursementSchema } from "../../shared/schemas";
import type { Expense, PaybackRow, Reimbursement } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { fileChange, filesOf, linkFiles } from "../db/files";
import { personOfLogin } from "../db/lookup";
import { attachments, expenses, masterItems, people, places, reimbursements, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";
import { assertOpenEvent } from "./events";
import { assertSeesDeposits } from "./finance";
import { maySeeLandPapers } from "./land";
import { readSettings } from "./lists";
import { loadDonation, loadHandover } from "./slips";

type Row = typeof expenses.$inferSelect;

const FILE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const isOwn = (auth: Auth, row: Row) => row.spentBy === auth.personId || row.createdBy === auth.userId;
const seesAll = (auth: Auth) => can(auth.permissions, "expenses.view_all");
const checks = (auth: Auth) =>
  can(auth.permissions, "expenses.check") || can(auth.permissions, "expenses.check_large");
/** Those who look after pay-backs see everyone's own-pocket money. */
const seesPayback = (auth: Auth) => seesAll(auth) || can(auth.permissions, "expenses.refund");
/** Whoever enters records that can carry a photo may upload one. */
const UPLOADERS: Permission[] = ["expenses.add", "expenses.refund", "slips.fill", "finance.manage", "cattle.record", "land.manage"];
/** The two groups of photos an expense has: the bill, and the payment screenshot. */
const EXPENSE_FILES = ["expense", "expense_pay"];
type FileRow = { id: string; entity: string | null; entityId: string | null };

/** What the person asking may do with an expense. Nobody checks their own. */
function rights(auth: Auth, row: Row, trusteeAbovePaise: number) {
  const own = isOwn(auth, row);
  const open = row.status === "open";
  const needed = row.amountPaise > trusteeAbovePaise ? "expenses.check_large" : "expenses.check";
  return {
    canEdit: open && (own || checks(auth)),
    canCheck: open && !own && (can(auth.permissions, needed) || can(auth.permissions, "expenses.check_large")),
    // Money already given back cannot be undone by rejecting the expense; cancel the pay-back first.
    canReject: row.status !== "rejected" && !row.reimbursementId && (checks(auth) || (own && open)),
  };
}

async function toExpenses(db: DB, auth: Auth, rows: Row[], files: FileRow[]) {
  const [{ expenseTrusteeAbovePaise }, personOf] = await Promise.all([readSettings(db), personOfLogin(db)]);
  return rows.map(
    (r): Expense => ({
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
      ...rights(auth, r, expenseTrusteeAbovePaise),
    }),
  );
}

async function loadOne(db: DB, auth: Auth, id: string): Promise<Row> {
  const [row] = await db.select().from(expenses).where(eq(expenses.id, id));
  if (!row) throw notFound();
  if (!seesAll(auth) && !isOwn(auth, row)) throw new ApiError(403, "forbidden");
  return row;
}

/** Checks the things an expense points at really exist and are in use. */
async function assertRefs(
  db: DB,
  input: { categoryId?: string; placeId?: string | null; teamId?: string | null; spentBy?: string; date?: string },
) {
  if (input.date && input.date > todayIST()) throw new ApiError(400, "date_in_future");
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

export const expenseRoutes = new Hono<AppEnv>()
  // ---- Files
  .post("/files", async (c) => {
    // Photos go with expenses, slips and cash handed over.
    const held = c.get("auth").permissions;
    if (!UPLOADERS.some((p) => can(held, p))) {
      throw new ApiError(403, "forbidden");
    }
    const contentType = (c.req.header("content-type") ?? "").split(";")[0]!.trim();
    const ext = FILE_TYPES[contentType];
    if (!ext) throw new ApiError(400, "file_type");
    const data = await c.req.arrayBuffer();
    if (data.byteLength === 0 || data.byteLength > MAX_FILE_BYTES) throw new ApiError(400, "file_too_big");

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
    const where = and(
      gte(expenses.date, from),
      lte(expenses.date, to),
      all ? undefined : or(eq(expenses.spentBy, auth.personId), eq(expenses.createdBy, auth.userId)),
    );
    const [rows, files] = await Promise.all([
      db.select().from(expenses).where(where).orderBy(desc(expenses.date), desc(expenses.createdAt)).limit(1000),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .innerJoin(expenses, eq(expenses.id, attachments.entityId))
        .where(and(inArray(attachments.entity, EXPENSE_FILES), where)),
    ]);
    return c.json(await toExpenses(db, auth, rows, files));
  })

  .get("/expenses/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const files = await db
      .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
      .from(attachments)
      .where(and(inArray(attachments.entity, EXPENSE_FILES), eq(attachments.entityId, row.id)));
    const [expense] = await toExpenses(db, auth, [row], files);
    return c.json(expense);
  })

  .post("/expenses", requirePermission("expenses.add"), body(expenseSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, payPhotoIds, spentBy, ...input } = c.req.valid("json");
    // Entering an expense in someone else's name is for those who see all expenses.
    const spender = spentBy && seesAll(auth) ? spentBy : auth.personId;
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
    if (!rights(auth, row, expenseTrusteeAbovePaise).canEdit) throw new ApiError(403, "forbidden");
    const { attachmentIds, payPhotoIds, ...patch } = c.req.valid("json");
    if (patch.spentBy && patch.spentBy !== row.spentBy && !seesAll(auth)) throw new ApiError(403, "forbidden");
    await assertRefs(db, {
      ...patch,
      placeId: patch.placeId === undefined ? row.placeId : patch.placeId,
      teamId: patch.teamId === undefined ? row.teamId : patch.teamId,
    });

    if (patch.eventId !== undefined && patch.eventId !== row.eventId) await assertOpenEvent(db, patch.eventId);

    const [bills, pays] = await Promise.all([
      fileChange(db, auth, "expense", row.id, attachmentIds),
      fileChange(db, auth, "expense_pay", row.id, payPhotoIds),
    ]);
    const diff = changed(
      { ...row, bills: bills.before, payPhotos: pays.before },
      { ...patch, bills: bills.after, payPhotos: pays.after },
    );
    if (!diff && !bills.touched && !pays.touched) return c.json({ ok: true });
    await db.batch([
      db.update(expenses).set({ ...patch, updatedAt: Date.now() }).where(eq(expenses.id, row.id)),
      ...bills.statements,
      ...pays.statements,
      audit(c, { action: "update", entity: "expense", entityId: row.id, ...(diff ?? { after: {} }) }),
    ]);
    return c.json({ ok: true });
  })

  .post("/expenses/:id/check", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const { expenseTrusteeAbovePaise } = await readSettings(db);
    if (row.status !== "open") throw new ApiError(400, "not_open");
    if (!rights(auth, row, expenseTrusteeAbovePaise).canCheck) {
      throw new ApiError(403, isOwn(auth, row) ? "own_expense" : "forbidden");
    }
    await db.batch([
      db
        .update(expenses)
        .set({ status: "checked", checkedAt: Date.now(), checkedBy: auth.userId, updatedAt: Date.now() })
        .where(and(eq(expenses.id, row.id), eq(expenses.status, "open"))),
      audit(c, { action: "check", entity: "expense", entityId: row.id }),
    ]);
    return c.json({ ok: true });
  })

  .post("/expenses/:id/reject", body(cancelSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const { expenseTrusteeAbovePaise } = await readSettings(db);
    if (!rights(auth, row, expenseTrusteeAbovePaise).canReject) throw new ApiError(403, "forbidden");
    const { reason } = c.req.valid("json");
    await db.batch([
      db
        .update(expenses)
        .set({ status: "rejected", rejectReason: reason, checkedAt: Date.now(), checkedBy: auth.userId, updatedAt: Date.now() })
        .where(eq(expenses.id, row.id)),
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

  // Who is owed how much, and the pay-backs made. A member without the right sees only their own.
  .get("/payback", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const all = seesPayback(auth);
    const [owed, paid, files, personOf] = await Promise.all([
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
      db
        .select()
        .from(reimbursements)
        .where(all ? undefined : eq(reimbursements.personId, auth.personId))
        .orderBy(desc(reimbursements.date), desc(reimbursements.createdAt))
        .limit(200),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .where(eq(attachments.entity, "reimbursement")),
      personOfLogin(db),
    ]);
    const covered = await db
      .select({ id: expenses.id, reimbursementId: expenses.reimbursementId })
      .from(expenses)
      .where(and(eq(expenses.paidFrom, "own"), all ? undefined : eq(expenses.spentBy, auth.personId)));
    const byPerson = new Map<string, PaybackRow>();
    for (const e of owed) {
      const row = byPerson.get(e.spentBy) ?? { personId: e.spentBy, readyPaise: 0, readyCount: 0, waitingPaise: 0 };
      if (e.status === "checked") {
        row.readyPaise += e.amountPaise;
        row.readyCount += 1;
      } else row.waitingPaise += e.amountPaise;
      byPerson.set(e.spentBy, row);
    }
    const list: Reimbursement[] = paid.map((r) => ({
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
    return c.json({ rows: [...byPerson.values()], reimbursements: list });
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
    const [rows, files] = await Promise.all([
      db.select().from(expenses).where(where).orderBy(desc(expenses.date), desc(expenses.createdAt)),
      db
        .select({ id: attachments.id, entity: attachments.entity, entityId: attachments.entityId })
        .from(attachments)
        .innerJoin(expenses, eq(expenses.id, attachments.entityId))
        .where(and(inArray(attachments.entity, EXPENSE_FILES), where)),
    ]);
    return c.json(await toExpenses(db, auth, rows, files));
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
    await db.batch([
      db.insert(reimbursements).values({ id, ...input, amountPaise, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...chosen.map((r) =>
        db
          .update(expenses)
          .set({ reimbursementId: id, updatedAt: now })
          .where(and(eq(expenses.id, r.id), isNull(expenses.reimbursementId))),
      ),
      ...linkFiles(db, auth, "reimbursement", id, attachmentIds),
      audit(c, {
        action: "create",
        entity: "reimbursement",
        entityId: id,
        after: { ...input, amountPaise, expenses: chosen.length, photos: attachmentIds.length },
      }),
    ]);
    return c.json({ id, amountPaise }, 201);
  })

  // A pay-back entered by mistake. Its expenses go back to "still to pay".
  .post("/payback/:id/cancel", requirePermission("expenses.refund"), body(cancelSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(reimbursements).where(eq(reimbursements.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "cancelled") throw new ApiError(400, "already_cancelled");
    const { reason } = c.req.valid("json");
    const now = Date.now();
    await db.batch([
      db.update(reimbursements).set({ status: "cancelled", cancelReason: reason, updatedAt: now }).where(eq(reimbursements.id, row.id)),
      db.update(expenses).set({ reimbursementId: null, updatedAt: now }).where(eq(expenses.reimbursementId, row.id)),
      audit(c, {
        action: "cancel",
        entity: "reimbursement",
        entityId: row.id,
        before: { status: "ok", personId: row.personId, amountPaise: row.amountPaise },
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
