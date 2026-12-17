import { and, asc, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { todayIST } from "../../shared/dates";
import { can } from "../../shared/permissions";
import { cancelSchema, salaryPaymentSchema, staffPaySchema } from "../../shared/schemas";
import type { SalaryPayment, StaffPay } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { people, salaryPayments, staffPay } from "../db/schema";
import type { AppEnv } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";

export const salaryRoutes = new Hono<AppEnv>()
  // Those who may see salaries get everyone's; anyone else gets only their own.
  .get("/salary", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const all = can(auth.permissions, "salary.view") || can(auth.permissions, "salary.manage");
    const [payRows, paymentRows] = await Promise.all([
      db.select().from(staffPay).where(all ? undefined : eq(staffPay.personId, auth.personId)).orderBy(asc(staffPay.createdAt)),
      db
        .select()
        .from(salaryPayments)
        .where(all ? undefined : eq(salaryPayments.personId, auth.personId))
        .orderBy(desc(salaryPayments.paidOn), desc(salaryPayments.createdAt)),
    ]);
    const today = todayIST();
    const staff: StaffPay[] = payRows.map((p) => ({
      personId: p.personId,
      monthlyPaise: p.monthlyPaise,
      startDate: p.startDate,
      rates: p.rates.length ? p.rates : [{ from: p.startDate.slice(0, 7), monthlyPaise: p.monthlyPaise }],
      leftOn: p.leftOn,
      note: p.note,
      // Someone whose last day is still ahead is still working.
      isActive: !p.leftOn || p.leftOn >= today,
    }));
    const payments: SalaryPayment[] = paymentRows.map((p) => ({
      id: p.id,
      personId: p.personId,
      month: p.month,
      kind: p.kind,
      amountPaise: p.amountPaise,
      paidOn: p.paidOn,
      mode: p.mode,
      note: p.note,
      status: p.status,
      cancelReason: p.cancelReason,
    }));
    return c.json({ staff, payments });
  })

  // Sets or changes what one person is paid each month. A new amount counts
  // from the month given (this month when none is given); months before it keep the old pay.
  .put("/salary/staff/:personId", requirePermission("salary.manage"), body(staffPaySchema), async (c) => {
    const db = c.get("db");
    const personId = c.req.param("personId");
    const { fromMonth, ...input } = c.req.valid("json");
    const [person] = await db.select({ id: people.id, isActive: people.isActive }).from(people).where(eq(people.id, personId));
    if (!person) throw notFound();
    const [row] = await db.select().from(staffPay).where(eq(staffPay.personId, personId));
    const now = Date.now();
    const startMonth = input.startDate.slice(0, 7);
    if (!row) {
      // Pay is set for someone who works here now.
      if (!person.isActive) throw new ApiError(400, "person_inactive");
      const rates = [{ from: startMonth, monthlyPaise: input.monthlyPaise }];
      const values = { ...input, rates, isActive: !input.leftOn };
      await db.batch([
        db.insert(staffPay).values({ personId, ...values, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
        audit(c, { action: "create", entity: "staff_pay", entityId: personId, after: input }),
      ]);
      return c.json({ ok: true }, 201);
    }
    const old = row.rates.length ? row.rates : [{ from: row.startDate.slice(0, 7), monthlyPaise: row.monthlyPaise }];
    let rates = old;
    if (input.monthlyPaise !== row.monthlyPaise) {
      const from = fromMonth ?? todayIST().slice(0, 7);
      if (from < startMonth) throw new ApiError(400, "pay_from_before_start");
      rates = [...old.filter((r) => r.from < from), { from, monthlyPaise: input.monthlyPaise }];
    }
    const values = { ...input, rates, isActive: !input.leftOn };
    // The history says plainly from which month a new pay counts, rather than listing every rate.
    const diff = changed(row, { ...input, isActive: values.isActive });
    if (diff && rates !== old) diff.after.fromMonth = rates[rates.length - 1]?.from;
    if (diff) {
      await db.batch([
        db.update(staffPay).set({ ...values, updatedAt: now }).where(eq(staffPay.personId, personId)),
        audit(c, { action: "update", entity: "staff_pay", entityId: personId, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  .post("/salary/payments", requirePermission("salary.manage"), body(salaryPaymentSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    const today = todayIST();
    if (input.paidOn > today) throw new ApiError(400, "date_in_future");
    const [pay] = await db.select().from(staffPay).where(eq(staffPay.personId, input.personId));
    if (!pay) throw new ApiError(400, "pay_not_set");
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(salaryPayments).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "salary_payment", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .post("/salary/payments/:id/cancel", requirePermission("salary.manage"), body(cancelSchema), async (c) => {
    const db = c.get("db");
    const [row] = await db.select().from(salaryPayments).where(eq(salaryPayments.id, c.req.param("id")));
    if (!row) throw notFound();
    if (row.status === "cancelled") throw new ApiError(400, "already_cancelled");
    const { reason } = c.req.valid("json");
    await db.batch([
      db
        .update(salaryPayments)
        .set({ status: "cancelled", cancelReason: reason, updatedAt: Date.now() })
        .where(and(eq(salaryPayments.id, row.id), eq(salaryPayments.status, "ok"))),
      audit(c, {
        action: "cancel",
        entity: "salary_payment",
        entityId: row.id,
        before: { status: "ok", personId: row.personId, amountPaise: row.amountPaise },
        after: { status: "cancelled", cancelReason: reason },
      }),
    ]);
    return c.json({ ok: true });
  });
