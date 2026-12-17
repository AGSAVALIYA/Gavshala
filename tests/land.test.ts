import { describe, expect, it } from "vitest";
import { areaNumber, fromSqm, latinDigits, numberTyping, overUsed, parseArea, parseDecimal, toSqm } from "../src/shared/land";
import { can, DEFAULT_ROLES } from "../src/shared/permissions";
import { aidClaimSchema, aidReceiveSchema, cattleEntrySchema, landPatchSchema, landSchema, placePatchSchema, placeSchema } from "../src/shared/schemas";

const held = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!.permissions;
const parcel = { placeId: "p1", name: "મુખ્ય જમીન", areaValue: 1400, areaUnit: "vigha", ownership: "owned" };
const claim = { fromDate: "2026-11-01", toDate: "2026-11-30", appliedOn: "2026-12-05" };

describe("land sizes", () => {
  it("reads what was typed as hundredths", () => {
    expect(parseArea("14")).toBe(1400);
    expect(parseArea(" 12.5 ")).toBe(1250);
    expect(parseArea("0.25")).toBe(25);
    expect(areaNumber(1250)).toBe("12.5");
  });
  it("takes nothing, zero and words as no size", () => {
    for (const bad of ["", "  ", "0", "-3", "abc", "1.2.3"]) expect(parseArea(bad)).toBeNull();
  });
  it("knows a vigha is 16 guntha and an acre is 40", () => {
    expect(fromSqm(toSqm(100, "vigha"), "guntha")).toBe(16);
    expect(fromSqm(toSqm(100, "acre"), "guntha")).toBe(40);
    expect(fromSqm(toSqm(500, "acre"), "vigha")).toBe(12.5);
    expect(fromSqm(toSqm(2000, "guntha"), "vigha")).toBe(1.25);
  });
  it("adds pieces measured in different units", () => {
    const total = toSqm(1400, "vigha") + toSqm(500, "acre") + toSqm(800, "guntha");
    expect(fromSqm(total, "vigha")).toBe(27);
  });
});

describe("numbers as people type them", () => {
  it("reads Gujarati and Hindi digits", () => {
    expect(latinDigits("૧૨.૫")).toBe("12.5");
    expect(latinDigits("०९८७६")).toBe("09876");
    expect(parseArea("૧૨")).toBe(1200);
  });
  it("takes a comma as the decimal point when one or two digits follow it", () => {
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseArea("12,5")).toBe(1250);
    expect(parseArea("૦,૨૫")).toBe(25);
  });
  it("takes other commas as thousands, the Indian way too", () => {
    expect(parseDecimal("1,250")).toBe(1250);
    expect(parseDecimal("1,25,000")).toBe(125000);
    expect(parseDecimal("1,250.5")).toBe(1250.5);
  });
  it("refuses what is not one number", () => {
    for (const bad of ["12,5,3", "1.2.3", ".", "12a", "1,2345"]) expect(parseDecimal(bad), bad).toBeNull();
  });
  it("keeps only what a number box can hold while typing", () => {
    expect(numberTyping("૧૨,૫ વીઘા")).toBe("12,5");
  });
  it("a size too small for hundredths is no size", () => {
    expect(parseArea("0.001")).toBeNull();
  });
});

describe("uses of a piece of land", () => {
  const land = { areaValue: 100, areaUnit: "vigha" as const };
  it("may take all of it, also when written in guntha", () => {
    expect(overUsed(land, [{ areaValue: 1600, areaUnit: "guntha" }])).toBe(false);
    expect(overUsed(land, [{ areaValue: 50, areaUnit: "vigha" }, { areaValue: 800, areaUnit: "guntha" }])).toBe(false);
  });
  it("may not add up to more than the land", () => {
    expect(overUsed(land, [{ areaValue: 50, areaUnit: "vigha" }, { areaValue: 900, areaUnit: "guntha" }])).toBe(true);
    expect(overUsed({ areaValue: 100, areaUnit: "acre" }, [{ areaValue: 300, areaUnit: "vigha" }])).toBe(true);
  });
});

