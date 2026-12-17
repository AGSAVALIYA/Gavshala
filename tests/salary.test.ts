import { describe, expect, it } from "vitest";
import { carriedInto, dueFor, monthPay, rateFor } from "../src/shared/salary";
import { salaryPaymentSchema, staffPaySchema } from "../src/shared/schemas";
import type { SalaryPayment, StaffPay } from "../src/shared/types";

const pay: StaffPay = {
  personId: "raju",
  monthlyPaise: 11000_00,
  startDate: "2026-04-01",
  rates: [{ from: "2026-04", monthlyPaise: 11000_00 }],
  leftOn: null,
  note: null,
  isActive: true,
};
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
  // Every month from April to November paid in full, so December starts clean.
  const earlier = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map((month) =>
    given({ month, amountPaise: 11000_00 }),
  );
  it("is all still to give when nothing was given", () => {
    expect(monthPay(pay, earlier, "2026-12")).toEqual({
      duePaise: 11000_00,
      paidPaise: 0,
      bonusPaise: 0,
      carriedPaise: 0,
      leftPaise: 11000_00,
      aheadPaise: 0,
    });
  });
  it("counts an advance toward the month and a bonus apart", () => {
    const list = [
      ...earlier,
      given({ kind: "advance", amountPaise: 3000_00 }),
      given({ amountPaise: 5000_00 }),
      given({ kind: "bonus", amountPaise: 2100_00 }),
    ];
    expect(monthPay(pay, list, "2026-12")).toMatchObject({ duePaise: 11000_00, paidPaise: 8000_00, bonusPaise: 2100_00, leftPaise: 3000_00 });
  });
  it("ignores cancelled payments, other months and other people", () => {
    const list = [
      ...earlier,
      given({ amountPaise: 600_00, status: "cancelled" }),
      given({ amountPaise: 11000_00, month: "2027-01" }),
      given({ amountPaise: 9000_00, personId: "lalji" }),
    ];
    expect(monthPay(pay, list, "2026-12")).toMatchObject({ paidPaise: 0, leftPaise: 11000_00 });
  });
  it("carries what was given ahead into the next month instead of losing it", () => {
    const dec = monthPay(pay, [...earlier, given({ amountPaise: 14000_00 })], "2026-12");
    expect(dec).toMatchObject({ leftPaise: 0, aheadPaise: 3000_00 });
    const jan = monthPay(pay, [...earlier, given({ amountPaise: 14000_00 }), given({ month: "2027-01", amountPaise: 8000_00 })], "2027-01");
    expect(jan).toMatchObject({ carriedPaise: -3000_00, paidPaise: 8000_00, leftPaise: 0, aheadPaise: 0 });
  });
  it("carries salary left unpaid into the next month", () => {
    const list = [...earlier.slice(0, -1), given({ month: "2026-11", amountPaise: 7000_00 })];
    expect(monthPay(pay, list, "2026-12")).toMatchObject({ carriedPaise: 4000_00, leftPaise: 15000_00 });
  });
  it("owes nothing before the pay started", () => {
    expect(monthPay(pay, [], "2026-03")).toMatchObject({ duePaise: 0, leftPaise: 0 });
    expect(dueFor(pay, "2026-04")).toBe(11000_00);
  });
});

describe("pay changes and leaving", () => {
  const earlier = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map((month) =>
    given({ month, amountPaise: 11000_00 }),
  );
  const raised: StaffPay = {
    ...pay,
    monthlyPaise: 12000_00,
    rates: [
      { from: "2026-04", monthlyPaise: 11000_00 },
      { from: "2026-10", monthlyPaise: 12000_00 },
    ],
  };
  it("a raise counts from its month and never changes what was owed before", () => {
    expect(rateFor(raised, "2026-09")).toBe(11000_00);
    expect(rateFor(raised, "2026-10")).toBe(12000_00);
    expect(rateFor(raised, "2027-03")).toBe(12000_00);
    // A month before the first change still gets the first pay (the start was moved earlier).
    expect(rateFor(raised, "2026-01")).toBe(11000_00);
  });
  it("uses the one amount when no changes were kept", () => {
    expect(rateFor({ ...pay, rates: [], monthlyPaise: 9000_00 }, "2026-12")).toBe(9000_00);
  });
  it("counts a month joined part way by the days worked, in whole rupees", () => {
    // 16 of 30 days in April: 11000 × 16 / 30 = 5866.67, so 5867.
    expect(dueFor({ ...pay, startDate: "2026-04-15" }, "2026-04")).toBe(5867_00);
    expect(dueFor({ ...pay, startDate: "2026-04-15" }, "2026-05")).toBe(11000_00);
  });
  it("owes up to the last day worked, and nothing after", () => {
    const gone = { ...pay, leftOn: "2026-12-10", isActive: false };
    // 10 of 31 days: 11000 × 10 / 31 = 3548.39, so 3548.
    expect(dueFor(gone, "2026-12")).toBe(3548_00);
    expect(dueFor(gone, "2027-01")).toBe(0);
    expect(dueFor({ ...pay, leftOn: "2026-11-30" }, "2026-11")).toBe(11000_00);
  });
  it("still shows a final settlement owed after the person left", () => {
    const gone = { ...pay, leftOn: "2026-12-10", isActive: false };
    const settled = earlier.slice(0, 7);
    // November was never paid; December is a part month.
    expect(carriedInto(gone, settled, "2027-01")).toBe(11000_00 + 3548_00);
    expect(monthPay(gone, settled, "2027-01")).toMatchObject({ duePaise: 0, leftPaise: 14548_00 });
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
    expect(staffPaySchema.parse({ monthlyPaise: 1100000, startDate: "2026-04-01" })).toMatchObject({ leftOn: null, fromMonth: null, note: null });
  });
  it("the last day cannot be before the first, and a change needs a real month", () => {
    expect(staffPaySchema.safeParse({ monthlyPaise: 100, startDate: "2026-04-01", leftOn: "2026-03-31" }).success).toBe(false);
    expect(staffPaySchema.safeParse({ monthlyPaise: 100, startDate: "2026-04-01", leftOn: "2026-04-01" }).success).toBe(true);
    expect(staffPaySchema.safeParse({ monthlyPaise: 100, startDate: "2026-04-01", fromMonth: "2026-13" }).success).toBe(false);
  });
});
