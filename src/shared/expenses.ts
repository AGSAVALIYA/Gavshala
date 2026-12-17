/**
 * The rules of an expense that the server enforces and the screens explain:
 * who may change, tick or reject one, and how far back one may be entered.
 * Kept free of the database so they can be tested on their own.
 */
import { cycleOf } from "./dates";
import { type Permission, can } from "./permissions";

export interface ExpenseFacts {
  status: "open" | "checked" | "rejected";
  amountPaise: number;
  /** Set once own-pocket money was given back. */
  reimbursementId: string | null;
}

export interface Viewer {
  permissions: readonly string[];
  /** The person spent the money or entered it. */
  own: boolean;
  /** The person changed it after it was entered; a second pair of eyes must then check it. */
  edited: boolean;
}

/** The check right an expense of this amount needs. Exactly at the limit is still a normal check. */
export function checkRightFor(amountPaise: number, trusteeAbovePaise: number): Permission {
  return amountPaise > trusteeAbovePaise ? "expenses.check_large" : "expenses.check";
}

export function expenseRights(e: ExpenseFacts, who: Viewer, trusteeAbovePaise: number) {
  const held = who.permissions;
  const checker = can(held, "expenses.check") || can(held, "expenses.check_large");
  // A trustee may tick anything; others only up to the limit.
  const mayTick = can(held, checkRightFor(e.amountPaise, trusteeAbovePaise)) || can(held, "expenses.check_large");
  const paidBack = !!e.reimbursementId;
  return {
    // A checked expense can still be corrected; the change sends it back for checking.
    // Money already given back, or a rejected expense, stays as it is.
    canEdit: e.status !== "rejected" && !paidBack && (who.own || checker),
    // Nobody ticks what they spent, entered or changed themselves.
    canCheck: e.status === "open" && !who.own && !who.edited && mayTick,
    // The person can take back their own unchecked entry; otherwise it needs the same right as ticking it.
    // Money already given back cannot be undone by rejecting the expense: cancel the pay-back first.
    canReject: e.status !== "rejected" && !paidBack && ((who.own && e.status === "open") || mayTick),
  };
}

/**
 * The oldest day an expense may carry: the start of last book year, so last year's bills can still be
 * entered at year end, while a mistyped year (2016 for 2026) is caught.
 */
export function oldestExpenseDay(today: string): string {
  return `${Number(cycleOf(today).slice(0, 4)) - 1}-04-01`;
}

/**
 * What someone typed in an amount box, made plain: Gujarati and Hindi digits become 0-9,
 * and anything that is not a digit or a point (₹, commas, spaces) is dropped.
 */
export function plainAmount(text: string): string {
  return text
    .replace(/[\u0AE6-\u0AEF]/g, (d) => String(d.charCodeAt(0) - 0x0ae6))
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[^\d.]/g, "");
}

/**
 * One cell of the Excel (CSV) file. Text starting with = + - @ would be run by Excel as a formula,
 * so a note like "=1+1" or a vendor typed with a leading minus is kept as plain text.
 */
export function csvCell(v: string | number): string {
  const text = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return `"${text.replace(/"/g, '""')}"`;
}
