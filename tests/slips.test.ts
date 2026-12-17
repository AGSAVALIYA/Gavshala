import { describe, expect, it } from "vitest";
import { cycleOf } from "../src/shared/dates";
import { asciiDigits } from "../src/shared/digits";
import { rupeesToPaise } from "../src/shared/money";
import { normalizePhone } from "../src/shared/phone";
import {
  CASH_LIMIT_PAISE,
  cashFree,
  cashTooBigFor80G,
  cashWith,
  csvCell,
  donationProblem,
  inBookYear,
  isCycle,
  pledgeTotals,
  rangesOverlap,
} from "../src/shared/slips";
import type { Pledge } from "../src/shared/types";
import {
  bookSchema,
  donationPatchSchema,
  donationSchema,
  eventSchema,
  handoverSchema,
  pledgePatchSchema,
  pledgeSchema,
} from "../src/shared/schemas";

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

describe("programs and events", () => {
  const event = { name: "પરવડીમાં ધૂન", fromDate: "2026-12-19", toDate: "2026-12-19" };
  it("accepts a one-day program and fills in the optional parts", () => {
    expect(eventSchema.parse(event)).toMatchObject({ teamId: null, venue: null, leadPersonId: null });
  });
  it("refuses an end before the start", () => {
    expect(eventSchema.safeParse({ ...event, toDate: "2026-12-18" }).success).toBe(false);
  });
  it("a thing given needs no amount, an announcement can be partly received", () => {
    expect(pledgeSchema.parse({ kind: "item", donorName: "હંસાબેન", item: "તેલ" })).toMatchObject({ amountPaise: 0, receivedPaise: 0 });
    expect(pledgeSchema.parse({ kind: "money", donorName: "વલ્લભભાઈ", amountPaise: 51000_00, receivedPaise: 1000_00 }).receivedPaise).toBe(1000_00);
  });
  it("correcting an announcement changes only what was sent, and never its kind", () => {
    expect(pledgePatchSchema.parse({ receivedPaise: 500_00, kind: "item" })).toEqual({ receivedPaise: 500_00 });
  });
});

describe("typing on a Gujarati keyboard", () => {
  it("reads Gujarati and Hindi digits in amounts and phone numbers", () => {
    expect(asciiDigits("૧,૨૫૦.૫૦")).toBe("1,250.50");
    expect(rupeesToPaise("૧,૨૫૦.૫૦")).toBe(125050);
    expect(rupeesToPaise("₹ ५०१")).toBe(50100);
    expect(normalizePhone("૯૮૭૬૫ ૪૩૨૧૦")).toBe("9876543210");
  });
  it("still refuses what is not an amount", () => {
    expect(rupeesToPaise("12.345")).toBeNull();
    expect(rupeesToPaise("abc")).toBeNull();
  });
});

describe("book year and numbers", () => {
  it("knows a real book year", () => {
    expect(isCycle("2026-27")).toBe(true);
    expect(isCycle("2099-00")).toBe(true);
    expect(isCycle("2026-28")).toBe(false);
    expect(bookSchema.safeParse({ bookNo: "1", fromNo: 1, toNo: 100, cycle: "2026-99" }).success).toBe(false);
  });
  it("puts 31 March in the old year and 1 April in the new one", () => {
    expect(inBookYear("2026-27", "2027-03-31")).toBe(true);
    expect(inBookYear("2026-27", "2027-04-01")).toBe(false);
    expect(inBookYear("2027-28", "2027-04-01")).toBe(true);
  });
  it("finds books that share a slip number", () => {
    expect(rangesOverlap({ fromNo: 1, toNo: 100 }, { fromNo: 100, toNo: 200 })).toBe(true);
    expect(rangesOverlap({ fromNo: 1, toNo: 100 }, { fromNo: 101, toNo: 200 })).toBe(false);
    expect(rangesOverlap({ fromNo: 150, toNo: 160 }, { fromNo: 101, toNo: 200 })).toBe(true);
  });
});

