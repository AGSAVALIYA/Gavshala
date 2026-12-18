import { and, asc, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { monthRange, todayIST } from "../../shared/dates";
import { can } from "../../shared/permissions";
import {
  accountPatchSchema,
  accountSchema,
  assetPatchSchema,
  assetSchema,
  balanceSchema,
  depositCloseSchema,
  depositPatchSchema,
  depositSchema,
  statementImportSchema,
} from "../../shared/schemas";
import { rowKey } from "../../shared/statement";
import type { Asset, BankAccount, BankImport, BankTxn, FixedDeposit, ImportResult } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { chunks } from "../db/chunks";
import { assets, attachments, bankAccounts, bankImports, bankTxns, fixedDeposits, masterItems, people, places, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, forbidden, notFound } from "../errors";
import { pageLimit, rupeesWord, searchWhere, searchWords, sortOf, type SortWay } from "../paging";
import { body } from "../validate";

/** Photos of FD receipts are for those who may see the trust's money. */
export function assertSeesDeposits(auth: Auth) {
  if (!can(auth.permissions, "finance.view") && !can(auth.permissions, "finance.manage")) throw forbidden();
}

/** Those who may change the bank money may always look at it too. */
const seesMoney = createMiddleware<AppEnv>(async (c, next) => {
  assertSeesDeposits(c.get("auth"));
  await next();
});

/** The mandals this person leads. Their lead may look after those mandals' equipment. */
async function ledTeams(db: DB, auth: Auth): Promise<string[]> {
  return (await db.select({ id: teams.id }).from(teams).where(eq(teams.leadPersonId, auth.personId))).map((t) => t.id);
}

/** "assets.manage" covers every thing; a mandal lead only the things of the mandal they lead. */
export function canManageAsset(auth: Auth, led: string[], asset: { placeId: string | null; teamId: string | null }) {
  if (can(auth.permissions, "assets.manage")) return true;
  return !asset.placeId && !!asset.teamId && led.includes(asset.teamId);
}

function linkFiles(db: DB, auth: Auth, depositId: string, ids: string[]) {
  return ids.map((id) =>
    db
      .update(attachments)
      .set({ entity: "deposit", entityId: depositId })
      .where(
        and(
          eq(attachments.id, id),
          eq(attachments.createdBy, auth.userId),
          or(isNull(attachments.entityId), eq(attachments.entityId, depositId)),
        ),
      ),
  );
}

async function assertAssetRefs(
  db: DB,
  input: { kindId?: string | null; placeId?: string | null; teamId?: string | null; withPersonId?: string | null },
  keptBy: string | null = null,
) {
  const found = await Promise.all([
    input.kindId
      ? db.select({ id: masterItems.id }).from(masterItems).where(and(eq(masterItems.id, input.kindId), eq(masterItems.list, "asset_kind")))
      : [true],
    input.placeId ? db.select({ id: places.id }).from(places).where(eq(places.id, input.placeId)) : [true],
    input.teamId ? db.select({ id: teams.id }).from(teams).where(eq(teams.id, input.teamId)) : [true],
    input.withPersonId
      ? db.select({ id: people.id, isActive: people.isActive }).from(people).where(eq(people.id, input.withPersonId))
      : [true],
  ]);
  if (found.some((rows) => rows.length === 0)) throw new ApiError(400, "invalid_input");
  // A thing can be left with someone who has since left, but not newly given to them.
  const keeper = found[3][0];
  if (typeof keeper === "object" && !keeper.isActive && input.withPersonId !== keptBy) throw new ApiError(400, "person_inactive");
}

type TxnRow = typeof bankTxns.$inferSelect;
/** The orders a statement may be read in: by day (the bank's own line order within a day), or by the money of a line. */
const TXN_SORTS: Record<"date" | "amount", SortWay<TxnRow>> = {
  date: { by: [bankTxns.date, bankTxns.lineNo, bankTxns.id], key: (r) => [r.date, r.lineNo, r.id] },
  amount: {
    // A line is money in or money out, never both; the size of whichever it is.
    by: [sql`(${bankTxns.debitPaise} + ${bankTxns.creditPaise})`, bankTxns.date, bankTxns.lineNo, bankTxns.id],
    key: (r) => [r.debitPaise + r.creditPaise, r.date, r.lineNo, r.id],
  },
};

export const financeRoutes = new Hono<AppEnv>()
  // ---- Bank accounts and fixed deposits
  .get("/finance", seesMoney, async (c) => {
    const db = c.get("db");
    const [accountRows, depositRows, files] = await Promise.all([
      db.select().from(bankAccounts).orderBy(asc(bankAccounts.createdAt)),
      db.select().from(fixedDeposits).orderBy(asc(fixedDeposits.maturityDate)),
      db.select({ id: attachments.id, entityId: attachments.entityId }).from(attachments).where(eq(attachments.entity, "deposit")),
    ]);
    const accounts: BankAccount[] = accountRows.map((a) => ({
      id: a.id,
      name: a.name,
      bankName: a.bankName,
      branch: a.branch,
      accountNo: a.accountNo,
      kind: a.kind,
      balancePaise: a.balancePaise,
      balanceOn: a.balanceOn,
      note: a.note,
      isActive: a.isActive,
    }));
    const deposits: FixedDeposit[] = depositRows.map((d) => ({
      id: d.id,
      bankName: d.bankName,
      fdNo: d.fdNo,
      principalPaise: d.principalPaise,
      rateBp: d.rateBp,
      startDate: d.startDate,
      maturityDate: d.maturityDate,
      maturityPaise: d.maturityPaise,
      note: d.note,
      status: d.status,
      closedOn: d.closedOn,
      closedPaise: d.closedPaise,
      attachmentIds: files.filter((f) => f.entityId === d.id).map((f) => f.id),
      renewedFrom: d.renewedFrom,
      renewedInto: depositRows.find((x) => x.renewedFrom === d.id)?.id ?? null,
    }));
    return c.json({ accounts, deposits });
  })

  .post("/finance/accounts", requirePermission("finance.manage"), body(accountSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(bankAccounts).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "bank_account", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/finance/accounts/:id", requirePermission("finance.manage"), body(accountPatchSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, c.req.param("id")));
    if (!row) throw notFound();
    const patch = c.req.valid("json");
    // Closing an account that still shows money would make that money vanish from the total.
    // Write the balance as zero first (the money moved to another account).
    if (patch.isActive === false && row.isActive && row.balancePaise !== 0) throw new ApiError(400, "account_has_balance");
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(bankAccounts).set({ ...patch, updatedAt: Date.now() }).where(eq(bankAccounts.id, row.id)),
        audit(c, { action: "update", entity: "bank_account", entityId: row.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  // The balance as read from the passbook or the bank's app, with the day it was read.
  .post("/finance/accounts/:id/balance", requirePermission("finance.manage"), body(balanceSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, c.req.param("id")));
    if (!row) throw notFound();
    if (!row.isActive) throw new ApiError(400, "account_closed");
    const input = c.req.valid("json");
    if (input.balanceOn > todayIST()) throw new ApiError(400, "date_in_future");
    // A balance of an earlier day than the one already written would put an old figure over a newer one.
    if (row.balanceOn && input.balanceOn < row.balanceOn) throw new ApiError(400, "balance_older", { day: row.balanceOn });
    await db.batch([
      db.update(bankAccounts).set({ ...input, updatedAt: Date.now() }).where(eq(bankAccounts.id, row.id)),
      audit(c, {
        action: "update",
        entity: "bank_account",
        entityId: row.id,
        before: { balancePaise: row.balancePaise, balanceOn: row.balanceOn },
        after: input,
      }),
    ]);
    return c.json({ ok: true });
  })

  .post("/finance/deposits", requirePermission("finance.manage"), body(depositSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { attachmentIds, ...input } = c.req.valid("json");
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(fixedDeposits).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      ...linkFiles(db, auth, id, attachmentIds),
      audit(c, { action: "create", entity: "deposit", entityId: id, after: { ...input, photos: attachmentIds.length } }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/finance/deposits/:id", requirePermission("finance.manage"), body(depositPatchSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [row] = await db.select().from(fixedDeposits).where(eq(fixedDeposits.id, c.req.param("id")));
    if (!row) throw notFound();
    const { attachmentIds, ...patch } = c.req.valid("json");
    if ((patch.maturityDate ?? row.maturityDate) <= (patch.startDate ?? row.startDate)) throw new ApiError(400, "bad_dates");
    const maturity = patch.maturityPaise === undefined ? row.maturityPaise : patch.maturityPaise;
    if (maturity !== null && maturity < (patch.principalPaise ?? row.principalPaise)) throw new ApiError(400, "maturity_below_principal");
    // Once closed, what was put in and what came back are settled; only the note, number and photos may be fixed.
    const settled = ["principalPaise", "rateBp", "startDate", "maturityDate", "maturityPaise", "bankName"] as const;
    if (row.status === "closed" && settled.some((k) => patch[k] !== undefined && patch[k] !== row[k])) throw new ApiError(400, "already_closed");
    const before = await db
      .select({ id: attachments.id })
      .from(attachments)
      .where(and(eq(attachments.entity, "deposit"), eq(attachments.entityId, row.id)));
    const removed = attachmentIds ? before.filter((f) => !attachmentIds.includes(f.id)).map((f) => f.id) : [];
    const added = (attachmentIds ?? []).filter((id) => !before.some((f) => f.id === id));
    const diff = changed({ ...row, photos: before.length }, { ...patch, ...(attachmentIds ? { photos: attachmentIds.length } : {}) });
    if (!diff && !removed.length && !added.length) return c.json({ ok: true });
    await db.batch([
      db.update(fixedDeposits).set({ ...patch, updatedAt: Date.now() }).where(eq(fixedDeposits.id, row.id)),
      ...removed.map((id) => db.update(attachments).set({ entity: "removed" }).where(eq(attachments.id, id))),
      ...linkFiles(db, auth, row.id, added),
      audit(c, { action: "update", entity: "deposit", entityId: row.id, ...(diff ?? { after: {} }) }),
    ]);
    return c.json({ ok: true });
  })

  // The FD matured or was broken, and this much came back. When the bank renewed it,
  // the new FD is added in the same step, starting the day the old one closed.
  .post("/finance/deposits/:id/close", requirePermission("finance.manage"), body(depositCloseSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(fixedDeposits).where(eq(fixedDeposits.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "closed") throw new ApiError(400, "already_closed");
    const { renew, ...input } = c.req.valid("json");
    if (input.closedOn > todayIST()) throw new ApiError(400, "date_in_future");
    if (input.closedOn < row.startDate) throw new ApiError(400, "bad_dates");
    if (renew && renew.maturityDate <= input.closedOn) throw new ApiError(400, "bad_dates");
    // Renewed with more than came back would mean money was added; that is a new FD, not a renewal.
    if (renew && renew.principalPaise > input.closedPaise) throw new ApiError(400, "renew_more_than_back");
    const now = Date.now();
    const newId = renew ? crypto.randomUUID() : null;
    const next = renew
      ? { bankName: row.bankName, ...renew, startDate: input.closedOn, note: null, renewedFrom: row.id }
      : null;
    await db.batch([
      db
        .update(fixedDeposits)
        .set({ status: "closed", ...input, updatedAt: now })
        .where(and(eq(fixedDeposits.id, row.id), eq(fixedDeposits.status, "active"))),
      audit(c, {
        action: "archive",
        entity: "deposit",
        entityId: row.id,
        before: { status: "active" },
        after: { status: "closed", ...input, ...(newId ? { renewedInto: newId } : {}) },
      }),
      ...(next && newId
        ? [
            db.insert(fixedDeposits).values({ id: newId, ...next, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
            audit(c, { action: "create", entity: "deposit", entityId: newId, after: next }),
          ]
        : []),
    ]);
    return c.json({ ok: true, renewedInto: newId });
  })

  // ---- Bank statement lines

  // One month's lines a page at a time, newest first, with the month's totals. When something is searched
  // (words of the description or reference, or an amount), matching lines of every month come instead.
  .get("/finance/accounts/:id/txns", seesMoney, async (c) => {
    const db = c.get("db");
    const accountId = c.req.param("id");
    const month = c.req.query("month") ?? "";
    if (!/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, "invalid_date");
    const { from, to } = monthRange(month);
    const words = searchWords(c.req.query("q"));
    const limit = pageLimit(c.req.query("limit"));
    const order = sortOf(TXN_SORTS, "date", { sort: c.req.query("sort"), dir: c.req.query("dir") });
    const inMonth = and(eq(bankTxns.accountId, accountId), gte(bankTxns.date, from), lte(bankTxns.date, to));
    const [rows, imports, [span], [sums]] = await Promise.all([
      db
        .select()
        .from(bankTxns)
        .where(
          and(
            words.length ? eq(bankTxns.accountId, accountId) : inMonth,
            searchWhere(words, [bankTxns.description, bankTxns.refNo], (w) => {
              const paise = rupeesWord(w);
              return paise === null ? [] : [eq(bankTxns.debitPaise, paise), eq(bankTxns.creditPaise, paise)];
            }),
            order.after(c.req.query("cursor")),
          ),
        )
        .orderBy(...order.orderBy)
        .limit(limit + 1),
      db.select().from(bankImports).where(eq(bankImports.accountId, accountId)).orderBy(desc(bankImports.createdAt)).limit(5),
      db
        .select({ first: sql<string | null>`min(${bankTxns.date})`, last: sql<string | null>`max(${bankTxns.date})`, count: sql<number>`count(*)` })
        .from(bankTxns)
        .where(eq(bankTxns.accountId, accountId)),
      db
        .select({
          monthCount: sql<number>`count(*)`,
          inPaise: sql<number>`coalesce(sum(${bankTxns.creditPaise}), 0)`,
          outPaise: sql<number>`coalesce(sum(${bankTxns.debitPaise}), 0)`,
        })
        .from(bankTxns)
        .where(inMonth),
    ]);
    const page = order.page(rows, limit);
    const txns: BankTxn[] = page.items.map((r) => ({
      id: r.id,
      date: r.date,
      description: r.description,
      refNo: r.refNo,
      debitPaise: r.debitPaise,
      creditPaise: r.creditPaise,
      balancePaise: r.balancePaise,
    }));
    const uploads: BankImport[] = imports.map((i) => ({
      id: i.id,
      fileName: i.fileName,
      fromDate: i.fromDate,
      toDate: i.toDate,
      rowCount: i.rowCount,
      addedCount: i.addedCount,
      at: i.createdAt,
    }));
    return c.json({
      txns,
      next: page.next,
      uploads,
      first: span?.first ?? null,
      last: span?.last ?? null,
      count: span?.count ?? 0,
      monthCount: sums?.monthCount ?? 0,
      inPaise: sums?.inPaise ?? 0,
      outPaise: sums?.outPaise ?? 0,
    });
  })

  // Takes the rows the phone read from a statement file. Rows already stored
  // for this account are skipped, so uploading the same or an overlapping
  // statement again adds nothing twice.
  .post("/finance/accounts/:id/import", requirePermission("finance.manage"), body(statementImportSchema), async (c) => {
    const db = c.get("db");
    const [account] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, c.req.param("id")));
    if (!account) throw notFound();
    if (!account.isActive) throw new ApiError(400, "account_closed");
    const input = c.req.valid("json");
    const today = todayIST();
    const rows = input.rows.filter((r) => (r.debitPaise === 0) !== (r.creditPaise === 0));
    if (rows.length !== input.rows.length || rows.some((r) => r.date > today)) throw new ApiError(400, "invalid_input");
    const last = rows[rows.length - 1];
    if (!last) throw new ApiError(400, "invalid_input");
    const from = rows.reduce((d, r) => (r.date < d ? r.date : d), last.date);
    const to = rows.reduce((d, r) => (r.date > d ? r.date : d), last.date);

    const known = new Set(
      (
        await db
          .select({ fingerprint: bankTxns.fingerprint })
          .from(bankTxns)
          .where(and(eq(bankTxns.accountId, account.id), gte(bankTxns.date, from), lte(bankTxns.date, to)))
      ).map((r) => r.fingerprint),
    );
    const marked = rows.map((r, i) => ({ ...r, lineNo: i, fingerprint: `${rowKey(r)}#${r.twin}` }));
    // A row repeated inside one request would break the unique index; keep the first.
    const fresh = marked.filter((r, i) => !known.has(r.fingerprint) && marked.findIndex((x) => x.fingerprint === r.fingerprint) === i);
    const result: ImportResult = { importId: input.importId, added: fresh.length, duplicates: rows.length - fresh.length };
    if (input.dryRun) return c.json(result);

    const now = Date.now();
    let importId = input.importId;
    let earlier: typeof bankImports.$inferSelect | undefined;
    if (importId) {
      [earlier] = await db.select().from(bankImports).where(and(eq(bankImports.id, importId), eq(bankImports.accountId, account.id)));
      if (!earlier) throw notFound();
    } else importId = crypto.randomUUID();
    // Lines keep coming after every line already stored, so a day shared by two uploads stays in order.
    const [{ top } = { top: null }] = await db
      .select({ top: sql<number | null>`max(${bankTxns.lineNo})` })
      .from(bankTxns)
      .where(eq(bankTxns.accountId, account.id));
    const lineBase = (top ?? -1) + 1;
    const txnRows = fresh.map(({ twin: _twin, ...r }) => ({
      id: crypto.randomUUID(),
      accountId: account.id,
      importId: importId!,
      ...r,
      lineNo: lineBase + r.lineNo,
    }));
    // The statement's own closing balance is newer than a typed one from an earlier day.
    const newBalance =
      last.balancePaise !== null && last.date >= (account.balanceOn ?? "") ? { balancePaise: last.balancePaise, balanceOn: last.date } : null;

    await db.batch([
      earlier
        ? db
            .update(bankImports)
            .set({
              fromDate: from < earlier.fromDate ? from : earlier.fromDate,
              toDate: to > earlier.toDate ? to : earlier.toDate,
              rowCount: earlier.rowCount + rows.length,
              addedCount: earlier.addedCount + fresh.length,
              updatedAt: now,
            })
            .where(eq(bankImports.id, importId))
        : db.insert(bankImports).values({
            id: importId,
            accountId: account.id,
            fileName: input.fileName,
            fromDate: from,
            toDate: to,
            rowCount: rows.length,
            addedCount: fresh.length,
            createdAt: now,
            updatedAt: now,
            createdBy: c.get("auth").userId,
          }),
      ...chunks(txnRows, 11).map((part) => db.insert(bankTxns).values(part)),
      ...(newBalance ? [db.update(bankAccounts).set({ ...newBalance, updatedAt: now }).where(eq(bankAccounts.id, account.id))] : []),
      audit(c, {
        action: "import",
        entity: "bank_account",
        entityId: account.id,
        before: newBalance ? { balancePaise: account.balancePaise, balanceOn: account.balanceOn } : null,
        after: { fileName: input.fileName, rows: rows.length, added: fresh.length, ...newBalance },
      }),
    ]);
    return c.json({ ...result, importId }, 201);
  })

  // ---- Things owned. Every member can see the list.
  .get("/assets", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [rows, led] = await Promise.all([db.select().from(assets).orderBy(asc(assets.createdAt)), ledTeams(db, auth)]);
    const out: Asset[] = rows.map((a) => ({
      id: a.id,
      name: a.name,
      kindId: a.kindId,
      placeId: a.placeId,
      teamId: a.teamId,
      withPersonId: a.withPersonId,
      quantity: a.quantity,
      boughtOn: a.boughtOn,
      costPaise: a.costPaise,
      condition: a.condition,
      note: a.note,
      isActive: a.isActive,
      canManage: canManageAsset(auth, led, a),
    }));
    return c.json(out);
  })

  .post("/assets", body(assetSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const input = c.req.valid("json");
    // A thing belongs to one place, one mandal, or the trust as a whole; never two at once.
    if (input.placeId && input.teamId) throw new ApiError(400, "invalid_input");
    if (!canManageAsset(auth, await ledTeams(db, auth), input)) throw forbidden();
    await assertAssetRefs(db, input);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(assets).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: auth.userId }),
      audit(c, { action: "create", entity: "asset", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/assets/:id", body(assetPatchSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [row] = await db.select().from(assets).where(eq(assets.id, c.req.param("id")));
    if (!row) throw notFound();
    const patch = c.req.valid("json");
    const after = { placeId: patch.placeId === undefined ? row.placeId : patch.placeId, teamId: patch.teamId === undefined ? row.teamId : patch.teamId };
    if (after.placeId && after.teamId) throw new ApiError(400, "invalid_input");
    // A mandal lead may change their mandal's things, and may not move them out of the mandal.
    const led = await ledTeams(db, auth);
    if (!canManageAsset(auth, led, row) || !canManageAsset(auth, led, after)) throw forbidden();
    await assertAssetRefs(db, patch, row.withPersonId);
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(assets).set({ ...patch, updatedAt: Date.now() }).where(eq(assets.id, row.id)),
        audit(c, { action: "update", entity: "asset", entityId: row.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  });
