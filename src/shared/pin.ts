export const PIN_LENGTH = 6;

/** PINs that are the first thing anyone would guess. */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  return ["123456", "654321", "012345", "123123", "112233"].includes(pin);
}

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}