describe("money rules of a donation", () => {
  const d = { mode: "cash" as const, amountPaise: 500_00, reference: null, payPhotos: 0 };
  it("cash needs nothing more, up to the legal limit", () => {
    expect(donationProblem(d)).toBeNull();
    expect(donationProblem({ ...d, amountPaise: CASH_LIMIT_PAISE - 1 })).toBeNull();
    expect(donationProblem({ ...d, amountPaise: CASH_LIMIT_PAISE })).toBe("cash_limit");
    expect(donationProblem({ ...d, mode: "bank", amountPaise: CASH_LIMIT_PAISE, reference: "NEFT 1" })).toBeNull();
  });
  it("a cheque needs its number; UPI, bank and card need a number or a screenshot", () => {
    expect(donationProblem({ ...d, mode: "cheque" })).toBe("cheque_no_required");
    expect(donationProblem({ ...d, mode: "cheque", payPhotos: 1 })).toBe("cheque_no_required");
    expect(donationProblem({ ...d, mode: "cheque", reference: "004512" })).toBeNull();
    for (const mode of ["upi", "bank", "card"] as const) {
      expect(donationProblem({ ...d, mode })).toBe("reference_required");
      expect(donationProblem({ ...d, mode, reference: " " })).toBe("reference_required");
      expect(donationProblem({ ...d, mode, reference: "UPI1" })).toBeNull();
      expect(donationProblem({ ...d, mode, payPhotos: 1 })).toBeNull();
    }
  });
  it("warns that cash above ₹2,000 gets no 80G, only when the donor gave a PAN", () => {
    expect(cashTooBigFor80G({ mode: "cash", amountPaise: 2_001_00, pan: "ABCDE1234F" })).toBe(true);
    expect(cashTooBigFor80G({ mode: "cash", amountPaise: 2_000_00, pan: "ABCDE1234F" })).toBe(false);
    expect(cashTooBigFor80G({ mode: "cash", amountPaise: 5_000_00, pan: "" })).toBe(false);
    expect(cashTooBigFor80G({ mode: "upi", amountPaise: 5_000_00, pan: "ABCDE1234F" })).toBe(false);
  });
});

describe("cash with a person", () => {
  const row = { personId: "p", collectedPaise: 10_000_00, confirmedPaise: 6_000_00, waitingPaise: 1_000_00 };
  it("is what was collected less what was confirmed; what can be given also leaves out what waits", () => {
    expect(cashWith(row)).toBe(4_000_00);
    expect(cashFree(row)).toBe(3_000_00);
    expect(cashWith(undefined)).toBe(0);
  });
});

describe("announced donations", () => {
  const base = { eventId: "e", village: null, phone: null, item: null, quantity: null, note: null, cancelReason: null };
  const list: Pledge[] = [
    { ...base, id: "1", kind: "money", donorName: "A", amountPaise: 51000_00, receivedPaise: 51000_00, status: "ok" },
    { ...base, id: "2", kind: "money", donorName: "B", amountPaise: 25000_00, receivedPaise: 21000_00, status: "ok" },
    // Gave more than announced: counts in full, nothing pending.
    { ...base, id: "3", kind: "money", donorName: "C", amountPaise: 1000_00, receivedPaise: 1500_00, status: "ok" },
    { ...base, id: "4", kind: "money", donorName: "D", amountPaise: 9999_00, receivedPaise: 0, status: "cancelled" },
    { ...base, id: "5", kind: "item", donorName: "E", item: "ઘઉં", amountPaise: 9000_00, receivedPaise: 0, status: "ok" },
  ];
  it("adds up what was announced, received and is still pending", () => {
    const t = pledgeTotals(list);
    expect(t.announced).toBe(77000_00);
    expect(t.received).toBe(73500_00);
    expect(t.pending).toBe(4000_00);
    expect(t.items.map((p) => p.id)).toEqual(["5"]);
  });
});

describe("the Excel file", () => {
  it("never lets a typed name run as a formula", () => {
    expect(csvCell("=1+1")).toBe(`"'=1+1"`);
    expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(csvCell('રમેશ "ભાઈ"')).toBe(`"રમેશ ""ભાઈ"""`);
    expect(csvCell(-501)).toBe(`"-501"`);
  });
});
