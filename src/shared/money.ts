import { asciiDigits } from "./digits";

/**
 * Money is stored as whole paise so sums never pick up rounding errors.
 * These two functions are the only places rupees and paise meet.
 */

/** "1,250.50" (or "૧,૨૫૦.૫૦") → 125050. Returns null for anything that is not an amount. */
export function rupeesToPaise(text: string): number | null {
  const clean = asciiDigits(text).replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [rupees, paise = ""] = clean.split(".");
  return Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
}

/** 125050 → "₹1,250.50", 125000 → "₹1,250", grouped the Indian way. */
export function formatRupees(paise: number): string {
  const whole = paise % 100 === 0;
  return `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100)}`;
}
