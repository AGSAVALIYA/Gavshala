import { describe, expect, it } from "vitest";
import { aidEstimate, countMessage, dailyCounts, lowestFrom, registerDays } from "../src/shared/cattle";
import { addDays, addMonths, daysBetween, isDay, monthRange, todayIST } from "../src/shared/dates";
import { cattleEntrySchema } from "../src/shared/schemas";

describe("days in Indian time", () => {
  it("changes the day at midnight in India, not in London", () => {
    expect(todayIST(Date.parse("2026-12-10T18:29:00Z"))).toBe("2026-12-10");
    expect(todayIST(Date.parse("2026-12-10T18:30:00Z"))).toBe("2026-12-11");
  });

  it("accepts only real calendar days", () => {
    expect(isDay("2026-12-11")).toBe(true);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2026-02-29")).toBe(false);
    expect(isDay("2026-13-01")).toBe(false);
    expect(isDay("11-12-2026")).toBe(false);
  });

  it("steps over month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-02-27", "2026-03-01")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });
});

describe("day-wise cattle register", () => {
  const changes = [
    { date: "2026-12-02", typeId: "cow", delta: 3 },
    { date: "2026-12-02", typeId: "calf", delta: 1 },
    { date: "2026-12-04", typeId: "cow", delta: -1 },
  ];

  it("carries the count forward on days when nothing happened", () => {
    expect(dailyCounts({ cow: 100 }, changes, "2026-12-01", "2026-12-05")).toEqual([
      { date: "2026-12-01", counts: { cow: 100 } },
      { date: "2026-12-02", counts: { cow: 103, calf: 1 } },
      { date: "2026-12-03", counts: { cow: 103, calf: 1 } },
      { date: "2026-12-04", counts: { cow: 102, calf: 1 } },
      { date: "2026-12-05", counts: { cow: 102, calf: 1 } },
    ]);
  });

  it("gives every day its own copy of the numbers", () => {
    const days = dailyCounts({ cow: 1 }, [], "2026-12-01", "2026-12-02");
    days[0]!.counts.cow = 99;
    expect(days[1]!.counts.cow).toBe(1);
  });
});

describe("not letting the count go below zero", () => {
  const history = [
    { date: "2026-12-01", delta: 10 },
    { date: "2026-12-05", delta: -8 },
    { date: "2026-12-09", delta: 5 },
  ];

  it("looks at every later day, not only the day of the entry", () => {
    // 10 animals on the 3rd, but only 2 are left on the 5th.
    expect(lowestFrom(history, "2026-12-03")).toBe(2);
    expect(lowestFrom(history, "2026-12-05")).toBe(2);
    expect(lowestFrom(history, "2026-12-09")).toBe(7);
  });

  it("finds none before the first animals arrived", () => {
    expect(lowestFrom(history, "2026-11-30")).toBe(0);
    expect(lowestFrom([], "2026-12-01")).toBe(0);
  });

  it("counts several entries on one day together", () => {
    const sameDay = [
      { date: "2026-12-01", delta: -3 },
      { date: "2026-12-01", delta: 5 },
    ];
    expect(lowestFrom(sameDay, "2026-12-01")).toBe(2);
  });
});

describe("expected government aid", () => {
  const days = [
    { date: "2026-12-01", counts: { cow: 100, dog: 4 } },
    { date: "2026-12-02", counts: { cow: 102, dog: 4 } },
  ];

  it("multiplies eligible animal-days by the daily rate", () => {
    expect(aidEstimate(days, new Set(["cow"]), 3000, 3000)).toEqual({ animalDays: 202, amountPaise: 606000 });
  });

  it("stops at the most animals allowed per day", () => {
    expect(aidEstimate(days, new Set(["cow"]), 3000, 100).animalDays).toBe(200);
  });

  it("treats a cap of zero as no cap", () => {
    expect(aidEstimate(days, new Set(["cow", "dog"]), 100, 0).animalDays).toBe(210);
  });
});

