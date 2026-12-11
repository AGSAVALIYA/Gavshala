import { describe, expect, it } from "vitest";
import { dayDiff } from "../src/shared/dates";
import { can, DEFAULT_ROLES } from "../src/shared/permissions";
import {
  accountPatchSchema,
  accountSchema,
  assetPatchSchema,
  assetSchema,
  balanceSchema,
  depositCloseSchema,
  depositPatchSchema,
  depositSchema,
} from "../src/shared/schemas";

describe("days between two dates", () => {
  it("counts forward, backward and across a year end", () => {
    expect(dayDiff("2026-12-11", "2026-12-26")).toBe(15);
    expect(dayDiff("2026-12-11", "2026-12-11")).toBe(0);
    expect(dayDiff("2026-12-11", "2026-12-01")).toBe(-10);
    expect(dayDiff("2026-12-31", "2027-01-01")).toBe(1);
    expect(dayDiff("2028-02-28", "2028-03-01")).toBe(2);
  });
});

describe("bank account", () => {
  it("fills what was left out", () => {
    expect(accountSchema.parse({ name: "મુખ્ય ખાતું", bankName: "SBI" })).toEqual({
      name: "મુખ્ય ખાતું",
      bankName: "SBI",
      branch: null,
      accountNo: null,
      kind: "savings",
      note: null,
      isActive: true,
    });
  });
  it("needs a name and a bank", () => {
    expect(accountSchema.safeParse({ name: " ", bankName: "SBI" }).success).toBe(false);
    expect(accountSchema.safeParse({ name: "x" }).success).toBe(false);
  });
  it("a change touches only what was sent", () => {
    expect(accountPatchSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });
  it("a balance needs whole paise and a day", () => {
    expect(balanceSchema.safeParse({ balancePaise: 48235000, balanceOn: "2026-12-09" }).success).toBe(true);
    expect(balanceSchema.safeParse({ balancePaise: 100.5, balanceOn: "2026-12-09" }).success).toBe(false);
    expect(balanceSchema.safeParse({ balancePaise: 100 }).success).toBe(false);
    expect(balanceSchema.safeParse({ balancePaise: 100, balanceOn: "09-12-2026" }).success).toBe(false);
  });
});

describe("fixed deposit", () => {
  const fd = { bankName: "SBI", principalPaise: 500000_00, startDate: "2025-12-26", maturityDate: "2026-12-26" };
  it("accepts a normal FD", () => {
    expect(depositSchema.parse(fd)).toMatchObject({ ...fd, fdNo: null, rateBp: null, maturityPaise: null, attachmentIds: [] });
  });
  it("must mature after it starts", () => {
    const bad = depositSchema.safeParse({ ...fd, maturityDate: "2025-12-26" });
    expect(bad.success).toBe(false);
    expect(depositPatchSchema.safeParse({ startDate: "2026-02-01", maturityDate: "2026-01-01" }).success).toBe(false);
  });
  it("needs an amount above zero", () => {
    expect(depositSchema.safeParse({ ...fd, principalPaise: 0 }).success).toBe(false);
  });
  it("keeps the rate within reason", () => {
    expect(depositSchema.safeParse({ ...fd, rateBp: 725 }).success).toBe(true);
    expect(depositSchema.safeParse({ ...fd, rateBp: 7.25 }).success).toBe(false);
    expect(depositSchema.safeParse({ ...fd, rateBp: 9000 }).success).toBe(false);
  });
  it("a change touches only what was sent", () => {
    expect(depositPatchSchema.parse({ note: "x" })).toEqual({ note: "x" });
  });
  it("closing needs the day and what came back", () => {
    expect(depositCloseSchema.safeParse({ closedOn: "2026-12-26", closedPaise: 536470_00 }).success).toBe(true);
    expect(depositCloseSchema.safeParse({ closedOn: "2026-12-26" }).success).toBe(false);
  });
});

describe("equipment", () => {
  it("fills what was left out", () => {
    expect(assetSchema.parse({ name: "ટ્રેક્ટર" })).toMatchObject({
      quantity: 1,
      condition: "good",
      placeId: null,
      teamId: null,
      withPersonId: null,
      isActive: true,
    });
  });
  it("needs at least one piece", () => {
    expect(assetSchema.safeParse({ name: "ખુરશી", quantity: 0 }).success).toBe(false);
    expect(assetSchema.safeParse({ name: "ખુરશી", quantity: 150 }).success).toBe(true);
  });
  it("a change touches only what was sent", () => {
    expect(assetPatchSchema.parse({ condition: "repair" })).toEqual({ condition: "repair" });
  });
});

describe("who may see the trust's bank money", () => {
  const held = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)?.permissions ?? [];
  it("trustee looks, treasurer changes, others do neither", () => {
    expect(can(held("trustee"), "finance.view")).toBe(true);
    expect(can(held("trustee"), "finance.manage")).toBe(false);
    expect(can(held("treasurer"), "finance.manage")).toBe(true);
    for (const role of ["manager", "doctor", "team_lead", "event_lead", "volunteer"]) {
      expect(can(held(role), "finance.view")).toBe(false);
      expect(can(held(role), "finance.manage")).toBe(false);
    }
  });
  it("mandal leads keep the equipment list, volunteers only read it", () => {
    expect(can(held("team_lead"), "assets.manage")).toBe(true);
    expect(can(held("volunteer"), "assets.manage")).toBe(false);
  });
});
