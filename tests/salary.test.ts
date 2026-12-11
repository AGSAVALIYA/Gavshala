import { describe, expect, it } from "vitest";
import { monthPay } from "../src/shared/salary";
import { salaryPaymentSchema, staffPaySchema } from "../src/shared/schemas";
import type { SalaryPayment, StaffPay } from "../src/shared/types";

const pay: StaffPay = { personId: "raju", monthlyPaise: 11000_00, startDate: "2026-04-01", note: null, isActive: true };
const given = (over: Partial<SalaryPayment>): SalaryPayment => ({
  id: crypto.randomUUID(),
  personId: "raju",
  month: "2026-12",
  kind: "salary",
  amountPaise: 0,
  paidOn: "2026-12-05",
  mode: "cash",
  note: null,
  status: "ok",
  cancelReason: null,
  ...over,
});

describe("a month's pay", () => {
  it("is all still to give when nothing was given", () => {
    expect(monthPay(pay, [], "2026-12")).toEqual({ duePaise: 11000_00, paidPaise: 0, bonusPaise: 0, leftPaise: 11000_00 });
  });
  it("counts an advance toward the month and a bonus apart", () => {
    const list = [
      given({ kind: "advance", amountPaise: 3000_00 }),
      given({ amountPaise: 5000_00 }),
      given({ kind: "bonus", amountPaise: 2100_00 }),
    ];
    expect(monthPay(pay, list, "2026-12")).toEqual({ duePaise: 11000_00, paidPaise: 8000_00, bonusPaise: 2100_00, leftPaise: 3000_00 });
  });
  it("ignores cancelled payments, other months and other people", () => {
    const list = [
      given({ amountPaise: 600_00, status: "cancelled" }),
      given({ amountPaise: 11000_00, month: "2026-11" }),
      given({ amountPaise: 9000_00, personId: "lalji" }),
    ];
    expect(monthPay(pay, list, "2026-12").paidPaise).toBe(0);
  });
  it("never shows a negative amount left when more was given", () => {
    expect(monthPay(pay, [given({ amountPaise: 12000_00 })], "2026-12").leftPaise).toBe(0);
  });
  it("owes nothing before the pay started or after it was stopped", () => {
    expect(monthPay(pay, [], "2026-03").duePaise).toBe(0);
    expect(monthPay(pay, [], "2026-04").duePaise).toBe(11000_00);
    expect(monthPay({ ...pay, isActive: false }, [], "2026-12").duePaise).toBe(0);
  });
});

describe("salary input", () => {
  it("needs an amount, a real month and how it was given", () => {
    const ok = { personId: "raju", month: "2026-12", amountPaise: 100, paidOn: "2026-12-05", mode: "cash" };
    expect(salaryPaymentSchema.parse(ok)).toMatchObject({ kind: "salary", note: null });
    expect(salaryPaymentSchema.safeParse({ ...ok, month: "2026-13" }).success).toBe(false);
    expect(salaryPaymentSchema.safeParse({ ...ok, amountPaise: 0 }).success).toBe(false);
    expect(salaryPaymentSchema.safeParse({ ...ok, mode: "cheque" }).success).toBe(false);
  });
  it("monthly pay must be above zero", () => {
    expect(staffPaySchema.safeParse({ monthlyPaise: 0, startDate: "2026-04-01" }).success).toBe(false);
    expect(staffPaySchema.parse({ monthlyPaise: 1100000, startDate: "2026-04-01" })).toMatchObject({ isActive: true, note: null });
  });
});
