import { describe, expect, it } from "vitest";
import { can, DEFAULT_ROLES, PERMISSIONS } from "../src/shared/permissions";
import { formatPhone, normalizePhone } from "../src/shared/phone";
import { isValidPin, isWeakPin } from "../src/shared/pin";
import {
  createLoginSchema,
  personPatchSchema,
  personSchema,
  placePatchSchema,
  teamPatchSchema,
} from "../src/shared/schemas";

describe("mobile numbers", () => {
  it("accepts the ways people type an Indian mobile number", () => {
    expect(normalizePhone("98765 43210")).toBe("9876543210");
    expect(normalizePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalizePhone("09876543210")).toBe("9876543210");
    expect(normalizePhone("919876543210")).toBe("9876543210");
  });

  it("rejects numbers that cannot be a mobile", () => {
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("5876543210")).toBeNull();
    expect(normalizePhone("98765432101")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });

  it("shows a number in two easy-to-read halves", () => {
    expect(formatPhone("9876543210")).toBe("98765 43210");
  });
});

describe("PIN rules", () => {
  it("needs exactly six digits", () => {
    expect(isValidPin("482913")).toBe(true);
    expect(isValidPin("48291")).toBe(false);
    expect(isValidPin("4829134")).toBe(false);
    expect(isValidPin("48291a")).toBe(false);
  });

  it("refuses the PINs anyone would guess first", () => {
    expect(isWeakPin("111111")).toBe(true);
    expect(isWeakPin("123456")).toBe(true);
    expect(isWeakPin("482913")).toBe(false);
    expect(createLoginSchema.safeParse({ pin: "000000", roleIds: ["r"] }).success).toBe(false);
  });
});

describe("permissions", () => {
  it("lets a role do only what it holds", () => {
    expect(can(["audit.view"], "audit.view")).toBe(true);
    expect(can(["audit.view"], "people.manage")).toBe(false);
    expect(can([], "people.manage")).toBe(false);
  });

  it("lets the everything-role do all of it", () => {
    for (const p of PERMISSIONS) expect(can(["*"], p)).toBe(true);
  });

  it("only uses known permissions in the starting roles", () => {
    const known = new Set<string>([...PERMISSIONS, "*"]);
    for (const role of DEFAULT_ROLES) {
      for (const p of role.permissions) expect(known.has(p), `${role.key}: ${p}`).toBe(true);
    }
  });
});

describe("saving a person", () => {
  it("fills sensible defaults for a new person", () => {
    expect(personSchema.parse({ name: " રમેશ " })).toEqual({
      name: "રમેશ",
      honorific: null,
      phone: null,
      hidePhone: false,
      kind: "volunteer",
      designation: null,
      placeId: null,
      reportsTo: null,
      isActive: true,
    });
  });

  it("cleans the phone number and rejects a bad one", () => {
    expect(personSchema.parse({ name: "a", phone: "+91 98765 43210" }).phone).toBe("9876543210");
    expect(personSchema.safeParse({ name: "a", phone: "123" }).success).toBe(false);
    expect(personSchema.safeParse({ name: "  " }).success).toBe(false);
  });

  // A partial update that reset unsent fields once wiped honorifics and places.
  it("changes only the fields that were sent", () => {
    expect(personPatchSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(personPatchSchema.parse({ phone: "" })).toEqual({ phone: null });
    expect(teamPatchSchema.parse({ nameGu: "ધૂન મંડળ 4" })).toEqual({ nameGu: "ધૂન મંડળ 4" });
    expect(placePatchSchema.parse({})).toEqual({});
  });
});
