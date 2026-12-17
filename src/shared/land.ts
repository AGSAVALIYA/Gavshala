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

/**
 * Digits as the computer reads them. Phones with a Gujarati (or Hindi) keyboard type ૧૨ (or १२);
 * people mean 12, so any number box should turn them into 0-9 before reading the number.
 */
export function latinDigits(text: string): string {
  return text.replace(/[\u0AE6-\u0AEF\u0966-\u096F]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x0ae6 ? code - 0x0ae6 : code - 0x0966);
  });
}

/**
 * A number as people type it: Gujarati digits, a comma for the decimal point ("12,5")
 * or commas between thousands ("1,250" or "1,25,000"). Nothing when it is not a number.
 */
export function parseDecimal(text: string): number | null {
  let s = latinDigits(text).trim().replace(/\s+/g, "");
  if (!s) return null;
  // One comma with one or two digits after it, and no point, is a decimal comma: 12,5 is 12.5.
  if (!s.includes(".") && /^\d*,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  // Any other comma separates thousands, lakhs or crores.
  else if (/^\d{1,3}(,\d{2,3})+(\.\d*)?$/.test(s)) s = s.replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(s) || s === ".") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** What a number box may hold while it is being typed: digits (any script), a point and commas. */
export const numberTyping = (text: string): string => latinDigits(text).replace(/[^\d.,]/g, "");

/** What the form's text box holds, as hundredths. "12.5" or "12,5" is 1250. Nothing for a bad number. */
export function parseArea(text: string): number | null {
  const n = parseDecimal(text);
  if (n === null || n <= 0) return null;
  const hundredths = Math.round(n * 100);
  return hundredths > 0 ? hundredths : null;
}

/** Square metres taken by the uses of a piece of land. */
export const usedSqm = (uses: { areaValue: number; areaUnit: AreaUnit }[]): number =>
  uses.reduce((s, u) => s + toSqm(u.areaValue, u.areaUnit), 0);

/**
 * Whether the uses add up to more than the land itself. A little room (half a percent) is left
 * for rounding, because 1 vigha written as 16 guntha must not count as more.
 */
export const overUsed = (parcel: { areaValue: number; areaUnit: AreaUnit }, uses: { areaValue: number; areaUnit: AreaUnit }[]): boolean =>
  usedSqm(uses) > toSqm(parcel.areaValue, parcel.areaUnit) * 1.005;

/** Hundredths as the plain number to show: 1250 is "12.5". */
export const areaNumber = (areaValue: number): string => String(areaValue / 100);
