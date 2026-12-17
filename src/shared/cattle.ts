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

/** What came and went on one day for one type. Moves between places are counted at each place. */
export interface DayFlow {
  date: string;
  typeId: string;
  in: number;
  out: number;
}

/** One line of the day-wise register: the count at the start, what came, what left, the count at the end. */
export interface RegisterDay {
  date: string;
  opening: Record<string, number>;
  in: Record<string, number>;
  out: Record<string, number>;
  /** Animals present at the end of the day, by type (the closing count). */
  counts: Record<string, number>;
}

/**
 * The day-wise register for a range: for every day and type, opening + in − out = closing,
 * and each day opens with the count the day before closed with.
 */
export function registerDays(opening: Record<string, number>, flows: DayFlow[], from: string, to: string): RegisterDay[] {
  const byDay = new Map<string, DayFlow[]>();
  for (const f of flows) {
    const list = byDay.get(f.date);
    if (list) list.push(f);
    else byDay.set(f.date, [f]);
  }
  let running = { ...opening };
  return daysBetween(from, to).map((date) => {
    const start = running;
    const inn: Record<string, number> = {};
    const out: Record<string, number> = {};
    const end = { ...start };
    for (const f of byDay.get(date) ?? []) {
      if (f.in) inn[f.typeId] = (inn[f.typeId] ?? 0) + f.in;
      if (f.out) out[f.typeId] = (out[f.typeId] ?? 0) + f.out;
      end[f.typeId] = (end[f.typeId] ?? 0) + f.in - f.out;
    }
    running = end;
    return { date, opening: { ...start }, in: inn, out, counts: { ...end } };
  });
}

/** Today's count as a short message for WhatsApp: one line per place with its animals, then the total. */
export function countMessage({
  title,
  places,
  types,
  rows,
  totalLabel,
}: {
  title: string;
  places: { id: string; name: string }[];
  types: { id: string; name: string }[];
  rows: { placeId: string; typeId: string; count: number }[];
  totalLabel: string;
}): string {
  const lines = [title];
  let total = 0;
  for (const place of places) {
    const here = rows.filter((r) => r.placeId === place.id && r.count !== 0);
    if (!here.length) continue;
    const sum = here.reduce((s, r) => s + r.count, 0);
    total += sum;
    // In the order of the list of types, so every message reads the same way.
    const kinds = types.flatMap((type) => {
      const n = here.filter((r) => r.typeId === type.id).reduce((s, r) => s + r.count, 0);
      return n ? [`${type.name} ${n}`] : [];
    });
    lines.push(`${place.name}: ${sum} (${kinds.join(", ")})`);
  }
  lines.push(`${totalLabel}: ${total}`);
  return lines.join("\n");
}
