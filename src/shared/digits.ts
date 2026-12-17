/**
 * A phone keyboard set to Gujarati (or Hindi) types ૦-૯ (or ०-९). Amounts and phone
 * numbers typed that way are turned into 0-9 before they are read, never thrown away.
 */
export function asciiDigits(text: string): string {
  return text.replace(/[\u0AE6-\u0AEF\u0966-\u096F]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code - (code >= 0x0ae6 ? 0x0ae6 : 0x0966));
  });
}
