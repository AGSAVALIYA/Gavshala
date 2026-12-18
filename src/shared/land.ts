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

// ---- The boundary drawn on the map

/** One corner of a boundary: [latitude, longitude], as the map and GPS give them. */
export type Corner = [number, number];

/** At most this many corners: enough for any field, small enough to save and draw quickly on a cheap phone. */
export const MAX_CORNERS = 100;

/** A box around India. A corner outside it is a slip of the finger or a wrong GPS reading. */
export const INDIA = { minLat: 6, maxLat: 38, minLng: 68, maxLng: 98 };

/** No piece of land of the Gavshala is bigger than this (10 sq km, about 6,000 vigha). */
export const MAX_DRAWN_SQM = 10_000_000;

/** The earth's radius as maps use it (WGS 84), in metres. */
const EARTH_RADIUS = 6378137;
const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * The area inside a boundary, in square metres, measured on the round earth (the same way
 * Google Maps and Leaflet measure it), so it can be compared with the area on the papers.
 */
export function polygonSqm(corners: readonly Corner[]): number {
  if (corners.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < corners.length; i++) {
    const [lat1, lng1] = corners[i]!;
    const [lat2, lng2] = corners[(i + 1) % corners.length]!;
    sum += rad(lng2 - lng1) * (2 + Math.sin(rad(lat1)) + Math.sin(rad(lat2)));
  }
  return Math.abs((sum * EARTH_RADIUS * EARTH_RADIUS) / 2);
}

/** Which side of the line a→b the point c is on: +1, -1, or 0 when on the line. */
function turn(a: Corner, b: Corner, c: Corner): number {
  const v = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
  return Math.abs(v) < 1e-14 ? 0 : Math.sign(v);
}

/** Whether c, known to be on the line a→b, lies between a and b. */
const between = (a: Corner, b: Corner, c: Corner) =>
  Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);

/** Whether two straight sides touch or cross. */
function sidesMeet(a: Corner, b: Corner, c: Corner, d: Corner): boolean {
  const t1 = turn(a, b, c);
  const t2 = turn(a, b, d);
  const t3 = turn(c, d, a);
  const t4 = turn(c, d, b);
  if (t1 !== t2 && t3 !== t4) return true;
  return (!t1 && between(a, b, c)) || (!t2 && between(a, b, d)) || (!t3 && between(c, d, a)) || (!t4 && between(c, d, b));
}

/**
 * Whether the boundary crosses or touches itself (a figure eight), or goes through the same corner
 * twice. Such a shape has no clear inside, so its area would mean nothing.
 */
export function crossesItself(corners: readonly Corner[]): boolean {
  const n = corners.length;
  const seen = new Set(corners.map(([a, b]) => `${a},${b}`));
  if (seen.size !== n) return true;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      // The first and last sides share a corner, as do neighbours; those meet by design.
      if (i === 0 && j === n - 1) continue;
      if (sidesMeet(corners[i]!, corners[i + 1]!, corners[j]!, corners[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/** Whether a corner is inside India. */
export const inIndia = ([lat, lng]: Corner): boolean =>
  lat >= INDIA.minLat && lat <= INDIA.maxLat && lng >= INDIA.minLng && lng <= INDIA.maxLng;

/** Metres between two corners (close enough over the size of a field). */
export function metresBetween(a: Corner, b: Corner): number {
  const x = rad(b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2));
  const y = rad(b[0] - a[0]);
  return Math.sqrt(x * x + y * y) * EARTH_RADIUS;
}

/** When the drawn shape and the papers differ by more than this share, the screen says so. */
export const BIG_MISMATCH = 0.2;

/**
 * How far the drawn area is from the area on the papers, as a share: 0.25 is a quarter more,
 * -0.25 a quarter less. Null when there is nothing to compare.
 */
export function drawnVsPapers(papersSqm: number, drawnSqm: number): number | null {
  if (!(papersSqm > 0) || !(drawnSqm > 0)) return null;
  return drawnSqm / papersSqm - 1;
}
