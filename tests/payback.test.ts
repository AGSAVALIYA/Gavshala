import { describe, expect, it } from "vitest";
import { can, DEFAULT_ROLES } from "../src/shared/permissions";
import { donationPatchSchema, donationSchema, expensePatchSchema, expenseSchema, reimbursementSchema } from "../src/shared/schemas";

const expense = { date: "2026-12-01", amountPaise: 50000, categoryId: "expense_category:medical", paidFrom: "own" };
const donation = { date: "2026-12-01", amountPaise: 50100, mode: "upi" };
const payback = { personId: "p1", expenseIds: ["e1"], date: "2026-12-05", mode: "upi" };

describe("payment photos", () => {
  it("an expense has none unless they are added, and takes at most four", () => {
    expect(expenseSchema.parse(expense).payPhotoIds).toEqual([]);
    expect(expenseSchema.parse({ ...expense, payPhotoIds: ["a", "b"] }).payPhotoIds).toEqual(["a", "b"]);
    expect(expenseSchema.safeParse({ ...expense, payPhotoIds: ["a", "b", "c", "d", "e"] }).success).toBe(false);
  });
  it("a slip has none unless they are added", () => {
    expect(donationSchema.parse(donation).payPhotoIds).toEqual([]);
    expect(donationSchema.parse({ ...donation, payPhotoIds: ["a"] }).payPhotoIds).toEqual(["a"]);
  });
  it("a correction that does not mention the photos leaves them alone", () => {
    expect(expensePatchSchema.parse({ note: "x" }).payPhotoIds).toBeUndefined();
    expect(donationPatchSchema.parse({ note: "x" }).payPhotoIds).toBeUndefined();
  });
});

describe("giving own-pocket money back", () => {
  it("fills what was left out", () => {
    expect(reimbursementSchema.parse(payback)).toEqual({ ...payback, note: null, attachmentIds: [] });
  });
  it("needs at least one expense and a way of paying", () => {
    expect(reimbursementSchema.safeParse({ ...payback, expenseIds: [] }).success).toBe(false);
    expect(reimbursementSchema.safeParse({ ...payback, mode: "cheque" }).success).toBe(false);
    expect(reimbursementSchema.safeParse({ ...payback, mode: undefined }).success).toBe(false);
  });
  it("is the treasurer's job, not a volunteer's or a manager's", () => {
    const held = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!.permissions;
    expect(can(held("treasurer"), "expenses.refund")).toBe(true);
    expect(can(held("admin"), "expenses.refund")).toBe(true);
    expect(can(held("manager"), "expenses.refund")).toBe(false);
    expect(can(held("volunteer"), "expenses.refund")).toBe(false);
    expect(can(held("trustee"), "expenses.refund")).toBe(false);
  });
});
