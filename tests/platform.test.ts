import { describe, expect, it } from "vitest";
import { ALL, canGrant, DEFAULT_ROLES } from "../src/shared/permissions";
import { teamPatchSchema, teamSchema } from "../src/shared/schemas";

describe("handing out rights", () => {
  const role = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!.permissions;

  it("someone with full access may hand out anything", () => {
    expect(canGrant([ALL], [ALL, "finance.manage"])).toBe(true);
  });

  it("nobody else may hand out full access, or a right they do not hold", () => {
    expect(canGrant(role("manager"), [ALL])).toBe(false);
    expect(canGrant(role("manager"), ["finance.manage"])).toBe(false);
    expect(canGrant(["users.manage"], role("volunteer"))).toBe(false);
  });

  it("rights one holds may be handed on, and nothing at all always may", () => {
    expect(canGrant(role("manager"), role("volunteer"))).toBe(true);
    expect(canGrant(role("volunteer"), [])).toBe(true);
  });
});

describe("mandal details", () => {
  it("members are optional and a partial edit fills nothing in", () => {
    expect(teamSchema.parse({ nameGu: "ક", nameEn: "K" })).toEqual({ nameGu: "ક", nameEn: "K", leadPersonId: null, isActive: true });
    expect(teamPatchSchema.parse({ memberIds: ["a"] })).toEqual({ memberIds: ["a"] });
  });
});
