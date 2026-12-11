import { and, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { Hono } from "hono";
import { isDay, monthRange, todayIST } from "../../shared/dates";
import { can } from "../../shared/permissions";
import { cancelSchema, expensePatchSchema, expenseSchema } from "../../shared/schemas";
import type { Expense } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { personOfLogin } from "../db/lookup";
import { attachments, expenses, masterItems, people, places, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";
import { assertOpenEvent } from "./events";
import { assertSeesDeposits } from "./finance";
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

/** What the person asking may do with an expense. Nobody checks their own. */
function rights(auth: Auth, row: Row, trusteeAbovePaise: number) {
  const own = isOwn(auth, row);
  const open = row.status === "open";
  const needed = row.amountPaise > trusteeAbovePaise ? "expenses.check_large" : "expenses.check";
  return {
    canEdit: open && (own || checks(auth)),
    canCheck: open && !own && (can(auth.permissions, needed) || can(auth.permissions, "expenses.check_large")),
    canReject: row.status !== "rejected" && (checks(auth) || (own && open)),
  };
}

async function toExpenses(db: DB, auth: Auth, rows: Row[], files: { id: string; expenseId: string | null }[]) {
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
      attachmentIds: files.filter((f) => f.expenseId === r.id).map((f) => f.id),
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

/** Bill photos are uploaded first, then tied to the expense when it is saved. */
function linkFiles(db: DB, auth: Auth, expenseId: string, ids: string[]) {
  return ids.map((id) =>
    db
      .update(attachments)
      .set({ entity: "expense", entityId: expenseId })
      .where(
        and(
          eq(attachments.id, id),
          eq(attachments.createdBy, auth.userId),
          or(isNull(attachments.entityId), eq(attachments.entityId, expenseId)),
        ),
      ),
  );
}

export const expenseRoutes = new Hono<AppEnv>()
  // ---- Files
  .post("/files", async (c) => {
    // Photos go with expenses, slips and cash handed over.
    const held = c.get("auth").permissions;
    if (!can(held, "expenses.add") && !can(held, "slips.fill") && !can(held, "finance.manage")) {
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
    if (file.entity === "expense" && file.entityId) await loadOne(db, auth, file.entityId);
    else if (file.entity === "donation" && file.entityId) await loadDonation(db, auth, file.entityId);
    else if (file.entity === "handover" && file.entityId) await loadHandover(db, auth, file.entityId);
    else if (file.entity === "deposit") assertSeesDeposits(auth);
    else if (file.createdBy !== auth.userId) throw new ApiError(403, "forbidden");
    const object = await c.env.FILES.get(file.key);
    if (!object) throw notFound();
    return new Response(object.body, {
      headers: {
        "Content-Type": file.contentType,
        "Cache-Control": "private, max-age=86400",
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
        .select({ id: attachments.id, expenseId: attachments.entityId })
        .from(attachments)
        .innerJoin(expenses, eq(expenses.id, attachments.entityId))
        .where(and(eq(attachments.entity, "expense"), where)),
    ]);
    return c.json(await toExpenses(db, auth, rows, files));
  })

  .get("/expenses/:id", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const row = await loadOne(db, auth, c.req.param("id"));
    const files = await db
      .select({ id: attachments.id, expenseId: attachments.entityId })
      .from(attachments)
      .where(and(eq(attachments.entity, "expense"), eq(attachments.entityId, row.id)));
    const [expense] = await toExpenses(db, auth, [row], files);
    return c.json(expense);
  })

  .post("/expenses", requirePermission("expenses.add"), body(expenseSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, spentBy, ...input } = c.req.valid("json");
    // Entering an expense in someone else's name is for those who see all expenses.
    const spender = spentBy && seesAll(auth) ? spentBy : auth.personId;
    await assertRefs(db, { ...input, spentBy: spender });
    await assertOpenEvent(db, input.eventId);

    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(expenses).values({ id, ...input, spentBy: spender, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...linkFiles(db, auth, id, attachmentIds),
      audit(c, {
        action: "create",
        entity: "expense",
        entityId: id,
        after: { ...input, spentBy: spender, bills: attachmentIds.length },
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
    const { attachmentIds, ...patch } = c.req.valid("json");
    if (patch.spentBy && patch.spentBy !== row.spentBy && !seesAll(auth)) throw new ApiError(403, "forbidden");
    await assertRefs(db, {
      ...patch,
      placeId: patch.placeId === undefined ? row.placeId : patch.placeId,
      teamId: patch.teamId === undefined ? row.teamId : patch.teamId,
    });

    if (patch.eventId !== undefined && patch.eventId !== row.eventId) await assertOpenEvent(db, patch.eventId);

    const before = await db
      .select({ id: attachments.id })
      .from(attachments)
      .where(and(eq(attachments.entity, "expense"), eq(attachments.entityId, row.id)));
    const removed = attachmentIds ? before.filter((f) => !attachmentIds.includes(f.id)).map((f) => f.id) : [];
    const diff = changed(
      { ...row, bills: before.length },
      { ...patch, ...(attachmentIds ? { bills: attachmentIds.length } : {}) },
    );
    const added = (attachmentIds ?? []).filter((id) => !before.some((f) => f.id === id));
    if (!diff && !removed.length && !added.length) return c.json({ ok: true });
    await db.batch([
      db.update(expenses).set({ ...patch, updatedAt: Date.now() }).where(eq(expenses.id, row.id)),
      // A removed photo is only untied; the file itself is kept.
      ...removed.map((id) => db.update(attachments).set({ entity: "removed" }).where(eq(attachments.id, id))),
      ...linkFiles(db, auth, row.id, added),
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
  });
