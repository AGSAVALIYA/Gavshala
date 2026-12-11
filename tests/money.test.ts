import { describe, expect, it } from "vitest";
import { formatRupees, rupeesToPaise } from "../src/shared/money";
import { expensePatchSchema, expenseSchema } from "../src/shared/schemas";

describe("rupees and paise", () => {
  it("turns what people type into whole paise", () => {
    expect(rupeesToPaise("1250")).toBe(125000);
    expect(rupeesToPaise("1,250.50")).toBe(125050);
    expect(rupeesToPaise("₹ 99.5")).toBe(9950);
    expect(rupeesToPaise("0.07")).toBe(7);
  });

  it("does not lose a paisa to decimal rounding", () => {
    // 1.15 * 100 is 114.99999999999999 in floating point.
    expect(rupeesToPaise("1.15")).toBe(115);
    expect(rupeesToPaise("8.20")).toBe(820);
  });

  it("rejects anything that is not an amount", () => {
    for (const bad of ["", "abc", "12.345", "-5", "1.2.3", "."]) expect(rupeesToPaise(bad)).toBeNull();
  });

  it("writes amounts the Indian way", () => {
    expect(formatRupees(125000)).toBe("₹1,250");
    expect(formatRupees(125050)).toBe("₹1,250.50");
    expect(formatRupees(1850000000)).toBe("₹1,85,00,000");
    expect(formatRupees(0)).toBe("₹0");
  });
});

describe("an expense", () => {
  const good = { date: "2026-12-11", amountPaise: 125000, categoryId: "c", paidFrom: "cash" };

  it("needs an amount, a kind and where the money came from", () => {
    expect(expenseSchema.safeParse(good).success).toBe(true);
    expect(expenseSchema.safeParse({ ...good, amountPaise: 0 }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...good, amountPaise: 12.5 }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...good, categoryId: "" }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...good, paidFrom: "credit" }).success).toBe(false);
  });

  it("changes only the fields that were sent", () => {
    expect(expensePatchSchema.parse({ note: "x" })).toEqual({ note: "x" });
  });
});
