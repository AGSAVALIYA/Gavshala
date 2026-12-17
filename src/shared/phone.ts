import { asciiDigits } from "./digits";

/**
 * Indian mobile numbers are stored as 10 digits. People type them with
 * spaces, +91, or a leading 0, so accept all of those.
 */
export function normalizePhone(input: string): string | null {
  let digits = asciiDigits(input).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function formatPhone(phone: string): string {
  return phone.length === 10 ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}
