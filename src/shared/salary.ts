import { addMonths, dayDiff, monthRange } from "./dates";
import type { PayRate, SalaryPayment, StaffPay } from "./types";

type Pay = Pick<StaffPay, "personId" | "monthlyPaise" | "startDate" | "rates" | "leftOn">;

/** The pay changes, with the one rate of pay set before changes were kept. */
function ratesOf(pay: Pay): PayRate[] {
  return pay.rates.length ? pay.rates : [{ from: pay.startDate.slice(0, 7), monthlyPaise: pay.monthlyPaise }];
}

/** The monthly pay that counts for a month: the last change made from that month or before. */
export function rateFor(pay: Pay, month: string): number {
  const rates = ratesOf(pay);
  let rate = rates[0]?.monthlyPaise ?? pay.monthlyPaise;
  for (const r of rates) if (r.from <= month) rate = r.monthlyPaise;
  return rate;
}

/**
 * What is owed for one month. Nothing before the start or after the last day;
 * a month joined or left part way counts by the days worked, in whole rupees.
 */
export function dueFor(pay: Pay, month: string): number {
  const { from, to } = monthRange(month);
  const first = pay.startDate > from ? pay.startDate : from;
  const last = pay.leftOn && pay.leftOn < to ? pay.leftOn : to;
  if (first > last) return 0;
  const rate = rateFor(pay, month);
  const days = dayDiff(first, last) + 1;
  const inMonth = dayDiff(from, to) + 1;
  return days === inMonth ? rate : Math.round((rate * days) / inMonth / 100) * 100;
}

const counted = (pay: Pay, payments: SalaryPayment[]) =>
  payments.filter((p) => p.personId === pay.personId && p.status === "ok" && p.kind !== "bonus");

/**
 * Money still owed from every month before this one: positive when salary of
 * earlier months is still to be given, negative when more was given ahead
 * (an advance to cut from later pay). A bonus never counts.
 */
export function carriedInto(pay: Pay, payments: SalaryPayment[], month: string): number {
  const given = counted(pay, payments).filter((p) => p.month < month);
  let owed = -given.reduce((s, p) => s + p.amountPaise, 0);
  const lastMonth = pay.leftOn ? pay.leftOn.slice(0, 7) : null;
  for (let m = pay.startDate.slice(0, 7); m < month && (!lastMonth || m <= lastMonth); m = addMonths(m, 1)) {
    owed += dueFor(pay, m);
  }
  return owed;
}

/**
 * One worker's pay for one month ("2026-12"). Salary and advance count toward
 * the pay; a bonus is on top. What was left unpaid earlier, or given ahead, is carried in.
 */
export function monthPay(pay: Pay, payments: SalaryPayment[], month: string) {
  const mine = payments.filter((p) => p.personId === pay.personId && p.month === month && p.status === "ok");
  const sum = (list: SalaryPayment[]) => list.reduce((s, p) => s + p.amountPaise, 0);
  const paidPaise = sum(mine.filter((p) => p.kind !== "bonus"));
  const bonusPaise = sum(mine.filter((p) => p.kind === "bonus"));
  const duePaise = dueFor(pay, month);
  const carriedPaise = carriedInto(pay, payments, month);
  const balance = duePaise + carriedPaise - paidPaise;
  return {
    duePaise,
    paidPaise,
    bonusPaise,
    carriedPaise,
    /** Still to give, this month and earlier ones together. */
    leftPaise: Math.max(0, balance),
    /** Given more than was owed so far; it comes off later pay. */
    aheadPaise: Math.max(0, -balance),
  };
}
