import { describe, expect, it } from "vitest";
import { checkRightFor, csvCell, expenseRights, oldestExpenseDay, plainAmount } from "../src/shared/expenses";
import { rupeesToPaise } from "../src/shared/money";
import { DEFAULT_ROLES } from "../src/shared/permissions";
import { expensePatchSchema, expenseSchema } from "../src/shared/schemas";

const held = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!.permissions;
const LIMIT = 10_000_00;
const open = { status: "open" as const, amountPaise: 500_00, reimbursementId: null };
const someone = (role: string, more: { own?: boolean; edited?: boolean } = {}) => ({
  permissions: held(role),
  own: more.own ?? false,
  edited: more.edited ?? false,
});

describe("who may tick an expense as checked", () => {
  it("anyone with the right, but never the one who spent, entered or changed it", () => {
    expect(expenseRights(open, someone("manager"), LIMIT).canCheck).toBe(true);
    expect(expenseRights(open, someone("manager", { own: true }), LIMIT).canCheck).toBe(false);
    expect(expenseRights(open, someone("manager", { edited: true }), LIMIT).canCheck).toBe(false);
    expect(expenseRights(open, someone("volunteer"), LIMIT).canCheck).toBe(false);
    expect(expenseRights(open, someone("doctor"), LIMIT).canCheck).toBe(false);
  });
  it("above the limit only a trustee; exactly at the limit is still a normal check", () => {
    expect(checkRightFor(LIMIT, LIMIT)).toBe("expenses.check");
    expect(checkRightFor(LIMIT + 1, LIMIT)).toBe("expenses.check_large");
    const atLimit = { ...open, amountPaise: LIMIT };
    const above = { ...open, amountPaise: LIMIT + 1 };
    expect(expenseRights(atLimit, someone("manager"), LIMIT).canCheck).toBe(true);
    expect(expenseRights(above, someone("manager"), LIMIT).canCheck).toBe(false);
    expect(expenseRights(above, someone("treasurer"), LIMIT).canCheck).toBe(false);
    expect(expenseRights(above, someone("trustee"), LIMIT).canCheck).toBe(true);
    expect(expenseRights(above, someone("admin"), LIMIT).canCheck).toBe(true);
    // The limit is read when asked, so lowering it moves an open expense to the trustees.
    expect(expenseRights(atLimit, someone("manager"), LIMIT - 1).canCheck).toBe(false);
  });
  it("only an open expense can be ticked", () => {
    expect(expenseRights({ ...open, status: "checked" }, someone("trustee"), LIMIT).canCheck).toBe(false);
    expect(expenseRights({ ...open, status: "rejected" }, someone("trustee"), LIMIT).canCheck).toBe(false);
  });
});

describe("changing and rejecting an expense", () => {
  it("the spender or a checker can correct it until it is rejected or paid back", () => {
    expect(expenseRights(open, someone("volunteer", { own: true }), LIMIT).canEdit).toBe(true);
    expect(expenseRights(open, someone("volunteer"), LIMIT).canEdit).toBe(false);
    expect(expenseRights(open, someone("manager"), LIMIT).canEdit).toBe(true);
    // A checked one can still be corrected; saving sends it back to be checked.
    expect(expenseRights({ ...open, status: "checked" }, someone("volunteer", { own: true }), LIMIT).canEdit).toBe(true);
    expect(expenseRights({ ...open, status: "rejected" }, someone("volunteer", { own: true }), LIMIT).canEdit).toBe(false);
    const paid = { ...open, status: "checked" as const, reimbursementId: "r1" };
    expect(expenseRights(paid, someone("admin"), LIMIT).canEdit).toBe(false);
  });
  it("the spender can take back their own unchecked entry; otherwise rejecting needs the checking right", () => {
    expect(expenseRights(open, someone("volunteer", { own: true }), LIMIT).canReject).toBe(true);
    expect(expenseRights({ ...open, status: "checked" }, someone("volunteer", { own: true }), LIMIT).canReject).toBe(false);
    expect(expenseRights(open, someone("volunteer"), LIMIT).canReject).toBe(false);
    expect(expenseRights({ ...open, status: "checked" }, someone("manager"), LIMIT).canReject).toBe(true);
    expect(expenseRights({ ...open, amountPaise: LIMIT + 1 }, someone("manager"), LIMIT).canReject).toBe(false);
    expect(expenseRights({ ...open, amountPaise: LIMIT + 1 }, someone("trustee"), LIMIT).canReject).toBe(true);
  });
  it("money already given back cannot be rejected, nor a rejected one rejected again", () => {
    const paid = { ...open, status: "checked" as const, reimbursementId: "r1" };
    expect(expenseRights(paid, someone("admin"), LIMIT).canReject).toBe(false);
    expect(expenseRights({ ...open, status: "rejected" }, someone("admin"), LIMIT).canReject).toBe(false);
  });
});

describe("expense dates", () => {
  it("go back to the start of last book year", () => {
    expect(oldestExpenseDay("2026-12-17")).toBe("2025-04-01");
    expect(oldestExpenseDay("2026-04-01")).toBe("2025-04-01");
    expect(oldestExpenseDay("2026-03-31")).toBe("2024-04-01");
  });
});

describe("typing an amount", () => {
  const paise = (typed: string) => rupeesToPaise(plainAmount(typed));
  it("takes rupee signs, commas, spaces and paise", () => {
    expect(paise("₹1,250.50")).toBe(125050);
    expect(paise("1 25 000")).toBe(12500000);
    expect(paise("99.9")).toBe(9990);
  });
  it("takes Gujarati and Hindi digits", () => {
    expect(plainAmount("૧,૨૩૪.૫૦")).toBe("1234.50");
    expect(paise("૫૦૦")).toBe(50000);
    expect(paise("१२३")).toBe(12300);
  });
  it("refuses what is not an amount", () => {
    expect(paise("")).toBeNull();
    expect(paise("abc")).toBeNull();
    expect(paise("1.2.3")).toBeNull();
    expect(paise("10.555")).toBeNull();
  });
  it("zero and more than a crore are not saved", () => {
    expect(expenseSchema.shape.amountPaise.safeParse(paise("0")).success).toBe(false);
    expect(expenseSchema.shape.amountPaise.safeParse(paise("1,00,00,000")).success).toBe(true);
    expect(expenseSchema.shape.amountPaise.safeParse(paise("1,00,00,001")).success).toBe(false);
    expect(expenseSchema.shape.amountPaise.safeParse(12.5).success).toBe(false);
  });
  it("a correction may leave the amount alone", () => {
    expect(expensePatchSchema.parse({ note: "x" }).amountPaise).toBeUndefined();
  });
});

describe("the Excel file", () => {
  it("quotes cells and keeps Gujarati as it is", () => {
    expect(csvCell("ઘાસ \"સારું\"")).toBe('"ઘાસ ""સારું"""');
    expect(csvCell(1250.5)).toBe('"1250.5"');
  });
  it("never lets a typed note run as a formula", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+91 98")).toBe('"\'+91 98"');
    expect(csvCell("-5")).toBe('"\'-5"');
    expect(csvCell("@sum")).toBe('"\'@sum"');
    expect(csvCell(-5)).toBe('"-5"');
  });
});
