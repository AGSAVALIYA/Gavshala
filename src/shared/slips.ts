/**
 * Rules about slips, cash and announced donations that the screens and the server
 * both follow, kept here so they cannot drift apart.
 */
import { cycleOf } from "./dates";
import type { CashRow, PayMode, Pledge } from "./types";

/** Income tax (section 269ST): a trust may not take ₹2,00,000 or more in cash from one person at a time. */
export const CASH_LIMIT_PAISE = 2_00_000_00;
/** Income tax (section 80G): a cash donation above ₹2,000 gets no tax benefit. */
export const CASH_80G_LIMIT_PAISE = 2_000_00;

/** "2026-27": the second part must be the year after the first. */
export function isCycle(cycle: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(cycle);
  return !!m && (Number(m[1]) + 1) % 100 === Number(m[2]);
}

/** A slip's date must fall in its book's year (April to March); slips from 1 April go in a new year's book. */
export const inBookYear = (cycle: string, day: string) => cycleOf(day) === cycle;

/** Two books of one year may not share a slip number. */
export const rangesOverlap = (a: { fromNo: number; toNo: number }, b: { fromNo: number; toNo: number }) =>
  a.fromNo <= b.toNo && b.fromNo <= a.toNo;

/**
 * What is wrong with a donation's money part, as an error code, or null when it is fine.
 * Money that did not come as cash needs something to find it in the bank statement by.
 */
export function donationProblem(d: {
  mode: PayMode;
  amountPaise: number;
  reference: string | null;
  payPhotos: number;
}): string | null {
  if (d.mode === "cash" && d.amountPaise >= CASH_LIMIT_PAISE) return "cash_limit";
  if (d.mode === "cheque" && !d.reference?.trim()) return "cheque_no_required";
  if (d.mode !== "cash" && d.mode !== "cheque" && !d.reference?.trim() && d.payPhotos === 0) return "reference_required";
  return null;
}

/** True when the donor gave a PAN (so wants 80G) but the cash amount is too big for 80G. */
export const cashTooBigFor80G = (d: { mode: PayMode | null; amountPaise: number | null; pan: string | null }) =>
  d.mode === "cash" && (d.amountPaise ?? 0) > CASH_80G_LIMIT_PAISE && !!d.pan?.trim();

/** Cash still with a person: collected, less what the treasurer has confirmed. */
export const cashWith = (r: CashRow | undefined) => (r ? r.collectedPaise - r.confirmedPaise : 0);
/** Cash a person can still hand over: what is with them, less handovers waiting to be confirmed. */
export const cashFree = (r: CashRow | undefined) => (r ? r.collectedPaise - r.confirmedPaise - r.waitingPaise : 0);

/** Announced money and things given at an event, added up. Cancelled ones do not count. */
export function pledgeTotals(list: Pledge[]) {
  const money = list.filter((p) => p.status === "ok" && p.kind === "money");
  return {
    announced: money.reduce((s, p) => s + p.amountPaise, 0),
    // A donor who gave more than they announced counts in full.
    received: money.reduce((s, p) => s + p.receivedPaise, 0),
    pending: money.reduce((s, p) => s + Math.max(0, p.amountPaise - p.receivedPaise), 0),
    items: list.filter((p) => p.status === "ok" && p.kind === "item"),
  };
}

/** A spreadsheet cell that Excel shows as text, never runs as a formula (a name typed as "=1+1"). */
export function csvCell(v: string | number): string {
  const text = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return `"${text.replace(/"/g, '""')}"`;
}