describe("a cattle entry", () => {
  const good = { date: "2026-12-11", placeId: "p", typeId: "t", direction: "in", count: 2, reasonId: "r" };

  it("needs a whole number of animals, at least one", () => {
    expect(cattleEntrySchema.safeParse(good).success).toBe(true);
    expect(cattleEntrySchema.safeParse({ ...good, count: 0 }).success).toBe(false);
    expect(cattleEntrySchema.safeParse({ ...good, count: 1.5 }).success).toBe(false);
    expect(cattleEntrySchema.safeParse({ ...good, date: "11/12/2026" }).success).toBe(false);
  });
});

describe("the register: opening, came, left, closing", () => {
  const flows = [
    { date: "2026-12-02", typeId: "cow", in: 5, out: 2 },
    { date: "2026-12-02", typeId: "calf", in: 1, out: 0 },
    { date: "2026-12-03", typeId: "cow", in: 0, out: 4 },
  ];
  const days = registerDays({ cow: 10 }, flows, "2026-12-01", "2026-12-04");

  it("opens each day with what the day before closed with", () => {
    for (let i = 1; i < days.length; i++) expect(days[i]!.opening).toEqual(days[i - 1]!.counts);
    expect(days[0]!.opening).toEqual({ cow: 10 });
  });

  it("closes with opening + came − left for every kind", () => {
    expect(days[1]).toEqual({ date: "2026-12-02", opening: { cow: 10 }, in: { cow: 5, calf: 1 }, out: { cow: 2 }, counts: { cow: 13, calf: 1 } });
    expect(days[2]!.counts).toEqual({ cow: 9, calf: 1 });
    expect(days[3]).toEqual({ date: "2026-12-04", opening: { cow: 9, calf: 1 }, in: {}, out: {}, counts: { cow: 9, calf: 1 } });
  });

  it("gives the same closing counts as the plain day-wise count", () => {
    const changes = flows.map((f) => ({ date: f.date, typeId: f.typeId, delta: f.in - f.out }));
    expect(days.map((d) => d.counts)).toEqual(dailyCounts({ cow: 10 }, changes, "2026-12-01", "2026-12-04").map((d) => d.counts));
  });

  it("is all zero before the first entry", () => {
    expect(registerDays({}, [], "2026-01-01", "2026-01-02")).toEqual([
      { date: "2026-01-01", opening: {}, in: {}, out: {}, counts: {} },
      { date: "2026-01-02", opening: {}, in: {}, out: {}, counts: {} },
    ]);
  });
});

describe("aid only for aided kinds, up to the cap", () => {
  it("counts the cap on the aided animals of each day, not on all animals", () => {
    const days = [{ date: "2026-12-01", counts: { cow: 8, dog: 50 } }];
    expect(aidEstimate(days, new Set(["cow"]), 3000, 10)).toEqual({ animalDays: 8, amountPaise: 24000 });
    expect(aidEstimate(days, new Set(["cow", "dog"]), 3000, 10)).toEqual({ animalDays: 10, amountPaise: 30000 });
  });
});

describe("today's count on WhatsApp", () => {
  const places = [
    { id: "v", name: "વીરડી" },
    { id: "n", name: "નંદીશાળા" },
    { id: "x", name: "ખાલી" },
  ];
  const types = [
    { id: "cow", name: "ગાય" },
    { id: "bull", name: "નંદી" },
  ];
  const rows = [
    { placeId: "v", typeId: "bull", count: 2 },
    { placeId: "v", typeId: "cow", count: 180 },
    { placeId: "n", typeId: "bull", count: 38 },
  ];

  it("has one line per place with animals, kinds in list order, and a total that adds up", () => {
    expect(countMessage({ title: "આજે", places, types, rows, totalLabel: "કુલ" })).toBe(
      ["આજે", "વીરડી: 182 (ગાય 180, નંદી 2)", "નંદીશાળા: 38 (નંદી 38)", "કુલ: 220"].join("\n"),
    );
  });

  it("says zero when there are no animals", () => {
    expect(countMessage({ title: "T", places, types, rows: [], totalLabel: "Total" })).toBe("T\nTotal: 0");
  });
});
