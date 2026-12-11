import { daysBetween } from "./dates";

/**
 * The cattle register is a list of entries: so many animals came, so many
 * left. The count for any day is always worked out from those entries, so
 * the day-wise register can never disagree with what was entered.
 */

export interface DayChange {
  date: string;
  typeId: string;
  /** Plus for animals that came, minus for animals that left. */
  delta: number;
}

export interface DayCount {
  date: string;
  /** Animals present at the end of the day, by type. */
  counts: Record<string, number>;
}

/** End-of-day counts for every day in the range. */
export function dailyCounts(
  opening: Record<string, number>,
  changes: DayChange[],
  from: string,
  to: string,
): DayCount[] {
  const byDay = new Map<string, DayChange[]>();
  for (const ch of changes) {
    const list = byDay.get(ch.date);
    if (list) list.push(ch);
    else byDay.set(ch.date, [ch]);
  }
  const running = { ...opening };
  return daysBetween(from, to).map((date) => {
    for (const ch of byDay.get(date) ?? []) {
      running[ch.typeId] = (running[ch.typeId] ?? 0) + ch.delta;
    }
    return { date, counts: { ...running } };
  });
}

/**
 * The smallest end-of-day count on `from` or any later day. Taking animals
 * out is allowed only up to this number, otherwise some day would show
 * fewer than zero animals.
 */
export function lowestFrom(changes: { date: string; delta: number }[], from: string): number {
  const sorted = [...changes].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let running = 0;
  let i = 0;
  for (; i < sorted.length && sorted[i]!.date <= from; i++) running += sorted[i]!.delta;
  let lowest = running;
  while (i < sorted.length) {
    const date = sorted[i]!.date;
    for (; i < sorted.length && sorted[i]!.date === date; i++) running += sorted[i]!.delta;
    lowest = Math.min(lowest, running);
  }
  return lowest;
}

export interface AidEstimate {
  /** One animal present for one day is one animal-day. */
  animalDays: number;
  amountPaise: number;
}

/** Expected government aid: eligible animals each day, up to the cap, times the daily rate. */
export function aidEstimate(
  days: DayCount[],
  eligibleTypeIds: ReadonlySet<string>,
  ratePaise: number,
  maxAnimals: number,
): AidEstimate {
  let animalDays = 0;
  for (const day of days) {
    let eligible = 0;
    for (const [typeId, n] of Object.entries(day.counts)) {
      if (eligibleTypeIds.has(typeId)) eligible += n;
    }
    animalDays += maxAnimals > 0 ? Math.min(eligible, maxAnimals) : eligible;
  }
  return { animalDays, amountPaise: animalDays * ratePaise };
}
