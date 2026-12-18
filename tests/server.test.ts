import { describe, expect, it } from "vitest";
import { hashPin, newSalt, verifyPin } from "../src/server/auth/pin";
import { changed } from "../src/server/db/audit";

describe("PIN storage", () => {
  it("accepts the right PIN and nothing else", async () => {
    const salt = newSalt();
    const hash = await hashPin("482913", salt, "pepper");
    expect(await verifyPin("482913", salt, "pepper", hash)).toBe(true);
    expect(await verifyPin("482914", salt, "pepper", hash)).toBe(false);
    expect(await verifyPin("482913", salt, "other-pepper", hash)).toBe(false);
    expect(await verifyPin("482913", newSalt(), "pepper", hash)).toBe(false);
  });

  it("never stores the PIN itself, and salts every person differently", async () => {
    const a = await hashPin("482913", newSalt(), "pepper");
    const b = await hashPin("482913", newSalt(), "pepper");
    expect(a).not.toContain("482913");
    expect(a).not.toBe(b);
  });

  it("still accepts a PIN stored before the rounds were kept with it", async () => {
    const salt = newSalt();
    // How a PIN was stored before: 100,000 rounds, no prefix.
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("482913:pepper"), "PBKDF2", false, ["deriveBits"]);
    const raw = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(atob(salt), (ch) => ch.charCodeAt(0)), iterations: 100_000 }, key, 256));
    const old = btoa(String.fromCharCode(...raw));
    expect(await verifyPin("482913", salt, "pepper", old)).toBe(true);
    expect(await verifyPin("482914", salt, "pepper", old)).toBe(false);
    expect(await hashPin("482913", salt, "pepper")).toMatch(/^pbkdf2\$20000\$/);
    // A stored value asking for absurd work is refused rather than run.
    expect(await verifyPin("482913", salt, "pepper", "pbkdf2$99999999$abc")).toBe(false);
  });
});

describe("history of a change", () => {
  const before = { name: "રમેશ", phone: "9876543210", isActive: true, placeId: null };

  it("records only what really changed, old value and new", () => {
    expect(changed(before, { name: "રમેશ", phone: "9000000001", isActive: true })).toEqual({
      before: { phone: "9876543210" },
      after: { phone: "9000000001" },
    });
  });

  it("records nothing when nothing changed", () => {
    expect(changed(before, { name: "રમેશ", placeId: null })).toBeNull();
    expect(changed(before, {})).toBeNull();
  });

  it("ignores fields that were not sent", () => {
    expect(changed(before, { name: undefined, isActive: false })).toEqual({
      before: { isActive: true },
      after: { isActive: false },
    });
  });
});

describe("many-row inserts", () => {
  it("are cut so that no statement carries more than 100 values", async () => {
    const { chunks } = await import("../src/server/db/chunks");
    const { DEFAULT_ROLES } = await import("../src/shared/permissions");
    const rows = DEFAULT_ROLES.flatMap((r) => r.permissions.map((permission) => ({ roleId: r.key, permission })));
    const parts = chunks(rows, 2);
    expect(parts.flat()).toEqual(rows);
    for (const part of parts) expect(part.length * 2).toBeLessThanOrEqual(100);
    expect(chunks([1, 2, 3], 200)).toEqual([[1], [2], [3]]);
    expect(chunks([], 2)).toEqual([]);
  });
});
