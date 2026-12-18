import { describe, expect, it } from "vitest";
import {
  areaNumber,
  BIG_MISMATCH,
  type Corner,
  crossesItself,
  drawnVsPapers,
  fromSqm,
  inIndia,
  latinDigits,
  metresBetween,
  numberTyping,
  overUsed,
  parseArea,
  parseDecimal,
  polygonSqm,
  toSqm,
} from "../src/shared/land";
import { can, DEFAULT_ROLES } from "../src/shared/permissions";
import { aidClaimSchema, aidReceiveSchema, boundarySchema, cattleEntrySchema, landPatchSchema, landSchema, placePatchSchema, placeSchema } from "../src/shared/schemas";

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

// A square field of about 100 m by 100 m near Virdi: one degree of latitude is about 111.3 km,
// and a degree of longitude is shorter by cos(latitude).
const LAT = 21.512;
const dLat = 100 / 111_319.49;
const dLng = dLat / Math.cos((LAT * Math.PI) / 180);
const square: Corner[] = [
  [LAT, 71.618],
  [LAT, 71.618 + dLng],
  [LAT + dLat, 71.618 + dLng],
  [LAT + dLat, 71.618],
];

describe("the area of a drawn boundary", () => {
  it("measures a 100 m square as about 10,000 sq m, which is about 6.18 vigha", () => {
    const sqm = polygonSqm(square);
    expect(Math.abs(sqm - 10_000)).toBeLessThan(50);
    expect(fromSqm(sqm, "vigha")).toBeCloseTo(6.18, 1);
    expect(fromSqm(sqm, "guntha")).toBeCloseTo(98.8, 0);
  });
  it("gives the same area whichever way round and from whichever corner it was walked", () => {
    const a = polygonSqm(square);
    expect(polygonSqm([...square].reverse())).toBeCloseTo(a, 6);
    expect(polygonSqm([...square.slice(2), ...square.slice(0, 2)])).toBeCloseTo(a, 6);
  });
  it("halves for a triangle cut corner to corner, and is nothing for fewer than three corners", () => {
    expect(polygonSqm(square.slice(0, 3))).toBeCloseTo(polygonSqm(square) / 2, 0);
    expect(polygonSqm(square.slice(0, 2))).toBe(0);
    expect(polygonSqm([])).toBe(0);
  });
  it("measures the sides in metres", () => {
    expect(metresBetween(square[0]!, square[1]!)).toBeCloseTo(100, 0);
    expect(metresBetween(square[1]!, square[2]!)).toBeCloseTo(100, 0);
  });
  it("says how far the drawing is from the papers", () => {
    const papers = toSqm(1000, "vigha");
    expect(drawnVsPapers(papers, papers * 1.5)).toBeCloseTo(0.5, 6);
    expect(drawnVsPapers(papers, papers * 0.9)).toBeCloseTo(-0.1, 6);
    expect(Math.abs(drawnVsPapers(papers, papers * 0.9)!)).toBeLessThan(BIG_MISMATCH);
    expect(drawnVsPapers(papers, 0)).toBeNull();
    expect(drawnVsPapers(0, papers)).toBeNull();
  });
});

describe("a boundary that crosses itself", () => {
  const [a, b, c, d] = square as [Corner, Corner, Corner, Corner];
  it("finds a figure eight", () => {
    expect(crossesItself([a, b, d, c])).toBe(true);
    expect(crossesItself([a, c, b, d])).toBe(true);
  });
  it("lets a plain shape through, including one with a dent", () => {
    expect(crossesItself(square)).toBe(false);
    expect(crossesItself([a, b, c])).toBe(false);
    const dent: Corner = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    expect(crossesItself([a, b, c, dent, d])).toBe(false);
  });
  it("finds a corner put twice, and a corner that touches another side", () => {
    expect(crossesItself([a, b, c, b])).toBe(true);
    expect(crossesItself([a, b, c, a, d])).toBe(true);
    const onSide: Corner = [a[0], (a[1] + b[1]) / 2];
    expect(crossesItself([a, b, c, onSide])).toBe(true);
  });
});

describe("a boundary as it is saved", () => {
  it("takes three to a hundred corners inside India", () => {
    expect(boundarySchema.parse(square)).toEqual(square);
    expect(landSchema.parse(parcel).boundary).toBeNull();
    expect(landSchema.parse({ ...parcel, boundary: square }).boundary).toEqual(square);
    expect(landPatchSchema.parse({ boundary: null })).toEqual({ boundary: null });
    expect(landPatchSchema.parse({ note: "x" })).toEqual({ note: "x" });
  });
  it("turns away too few corners, too many, and corners outside India", () => {
    const err = (v: unknown) => boundarySchema.safeParse(v).error?.issues[0]?.message;
    expect(err(square.slice(0, 2))).toBe("boundary_too_few");
    // Three corners in one straight line hold no land.
    expect(err([[21.5, 71.6], [21.5, 71.601], [21.5, 71.602]])).toBe("boundary_too_small");
    // A circle of 101 corners is a fine shape, only too many of them.
    const circle = (n: number): Corner[] =>
      Array.from({ length: n }, (_, i) => [LAT + 0.001 * Math.sin((2 * Math.PI * i) / n), 71.6 + 0.001 * Math.cos((2 * Math.PI * i) / n)]);
    expect(boundarySchema.safeParse(circle(100)).success).toBe(true);
    expect(err(circle(101))).toBe("boundary_too_many");
    expect(err([[51.5, -0.12], [51.5, -0.11], [51.51, -0.11]])).toBe("boundary_outside");
    expect(err([[0, 0], [0, 1], [1, 1]])).toBe("boundary_outside");
    expect(inIndia([21.5, 71.6])).toBe(true);
    expect(inIndia([21.5, 100])).toBe(false);
  });
  it("turns away a shape that crosses itself, a wrong shape of corners, and one far too big", () => {
    const [a, b, c, d] = square as [Corner, Corner, Corner, Corner];
    expect(boundarySchema.safeParse([a, b, d, c]).error?.issues[0]?.message).toBe("boundary_crosses");
    expect(boundarySchema.safeParse([[21.5, 71.6, 3], [21.5, 71.7], [21.6, 71.7]]).success).toBe(false);
    expect(boundarySchema.safeParse([[21.5, "71.6"], [21.5, 71.7], [21.6, 71.7]]).success).toBe(false);
    // A triangle with sides of tens of kilometres is a mistake, not a field.
    expect(boundarySchema.safeParse([[21.5, 71.6], [21.5, 72.0], [21.9, 72.0]]).error?.issues[0]?.message).toBe("boundary_too_big");
  });
});
