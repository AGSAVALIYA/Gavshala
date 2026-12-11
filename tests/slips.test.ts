import { describe, expect, it } from "vitest";
import { cycleOf } from "../src/shared/dates";
import { bookSchema, donationPatchSchema, donationSchema, handoverSchema } from "../src/shared/schemas";

describe("book year", () => {
  it("runs from April to March", () => {
    expect(cycleOf("2026-12-11")).toBe("2026-27");
    expect(cycleOf("2027-03-31")).toBe("2026-27");
    expect(cycleOf("2027-04-01")).toBe("2027-28");
    expect(cycleOf("2099-04-01")).toBe("2099-00");
  });
});

describe("receipt book", () => {
  const book = { bookNo: "7", fromNo: 601, toNo: 700, cycle: "2026-27" };
  it("accepts a normal book", () => {
    expect(bookSchema.parse(book)).toMatchObject({ ...book, note: null });
  });
  it("refuses a last slip before the first, and a book that is far too big", () => {
    expect(bookSchema.safeParse({ ...book, toNo: 600 }).success).toBe(false);
    expect(bookSchema.safeParse({ ...book, toNo: 5000 }).success).toBe(false);
  });
});

describe("donation", () => {
  const slip = { date: "2026-12-11", amountPaise: 501_00, mode: "cash" as const };
  it("fills in the optional parts as empty", () => {
    expect(donationSchema.parse(slip)).toMatchObject({ bookId: null, slipNo: null, pan: null, phone: null, attachmentIds: [] });
  });
  it("tidies the PAN and the phone, and refuses a wrong PAN", () => {
    const d = donationSchema.parse({ ...slip, pan: " abcde1234f ", phone: "+91 90000 00021" });
    expect(d.pan).toBe("ABCDE1234F");
    expect(d.phone).toBe("9000000021");
    expect(donationSchema.safeParse({ ...slip, pan: "ABC" }).success).toBe(false);
  });
  it("needs an amount", () => {
    expect(donationSchema.safeParse({ ...slip, amountPaise: 0 }).success).toBe(false);
  });
  it("a correction changes only what was sent", () => {
    expect(donationPatchSchema.parse({ village: "વીરડી" })).toEqual({ village: "વીરડી" });
  });
});

describe("cash handed over", () => {
  it("goes to the treasurer or the bank only", () => {
    const h = { date: "2026-12-11", amountPaise: 1000_00 };
    expect(handoverSchema.safeParse({ ...h, to: "bank" }).success).toBe(true);
    expect(handoverSchema.safeParse({ ...h, to: "friend" }).success).toBe(false);
  });
});
