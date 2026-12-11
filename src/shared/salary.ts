import type { SalaryPayment, StaffPay } from "./types";

/**
 * What one worker is owed and has been given for one month ("2026-12").
 * Salary and advance count toward the month's pay; a bonus is on top.
 * Nothing is owed for months before the pay started, or once it is switched off.
 */
export function monthPay(pay: StaffPay, payments: SalaryPayment[], month: string) {
  const mine = payments.filter((p) => p.personId === pay.personId && p.month === month && p.status === "ok");
  const sum = (list: SalaryPayment[]) => list.reduce((s, p) => s + p.amountPaise, 0);
  const paidPaise = sum(mine.filter((p) => p.kind !== "bonus"));
  const bonusPaise = sum(mine.filter((p) => p.kind === "bonus"));
  const owed = pay.isActive && month >= pay.startDate.slice(0, 7);
  const duePaise = owed ? pay.monthlyPaise : 0;
  return { duePaise, paidPaise, bonusPaise, leftPaise: Math.max(0, duePaise - paidPaise) };
}
