import type { AreaUnit } from "./types";

/**
 * Square metres in one unit. The vigha here is the Saurashtra one of 16 guntha,
 * which is what land papers in Bhavnagar district use. If the trust's papers use
 * another vigha, this is the one number to change.
 */
export const SQM_PER: Record<AreaUnit, number> = {
  sqm: 1,
  guntha: 101.17,
  vigha: 16 * 101.17,
  acre: 40 * 101.17,
};

/** An area (in hundredths of its unit) as square metres. */
export const toSqm = (areaValue: number, unit: AreaUnit): number => (areaValue / 100) * SQM_PER[unit];

/** Square metres as a number of some unit, rounded to two decimals. */
export const fromSqm = (sqm: number, unit: AreaUnit): number => Math.round((sqm / SQM_PER[unit]) * 100) / 100;

/** What the form's text box holds, as hundredths. "12.5" is 1250. Nothing for a bad number. */
export function parseArea(text: string): number | null {
  const n = Number(text.trim());
  if (!text.trim() || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/** Hundredths as the plain number to show: 1250 is "12.5". */
export const areaNumber = (areaValue: number): string => String(areaValue / 100);