describe("a piece of land", () => {
  it("fills what was left out", () => {
    expect(landSchema.parse(parcel)).toMatchObject({ surveyNo: null, village: null, fromWhom: null, note: null, uses: [], attachmentIds: [] });
  });
  it("needs a place and a size", () => {
    expect(landSchema.safeParse({ ...parcel, placeId: "" }).error?.issues[0]?.message).toBe("place_required");
    expect(landSchema.safeParse({ ...parcel, areaValue: 0 }).error?.issues[0]?.message).toBe("area_required");
    expect(landSchema.safeParse({ ...parcel, areaUnit: "hectare" }).success).toBe(false);
  });
  it("keeps each use with its own size and unit", () => {
    const uses = [{ useId: "land_use:fodder", areaValue: 700, areaUnit: "vigha" }, { useId: "land_use:water", areaValue: 1000, areaUnit: "guntha", note: "કૂવો" }];
    expect(landSchema.parse({ ...parcel, uses }).uses).toEqual([{ ...uses[0], note: null }, uses[1]]);
    expect(landSchema.safeParse({ ...parcel, uses: [{ useId: "land_use:fodder", areaValue: 0, areaUnit: "vigha" }] }).success).toBe(false);
  });
  it("a correction that leaves things out does not touch them", () => {
    expect(landPatchSchema.parse({ note: "x" })).toEqual({ note: "x" });
  });
});

describe("a place on the map", () => {
  it("has no spot until one is set", () => {
    expect(placeSchema.parse({ nameGu: "વીરડી", nameEn: "Virdi" })).toMatchObject({ lat: null, lng: null });
  });
  it("takes a real spot and refuses one off the earth", () => {
    expect(placePatchSchema.parse({ lat: 21.512, lng: 71.618 })).toEqual({ lat: 21.512, lng: 71.618 });
    expect(placePatchSchema.safeParse({ lat: 121, lng: 71 }).success).toBe(false);
    expect(placePatchSchema.safeParse({ lat: 21, lng: 271 }).success).toBe(false);
  });
  it("a correction of the name leaves the spot alone", () => {
    expect(placePatchSchema.parse({ nameEn: "Virdi Gavshala" })).toEqual({ nameEn: "Virdi Gavshala" });
  });
});

describe("a government aid claim", () => {
  it("is for all places unless one is named", () => {
    expect(aidClaimSchema.parse(claim)).toEqual({ ...claim, placeId: null, applicationNo: null, note: null });
  });
  it("cannot end before it starts", () => {
    expect(aidClaimSchema.safeParse({ ...claim, toDate: "2026-10-31" }).error?.issues[0]?.message).toBe("bad_dates");
    expect(aidClaimSchema.safeParse({ ...claim, fromDate: "2026-11-31" }).success).toBe(false);
  });
  it("money that came needs an amount and a day", () => {
    expect(aidReceiveSchema.safeParse({ receivedPaise: 30504000, receivedOn: "2026-12-09" }).success).toBe(true);
    expect(aidReceiveSchema.safeParse({ receivedPaise: 0, receivedOn: "2026-12-09" }).success).toBe(false);
    expect(aidReceiveSchema.safeParse({ receivedPaise: 100 }).success).toBe(false);
  });
});

describe("who may do it", () => {
  it("the manager and the treasurer keep land and aid claims; volunteers and the doctor only read", () => {
    for (const p of ["land.manage", "aid.manage"] as const) {
      expect(can(held("admin"), p)).toBe(true);
      expect(can(held("manager"), p)).toBe(true);
      expect(can(held("treasurer"), p)).toBe(true);
      expect(can(held("volunteer"), p)).toBe(false);
      expect(can(held("doctor"), p)).toBe(false);
    }
  });
});

describe("a cattle entry", () => {
  it("has no photo unless one is added, and takes at most four", () => {
    const entry = { date: "2026-12-01", placeId: "p1", typeId: "cattle_type:cow", direction: "in", count: 1, reasonId: "cattle_in:brought" };
    expect(cattleEntrySchema.parse(entry).attachmentIds).toEqual([]);
    expect(cattleEntrySchema.safeParse({ ...entry, attachmentIds: ["a", "b", "c", "d", "e"] }).success).toBe(false);
  });
});
