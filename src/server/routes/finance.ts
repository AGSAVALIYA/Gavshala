import { and, asc, eq, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { todayIST } from "../../shared/dates";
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
} from "../../shared/schemas";
import type { Asset, BankAccount, FixedDeposit } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { assets, attachments, bankAccounts, fixedDeposits, masterItems, people, places, teams } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, forbidden, notFound } from "../errors";
import { body } from "../validate";

/** Photos of FD receipts are for those who may see the trust's money. */
export function assertSeesDeposits(auth: Auth) {
  if (!can(auth.permissions, "finance.view") && !can(auth.permissions, "finance.manage")) throw forbidden();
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
) {
  const found = await Promise.all([
    input.kindId
      ? db.select({ id: masterItems.id }).from(masterItems).where(and(eq(masterItems.id, input.kindId), eq(masterItems.list, "asset_kind")))
      : [true],
    input.placeId ? db.select({ id: places.id }).from(places).where(eq(places.id, input.placeId)) : [true],
    input.teamId ? db.select({ id: teams.id }).from(teams).where(eq(teams.id, input.teamId)) : [true],
    input.withPersonId ? db.select({ id: people.id }).from(people).where(eq(people.id, input.withPersonId)) : [true],
  ]);
  if (found.some((rows) => rows.length === 0)) throw new ApiError(400, "invalid_input");
}

export const financeRoutes = new Hono<AppEnv>()
  // ---- Bank accounts and fixed deposits
  .get("/finance", requirePermission("finance.view"), async (c) => {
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
    const input = c.req.valid("json");
    if (input.balanceOn > todayIST()) throw new ApiError(400, "date_in_future");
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

  // The FD matured or was broken, and this much came back to the bank account.
  .post("/finance/deposits/:id/close", requirePermission("finance.manage"), body(depositCloseSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(fixedDeposits).where(eq(fixedDeposits.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "closed") throw new ApiError(400, "already_closed");
    const input = c.req.valid("json");
    if (input.closedOn > todayIST()) throw new ApiError(400, "date_in_future");
    await db.batch([
      db.update(fixedDeposits).set({ status: "closed", ...input, updatedAt: Date.now() }).where(eq(fixedDeposits.id, row.id)),
      audit(c, { action: "archive", entity: "deposit", entityId: row.id, before: { status: "active" }, after: { status: "closed", ...input } }),
    ]);
    return c.json({ ok: true });
  })

  // ---- Things owned. Every member can see the list.
  .get("/assets", async (c) => {
    const rows = await c.get("db").select().from(assets).orderBy(asc(assets.createdAt));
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
    }));
    return c.json(out);
  })

  .post("/assets", requirePermission("assets.manage"), body(assetSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    await assertAssetRefs(db, input);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(assets).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "asset", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/assets/:id", requirePermission("assets.manage"), body(assetPatchSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(assets).where(eq(assets.id, c.req.param("id")));
    if (!row) throw notFound();
    const patch = c.req.valid("json");
    await assertAssetRefs(db, patch);
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(assets).set({ ...patch, updatedAt: Date.now() }).where(eq(assets.id, row.id)),
        audit(c, { action: "update", entity: "asset", entityId: row.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  });
