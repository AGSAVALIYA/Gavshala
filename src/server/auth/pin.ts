/**
 * PBKDF2 rounds for a new PIN. 100,000 rounds take about 20 ms of CPU, twice what the Workers free plan
 * allows per request, so new PINs use 20,000 (about 4 ms). The secret pepper, not the rounds, is what keeps a
 * stolen copy of the database from being tried offline, and five wrong tries lock a login online.
 * The rounds are stored with each PIN ("pbkdf2$20000$..."), so this can change without locking anyone out;
 * a PIN stored without them was made with 100,000.
 */
const ITERATIONS = 20_000;
const OLD_ITERATIONS = 100_000;
const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob(value);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function newSalt(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(16)));
}

async function derive(pin: string, salt: string, pepper: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`${pin}:${pepper}`),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations },
    key,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

export async function hashPin(pin: string, salt: string, pepper: string): Promise<string> {
  return `pbkdf2$${ITERATIONS}$${await derive(pin, salt, pepper, ITERATIONS)}`;
}

/** Compares without stopping at the first different character. */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPin(
  pin: string,
  salt: string,
  pepper: string,
  expected: string,
): Promise<boolean> {
  const parts = expected.split("$");
  const iterations = parts.length === 3 && parts[0] === "pbkdf2" ? Number(parts[1]) : OLD_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > OLD_ITERATIONS) return false;
  const stored = parts.length === 3 ? parts[2]! : expected;
  return sameHash(await derive(pin, salt, pepper, iterations), stored);
}
