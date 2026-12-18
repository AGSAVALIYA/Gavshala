import { latinDigits } from "./land";

/** Text as it is compared in a search: small letters, Gujarati or Hindi digits as 0-9, no extra spaces. */
export const searchText = (text: string) => latinDigits(text).toLowerCase().replace(/\s+/g, " ").trim();

/** True when every word typed is found somewhere in these fields. An empty search matches everything. */
export function matches(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  const words = searchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const hay = searchText(fields.filter((f) => f !== null && f !== undefined).join(" "));
  return words.every((w) => hay.includes(w));
}
