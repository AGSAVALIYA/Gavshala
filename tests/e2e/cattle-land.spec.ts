import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { addDays, addMonths, monthRange } from "../../src/shared/dates";
import { formatRupees } from "../../src/shared/money";
import { type Api, apiAs, login, today, watchErrors } from "./helpers";

// The cattle register, government aid claims, land and the map.
// The test makes its own two places and its own kinds of animals, so its register is exact whatever
// other tests do; totals shared with others are compared as before/after differences. At the end its
// entries are cancelled, its claims refused and its places and kinds switched off again.

test.describe.configure({ mode: "serial" });

/** The Gujarati words of the screens this test presses and reads (from src/client/i18n/gu.ts). */
const gu = {
  "aid": {
    "add": "નવી અરજી નોંધો",
    "applicationNo": "અરજી નંબર (હોય તો)",
    "changed": "આ અરજી નોંધાયા પછી આ સમયની પશુ ગણતરી બદલાઈ છે. હવે {{days}} પશુ-દિવસ ({{amount}}) થાય છે. અરજીમાં તેના પોતાના આંકડા રહે છે.",
    "receive": "પૈસા આવ્યા",
    "receiveConfirm": "હા, પૈસા આવ્યા",
    "receivedAmount": "કેટલા રૂપિયા આવ્યા (₹)",
    "rejectWhy": "કારણ",
    "short": "ઓછા આવ્યા",
    "status": {
      "applied": "પૈસા આવવાના બાકી"
    },
    "threeMonths": "3 મહિના",
    "undoConfirm": "હા, પાછું કરો",
    "undoReceived": "પૈસા આવ્યા નથી / ભૂલથી નોંધાયું",
    "waitingList": "પૈસા આવવાના બાકી"
  },
  "app": {
    "org": "સીતારામ ગૌશાળા"
  },
  "cattle": {
    "animalDays": "પશુ-દિવસ",
    "cancelConfirm": "હા, રદ કરો",
    "cancelDone": "નોંધ રદ થઈ",
    "cancelEntry": "આ નોંધ રદ કરો",
    "cancelWhy": "રદ કરવાનું કારણ લખો",
    "closing": "અંતે",
    "count": "કેટલા",
    "download": "Excel ફાઈલ",
    "in": "પશુ આવ્યા",
    "move": "એક જગ્યાએથી બીજી જગ્યાએ",
    "noAnimalsMonth": "આ મહિના માટે રજિસ્ટરમાં કોઈ પશુ નથી.",
    "note": "નોંધ (જરૂર હોય તો)",
    "out": "પશુ ગયા",
    "share": "આજની ગણતરી WhatsApp પર મોકલો",
    "total": "કુલ પશુ"
  },
  "common": {
    "edit": "સુધારો",
    "otherDay": "બીજી તારીખ",
    "prevMonth": "આગલો મહિનો",
    "save": "સાચવો",
    "saved": "સચવાઈ ગયું",
    "showMoreAll": "વધુ બતાવો",
    "yesterday": "ગઈકાલે"
  },
  "errors": {
    "land_overused": "ઉપયોગનો સરવાળો જમીનના માપ કરતાં વધારે છે. માપ ફરી તપાસો.",
    "reason_required": "કારણ જરૂરી છે."
  },
  "land": {
    "active": "આ જમીન હજી ગૌશાળા પાસે છે",
    "add": "જમીન ઉમેરો",
    "addUse": "ઉપયોગ ઉમેરો",
    "area": "માપ",
    "clearPosition": "જગ્યા કાઢી નાખો",
    "gpsOff": "ફોનની જગ્યા (Location) મળી નથી. ફોનમાં Location ચાલુ કરો, અથવા નકશા પર જગ્યાને અડો.",
    "iAmHere": "અત્યારે જ્યાં છું તે જગ્યા લો",
    "inactiveTag": "હવે ગૌશાળા પાસે નથી",
    "mapFailed": "નકશો ખૂલ્યો નહીં (ઇન્ટરનેટ નથી?). આ પાનાનું બાકીનું બધું ચાલે છે.",
    "name": "જમીનનું નામ",
    "noPositionYet": "હજી જગ્યા મૂકાઈ નથી.",
    "notOnMap": "હજી નકશા પર નથી: {{names}}",
    "overUsed": "ઉપયોગનો સરવાળો જમીનના માપ કરતાં વધારે છે. ફરી તપાસો.",
    "tilesFailed": "નકશાનાં ચિત્રો આવ્યાં નહીં. સ્થળની નિશાની દેખાય છે.",
    "units": {
      "vigha": "વીઘા"
    }
  }
} as const;

const tag = Date.now().toString(36).slice(-5);
const thisMonth = () => today().slice(0, 7);
/** "YYYY-MM" n months back, and a day in it. */
const M = (n: number) => addMonths(thisMonth(), -n);
const on = (n: number, day: number) => `${M(n)}-${String(day).padStart(2, "0")}`;

type Entry = {
  id: string;
  date: string;
  placeId: string;
  typeId: string;
  sign: 1 | -1;
  count: number;
  transferId: string | null;
  otherPlaceId: string | null;
  otherEntryId: string | null;
  cancelledAt: number | null;
  canCancel: boolean;
  attachmentIds: string[];
};
type Day = { date: string; opening: Rec; in: Rec; out: Rec; counts: Rec };
type Rec = Record<string, number>;

let admin: Api, manager: Api, doctor: Api, volunteer: Api, treasurer: Api, trustee: Api;
const name = { P: `ઈટુઈ જગ્યા ${tag}`, P2: `ઈટુઈ બીજી ${tag}`, TA: `ઈટુઈ ગાય ${tag}`, TN: `ઈટુઈ શ્વાન ${tag}` };
const id = { P: "", P2: "", P3: "", TA: "", TN: "", TX: "" };
const claims: string[] = [];
const parcels: string[] = [];

// ---- Working things out again from the entries alone

async function entriesOf(api: Api, placeId?: string): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let offset = 0; ; offset += 100) {
    const r = await api.get(`/cattle/entries?limit=100&offset=${offset}${placeId ? `&placeId=${placeId}` : ""}`);
    expect(r.status).toBe(200);
    out.push(...r.body);
    if (r.body.length < 100) return out;
  }
}

/** The register from a list of entries: every day's opening, came, left and closing by kind. */
function registerFrom(entries: Entry[], from: string, to: string, allPlaces: boolean): Day[] {
  const live = entries.filter((e) => !e.cancelledAt);
  const running: Rec = {};
  for (const e of live) if (e.date < from) running[e.typeId] = (running[e.typeId] ?? 0) + e.sign * e.count;
  const days: Day[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const opening = { ...running };
    const inn: Rec = {};
    const out: Rec = {};
    for (const e of live.filter((x) => x.date === d)) {
      running[e.typeId] = (running[e.typeId] ?? 0) + e.sign * e.count;
      // For all places together a move between places is neither came nor left.
      if (allPlaces && e.transferId) continue;
      const box = e.sign === 1 ? inn : out;
      box[e.typeId] = (box[e.typeId] ?? 0) + e.count;
    }
    days.push({ date: d, opening, in: inn, out, counts: { ...running } });
  }
  return days;
}

const clean = (r: Rec) => Object.fromEntries(Object.entries(r).filter(([, n]) => n !== 0));
const cleanDays = (days: Day[]) =>
  days.map((d) => ({ date: d.date, opening: clean(d.opening), in: clean(d.in), out: clean(d.out), counts: clean(d.counts) }));

async function aidRule() {
  const [settings, lists] = await Promise.all([admin.get("/settings"), admin.get("/lists")]);
  const aided = new Set<string>(lists.body.filter((i: any) => i.list === "cattle_type" && i.aid).map((i: any) => i.id));
  return { rate: settings.body.aidRatePaise as number, max: settings.body.aidMaxAnimals as number, aided };
}

function aidFrom(days: Day[], rule: { rate: number; max: number; aided: Set<string> }) {
  let animalDays = 0;
  for (const d of days) {
    const n = Object.entries(d.counts).reduce((s, [k, v]) => s + (rule.aided.has(k) ? v : 0), 0);
    animalDays += rule.max > 0 ? Math.min(n, rule.max) : n;
  }
  return { animalDays, expectedPaise: animalDays * rule.rate };
}

const register = (placeId: string | null, from: string, to: string) =>
  admin.get(`/cattle/daily?from=${from}&to=${to}${placeId ? `&placeId=${placeId}` : ""}`);

const entry = (api: Api, date: string, placeId: string, typeId: string, direction: "in" | "out", count: number, reason: string, more = {}) =>
  api.post("/cattle/entries", { date, placeId, typeId, direction, count, reasonId: `cattle_${direction}:${reason}`, ...more });

async function countAt(placeId: string, typeId: string) {
  const s = await admin.get("/cattle/summary");
  return s.body.rows.find((r: any) => r.placeId === placeId && r.typeId === typeId)?.count ?? 0;
}

const radio = (page: Page, label: string) => page.getByRole("radio", { name: label, exact: true });

test.beforeAll(async () => {
  [admin, manager, doctor, volunteer, treasurer, trustee] = await Promise.all([
    apiAs("admin"),
    apiAs("manager"),
    apiAs("doctor"),
    apiAs("volunteer"),
    apiAs("treasurer"),
    apiAs("trustee"),
  ]);
});

test.afterAll(async () => {
  for (const api of [admin, manager, doctor, volunteer, treasurer, trustee]) await api?.dispose();
});

test("set up: two places and kinds of animals of this test's own", async () => {
  for (const [key, gu_, en] of [
    ["P", name.P, `E2E place ${tag}`],
    ["P2", name.P2, `E2E second ${tag}`],
    ["P3", `ઈટુઈ બંધ ${tag}`, `E2E closed ${tag}`],
  ] as const) {
    const r = await admin.post("/places", { nameGu: gu_, nameEn: en });
    expect(r.status).toBe(201);
    id[key] = r.body.id;
  }
  // P3 is a place no longer in use.
  expect((await admin.patch(`/places/${id.P3}`, { isActive: false })).status).toBe(200);
  for (const [key, gu_, aid] of [
    ["TA", name.TA, true],
    ["TN", name.TN, false],
    ["TX", `ઈટુઈ જૂનો ${tag}`, true],
  ] as const) {
    const r = await admin.post("/lists", { list: "cattle_type", nameGu: gu_, nameEn: `E2E ${key} ${tag}`, aid });
    expect(r.status).toBe(201);
    id[key] = r.body.id;
  }
});

test("cattle: who may record, which days, and the count never below zero", async () => {
  // Volunteers read the count but do not record.
  expect((await volunteer.get("/cattle/summary")).status).toBe(200);
  expect((await entry(volunteer, today(), id.P, id.TA, "in", 1, "brought")).status).toBe(403);

  // Days: not after today, not more than a year back; counts from 1 to 5000.
  expect((await entry(manager, addDays(today(), 1), id.P, id.TA, "in", 1, "brought")).body.error).toBe("date_in_future");
  expect((await entry(manager, addDays(today(), -400), id.P, id.TA, "in", 1, "brought")).body.error).toBe("date_too_old");
  expect((await entry(manager, today(), id.P, id.TA, "in", 0, "brought")).body.error).toBe("count_required");
  expect((await entry(manager, today(), id.P, id.TA, "in", 5001, "brought")).body.error).toBe("count_too_big");
  // Moves have their own action that writes both places.
  expect((await entry(manager, today(), id.P, id.TA, "in", 1, "transfer")).status).toBe(400);
  // No new animals at a place no longer in use.
  expect((await entry(manager, today(), id.P3, id.TA, "in", 1, "brought")).body.error).toBe("place_inactive");

  // The register of this test: P has TA (aided) and TN (not aided).
  const made = [
    await entry(manager, on(6, 1), id.P, id.TA, "in", 20, "opening"),
    await entry(manager, on(6, 1), id.P, id.TN, "in", 5, "opening"),
    await entry(manager, on(6, 10), id.P, id.TA, "out", 3, "death", { note: "ઘરડી" }),
    await entry(manager, on(6, 15), id.P, id.TA, "in", 2, "brought"),
    await entry(manager, on(5, 5), id.P, id.TA, "out", 4, "given"),
    await entry(manager, on(4, 20), id.P, id.TA, "in", 1, "birth"),
  ];
  for (const r of made) expect(r.status).toBe(201);
  const move = await manager.post("/cattle/moves", { date: on(5, 10), fromPlaceId: id.P, toPlaceId: id.P2, typeId: id.TA, count: 2 });
  expect(move.status).toBe(201);
  // TA at P: 20 → 17 (M6-10) → 19 (M6-15) → 15 (M5-05) → 13 (M5-10, moved) → 14 (M4-20).

  // Moves: not to the same place, not to a place no longer in use.
  const moveTo = (to: string) => manager.post("/cattle/moves", { date: today(), fromPlaceId: id.P, toPlaceId: to, typeId: id.TA, count: 1 });
  expect((await moveTo(id.P)).body.error).toBe("same_place");
  expect((await moveTo(id.P3)).body.error).toBe("place_inactive");

  // Taking out more than were there on that day or any later day is refused, with how many could go.
  const tooMany = await entry(manager, on(6, 12), id.P, id.TA, "out", 16, "death");
  expect(tooMany.status).toBe(400);
  expect(tooMany.body).toEqual({ error: "not_enough_animals", have: 13 });
  expect((await manager.get(`/cattle/available?placeId=${id.P}&typeId=${id.TA}&date=${on(6, 12)}`)).body).toEqual({ have: 13 });

  // Today there are many, but an earlier day would go below zero: still refused.
  const fifty = await entry(manager, today(), id.P, id.TA, "in", 50, "brought");
  expect(fifty.status).toBe(201);
  expect((await manager.get(`/cattle/available?placeId=${id.P}&typeId=${id.TA}&date=${today()}`)).body).toEqual({ have: 64 });
  const early = await entry(manager, on(6, 5), id.P, id.TA, "out", 20, "death");
  expect(early.body).toEqual({ error: "not_enough_animals", have: 13 });
  expect((await manager.post(`/cattle/entries/${fifty.body.id}/cancel`, { reason: "ભૂલ" })).status).toBe(200);

  // Cancelling an old "came" that later days depend on is refused too.
  const opening = await manager.post(`/cattle/entries/${made[0]!.body.id}/cancel`, { reason: "ભૂલ" });
  expect(opening.body.error).toBe("not_enough_animals");
  // A cancel needs a reason.
  expect((await manager.post(`/cattle/entries/${made[1]!.body.id}/cancel`, { reason: " " })).status).toBe(400);

  // A kind hidden from the list takes no new animals, but the ones there can still leave.
  expect((await entry(manager, today(), id.P, id.TX, "in", 3, "brought")).status).toBe(201);
  expect((await admin.patch(`/lists/${id.TX}`, { isActive: false })).status).toBe(200);
  expect((await entry(manager, today(), id.P, id.TX, "in", 1, "brought")).body.error).toBe("type_inactive");
  expect((await entry(manager, today(), id.P, id.TX, "out", 3, "given")).status).toBe(201);
  expect(await countAt(id.P, id.TX)).toBe(0);

  // A photo goes with an entry and every member may see it.
  const cow = readFileSync("scripts/demo-cow.jpg");
  const file = await manager.upload(cow);
  expect(file.status).toBe(201);
  const withPhoto = await entry(manager, today(), id.P2, id.TN, "in", 1, "brought", { attachmentIds: [file.body.id] });
  expect(withPhoto.status).toBe(201);
  expect((await volunteer.get(`/cattle/entries/${withPhoto.body.id}`)).body.attachmentIds).toEqual([file.body.id]);
  expect((await volunteer.get(`/files/${file.body.id}`)).status).toBe(200);
  expect((await manager.post(`/cattle/entries/${withPhoto.body.id}/cancel`, { reason: "ખોટી જગ્યા" })).status).toBe(200);
});

test("cattle: cancelling, own entries only on the same day, and moves cancelled as a whole", async () => {
  const [moveOut] = (await entriesOf(admin, id.P)).filter((e) => e.transferId && !e.cancelledAt);
  expect(moveOut?.sign).toBe(-1);
  expect(moveOut?.otherPlaceId).toBe(id.P2);
  const moveIn = (await admin.get(`/cattle/entries/${moveOut!.otherEntryId}`)).body as Entry;
  expect(moveIn).toMatchObject({ placeId: id.P2, sign: 1, count: 2, otherPlaceId: id.P, transferId: moveOut!.transferId });

  // The doctor takes one of the two moved animals out at P2 today.
  const out = await entry(doctor, today(), id.P2, id.TA, "out", 1, "death");
  expect(out.status).toBe(201);
  // Cancelling the move now would leave P2 below zero.
  expect((await manager.post(`/cattle/entries/${moveIn.id}/cancel`, { reason: "ભૂલ" })).body.error).toBe("not_enough_animals");

  // Who may cancel: the person who made it (same day) or the manager; not a volunteer, not someone else.
  const managers = (await entriesOf(admin, id.P)).find((e) => !e.cancelledAt && e.sign === 1 && !e.transferId)!;
  expect((await doctor.get(`/cattle/entries/${managers.id}`)).body.canCancel).toBe(false);
  expect((await doctor.post(`/cattle/entries/${managers.id}/cancel`, { reason: "x" })).status).toBe(403);
  expect((await volunteer.post(`/cattle/entries/${out.body.id}/cancel`, { reason: "x" })).status).toBe(403);
  expect((await doctor.get(`/cattle/entries/${out.body.id}`)).body.canCancel).toBe(true);
  expect((await doctor.post(`/cattle/entries/${out.body.id}/cancel`, { reason: "ખોટી નોંધ" })).status).toBe(200);
  expect((await doctor.post(`/cattle/entries/${out.body.id}/cancel`, { reason: "ફરી" })).body.error).toBe("already_cancelled");

  // Cancelling one half of a move cancels both.
  expect((await manager.post(`/cattle/entries/${moveIn.id}/cancel`, { reason: "તારીખ ખોટી" })).status).toBe(200);
  expect((await admin.get(`/cattle/entries/${moveOut!.id}`)).body.cancelledAt).not.toBeNull();
  expect(await countAt(id.P2, id.TA)).toBe(0);
  // The cancel is in the history of the move's first half.
  const history = await admin.get(`/audit?entity=cattle_entry&entityId=${moveOut!.id}`);
  expect(history.body.map((h: any) => h.action).sort()).toEqual(["cancel", "create"]);

  // Entered again the right way.
  const again = await manager.post("/cattle/moves", { date: on(5, 10), fromPlaceId: id.P, toPlaceId: id.P2, typeId: id.TA, count: 2, note: "મોટા થયા" });
  expect(again.status).toBe(201);
  expect(await countAt(id.P, id.TA)).toBe(14);
  expect(await countAt(id.P, id.TN)).toBe(5);
  expect(await countAt(id.P2, id.TA)).toBe(2);

  // The list comes a page at a time, newest first, with no entry twice.
  const first = await admin.get("/cattle/entries?limit=5&offset=0");
  const second = await admin.get("/cattle/entries?limit=5&offset=5");
  expect(first.body).toHaveLength(5);
  const ids = [...first.body, ...second.body].map((e: Entry) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
  const dates = [...first.body, ...second.body].map((e: Entry) => e.date);
  expect([...dates].sort().reverse()).toEqual(dates);
});

test("register: every day's numbers agree with the entries, also before the first entry and this month", async () => {
  const mine = await entriesOf(admin, id.P);
  for (const n of [6, 5, 4]) {
    const { from, to } = monthRange(M(n));
    const r = await register(id.P, from, to);
    expect(r.status).toBe(200);
    expect(cleanDays(r.body.days)).toEqual(cleanDays(registerFrom(mine, from, to, false)));
    // Each day opens with what the day before closed with.
    for (let i = 1; i < r.body.days.length; i++) expect(clean(r.body.days[i].opening)).toEqual(clean(r.body.days[i - 1].counts));
  }
  const m6 = (await register(id.P, on(6, 1), monthRange(M(6)).to)).body.days as Day[];
  expect(m6[9]).toMatchObject({ opening: { [id.TA]: 20 }, out: { [id.TA]: 3 }, counts: { [id.TA]: 17 } });

  // A month before anything was entered here: all days, all zero.
  const before = await register(id.P, monthRange(M(7)).from, monthRange(M(7)).to);
  expect(before.body.days.length).toBe(Number(monthRange(M(7)).to.slice(8)));
  expect(before.body.days.every((d: Day) => !Object.keys(clean(d.counts)).length)).toBe(true);
  expect(before.body.aid.expectedPaise).toBe(0);

  // Days after today cannot be asked for in vain: the screen asks up to today.
  const now = await register(id.P, monthRange(thisMonth()).from, today());
  expect(now.body.days.at(-1).date).toBe(today());

  // All places together: a move is neither came nor left, but the counts add up.
  const everything = await entriesOf(admin);
  const { from, to } = monthRange(M(5));
  const all = await register(null, from, to);
  expect(cleanDays(all.body.days)).toEqual(cleanDays(registerFrom(everything, from, to, true)));
  expect(all.body.days.find((d: Day) => d.date === on(5, 10)).in[id.TA]).toBeUndefined();

  // The aid estimate: only aided kinds (TA, not TN), day by day.
  const rule = await aidRule();
  expect(rule.aided.has(id.TA) && !rule.aided.has(id.TN)).toBe(true);
  const m6range = monthRange(M(6));
  const own = aidFrom(registerFrom(mine, m6range.from, m6range.to, false), rule);
  const shown = (await register(id.P, m6range.from, m6range.to)).body.aid;
  expect({ animalDays: shown.animalDays, expectedPaise: shown.expectedPaise }).toEqual(own);
  const expected = await volunteer.get(`/aid/expected?from=${m6range.from}&to=${m6range.to}&placeId=${id.P}`);
  expect(expected.body).toEqual({ ...own, ratePaise: rule.rate });

  // With a cap of 15 animals a day, days with more count as 15 (and the cap is put back after).
  const settings = (await admin.get("/settings")).body;
  try {
    expect((await admin.put("/settings", { aidMaxAnimals: 15 })).status).toBe(200);
    const capped = aidFrom(registerFrom(mine, m6range.from, m6range.to, false), { ...rule, max: 15 });
    expect(capped.animalDays).toBeLessThan(own.animalDays);
    expect((await admin.get(`/aid/expected?from=${m6range.from}&to=${m6range.to}&placeId=${id.P}`)).body.animalDays).toBe(capped.animalDays);
  } finally {
    expect((await admin.put("/settings", { aidMaxAnimals: settings.aidMaxAnimals })).status).toBe(200);
  }
});

test("aid claims: finished whole months, no day twice, money came, refused and undone", async () => {
  const m6 = monthRange(M(6));
  const m7 = monthRange(M(7));
  const claim = (api: Api, placeId: string | null, from: string, to: string, more = {}) =>
    api.post("/aid", { placeId, fromDate: from, toDate: to, appliedOn: today(), ...more });

  // Volunteers read, they do not claim.
  expect((await volunteer.get("/aid")).status).toBe(200);
  expect((await claim(volunteer, id.P, m6.from, m6.to)).status).toBe(403);

  // Only whole months that are over, applied for after they ended.
  expect((await claim(treasurer, id.P, monthRange(thisMonth()).from, monthRange(thisMonth()).to)).body.error).toBe("aid_not_finished");
  expect((await claim(treasurer, id.P, m6.from, addDays(m6.to, -1))).body.error).toBe("aid_whole_months");
  expect((await claim(treasurer, id.P, addDays(m6.from, 1), m6.to)).body.error).toBe("aid_whole_months");
  expect((await claim(treasurer, id.P, m6.from, m6.to, { appliedOn: m6.to })).body.error).toBe("aid_applied_early");

  // A claim keeps the numbers of the register.
  const made = await claim(treasurer, id.P, m6.from, m6.to, { applicationNo: `E2E/${tag}` });
  expect(made.status).toBe(201);
  claims.push(made.body.id);
  const own = aidFrom(registerFrom(await entriesOf(admin, id.P), m6.from, m6.to, false), await aidRule());
  expect({ animalDays: made.body.animalDays, expectedPaise: made.body.expectedPaise }).toEqual(own);
  const stored = (await volunteer.get("/aid")).body.find((c: any) => c.id === made.body.id);
  expect(stored).toMatchObject({ ...own, status: "applied", placeId: id.P, applicationNo: `E2E/${tag}` });

  // The same days twice: not for the place, not for all places.
  expect((await claim(treasurer, id.P, m6.from, m6.to)).body.error).toBe("aid_overlap");
  expect((await claim(treasurer, null, m6.from, m6.to)).body.error).toBe("aid_overlap");
  // The other place is free for the same month.
  const other = await claim(treasurer, id.P2, m6.from, m6.to);
  expect(other.status).toBe(201);
  claims.push(other.body.id);

  // A claim for all places covers each place; once refused, it holds nothing.
  const allPlaces = await claim(treasurer, null, m7.from, m7.to);
  expect(allPlaces.status).toBe(201);
  claims.push(allPlaces.body.id);
  expect((await claim(treasurer, id.P, m7.from, m7.to)).body.error).toBe("aid_overlap");
  expect((await treasurer.post(`/aid/${allPlaces.body.id}/reject`, { reason: "" })).status).toBe(400);
  expect((await treasurer.post(`/aid/${allPlaces.body.id}/reject`, { reason: "નામંજૂર" })).status).toBe(200);
  const placeM7 = await claim(treasurer, id.P, m7.from, m7.to);
  expect(placeM7.status).toBe(201);
  claims.push(placeM7.body.id);
  // Now its days are taken again, so the refusal cannot be undone.
  expect((await treasurer.post(`/aid/${allPlaces.body.id}/undo`, { reason: "ભૂલ" })).body.error).toBe("aid_overlap");
  // A refused claim cannot receive money either.
  expect((await treasurer.post(`/aid/${allPlaces.body.id}/receive`, { receivedPaise: 100, receivedOn: today() })).body.error).toBe("aid_closed");

  // Money came, less than expected; not before the claim was made.
  const c = made.body.id;
  const less = Math.max(1, made.body.expectedPaise - 50_00);
  expect((await treasurer.post(`/aid/${c}/receive`, { receivedPaise: less, receivedOn: addDays(today(), -1) })).body.error).toBe("aid_received_early");
  expect((await treasurer.post(`/aid/${c}/receive`, { receivedPaise: less, receivedOn: today() })).status).toBe(200);
  expect((await volunteer.post(`/aid/${c}/undo`, { reason: "x" })).status).toBe(403);
  // A claim whose money was entered is not refused straight away: first the money is taken back.
  expect((await treasurer.post(`/aid/${c}/reject`, { reason: "x" })).body.error).toBe("aid_closed");
  expect((await treasurer.post(`/aid/${c}/undo`, { reason: "રકમ ખોટી લખાઈ" })).status).toBe(200);
  expect((await admin.get("/aid")).body.find((x: any) => x.id === c)).toMatchObject({ status: "applied", receivedPaise: null, receivedOn: null });
  // More than expected may come too.
  expect((await treasurer.post(`/aid/${c}/receive`, { receivedPaise: made.body.expectedPaise + 100_00, receivedOn: today() })).status).toBe(200);
  expect((await treasurer.post(`/aid/${c}/undo`, { reason: "ફરી તપાસવું" })).status).toBe(200);

  // The history says it in words: who did what, with the reason.
  const history = (await admin.get(`/audit?entity=aid_claim&entityId=${c}`)).body;
  expect(history.length).toBe(5);
  expect(history.some((h: any) => h.after?.cancelReason === "રકમ ખોટી લખાઈ" && h.after?.status === "applied")).toBe(true);

  // A cattle entry corrected later does not change the claim; the register does change.
  const late = await entry(manager, on(6, 20), id.P, id.TA, "in", 1, "recount");
  expect(late.status).toBe(201);
  const now = (await admin.get(`/aid/expected?from=${m6.from}&to=${m6.to}&placeId=${id.P}`)).body;
  expect(now.animalDays).toBeGreaterThan(made.body.animalDays);
  expect((await admin.get("/aid")).body.find((x: any) => x.id === c).animalDays).toBe(made.body.animalDays);
});

test("land: sizes, uses that fit, papers only for those who may see them", async () => {
  const base = { placeId: id.P, name: `ઈટુઈ ખેતર ${tag}`, areaValue: 100, areaUnit: "vigha", ownership: "owned" };
  expect((await volunteer.post("/land", base)).status).toBe(403);
  // 1 vigha = 16 guntha: 16 guntha of use fits, 17 does not.
  expect((await manager.post("/land", { ...base, uses: [{ useId: "land_use:fodder", areaValue: 1700, areaUnit: "guntha" }] })).body.error).toBe(
    "land_overused",
  );
  expect((await manager.post("/land", { ...base, placeId: id.P3 })).body.error).toBe("place_inactive");

  const paper = await manager.upload(readFileSync("scripts/demo-paper.jpg"));
  const made = await manager.post("/land", {
    ...base,
    uses: [{ useId: "land_use:fodder", areaValue: 1600, areaUnit: "guntha" }],
    attachmentIds: [paper.body.id],
  });
  expect(made.status).toBe(201);
  parcels.push(made.body.id);

  // Everyone reads the land; the papers are for those who keep it and the trustees.
  const seen = (await volunteer.get("/land")).body.find((p: any) => p.id === made.body.id);
  expect(seen).toMatchObject({ attachmentIds: [], paperCount: 1 });
  expect((await volunteer.get(`/files/${paper.body.id}`)).status).toBe(403);
  expect((await doctor.get(`/files/${paper.body.id}`)).status).toBe(403);
  expect((await trustee.get(`/files/${paper.body.id}`)).status).toBe(200);
  expect((await manager.get("/land")).body.find((p: any) => p.id === made.body.id).attachmentIds).toEqual([paper.body.id]);

  // A correction must still fit; switching the land off keeps it, greyed, out of the totals.
  expect((await manager.patch(`/land/${made.body.id}`, { areaValue: 50 })).body.error).toBe("land_overused");
  expect((await manager.patch(`/land/${made.body.id}`, { areaValue: 200, areaUnit: "acre" })).status).toBe(200);
  expect((await manager.patch(`/land/${made.body.id}`, { isActive: false })).status).toBe(200);
  expect((await volunteer.get("/land")).body.find((p: any) => p.id === made.body.id).isActive).toBe(false);
});

// ---- The screens

test("screen: the doctor enters animals that came, with Gujarati digits, and animals that left on an earlier day", async ({ page }) => {
  const errors = watchErrors(page);
  const before = await countAt(id.P, id.TA);
  await login(page, "doctor");
  await page.goto("/cattle");
  await page.getByRole("link", { name: gu.cattle.in }).click();
  await radio(page, name.P).click();
  await radio(page, name.TA).click();
  await radio(page, gu.common.yesterday).click();
  // A Gujarati keyboard types ૩ for 3.
  await page.getByRole("textbox", { name: gu.cattle.count }).fill("૩");
  await expect(page.getByRole("textbox", { name: gu.cattle.count })).toHaveValue("3");
  await radio(page, "જન્મ").click();
  await page.getByLabel(gu.cattle.note).fill("ત્રણ વાછરડાં");
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page.getByRole("status")).toContainText(gu.common.saved);
  await expect(page).toHaveURL(/\/cattle$/);
  expect(await countAt(id.P, id.TA)).toBe(before + 3);
  await expect(page.getByTestId(`place-${id.P}`)).toContainText(String(before + 3));

  // Animals that left, on a day six months back: the screen says how many can go that day.
  await page.getByRole("link", { name: gu.cattle.out }).click();
  await radio(page, name.P).click();
  await radio(page, name.TA).click();
  await radio(page, gu.common.otherDay).click();
  await page.locator('input[type="date"]').fill(on(6, 12));
  const most = (await doctor.get(`/cattle/available?placeId=${id.P}&typeId=${id.TA}&date=${on(6, 12)}`)).body.have;
  await expect(page.getByTestId("can-leave")).toContainText(String(most));
  await page.getByRole("textbox", { name: gu.cattle.count }).fill(String(most + 1));
  await expect(page.getByRole("button", { name: gu.common.save })).toBeDisabled();
  await page.getByRole("textbox", { name: gu.cattle.count }).fill("2");
  await radio(page, "મૃત્યુ").click();
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page).toHaveURL(/\/cattle$/);
  expect(await countAt(id.P, id.TA)).toBe(before + 1);
  expect(errors).toEqual([]);
});

test("screen: the manager reads an entry, cancels one with a reason, sees a move and pages the list", async ({ page }) => {
  const errors = watchErrors(page);
  const mine = await entriesOf(admin, id.P);
  const doctors = mine.find((e) => !e.cancelledAt && e.sign === -1 && e.date === on(6, 12))!;
  const move = mine.find((e) => !e.cancelledAt && e.transferId)!;
  await login(page, "manager");

  await page.goto(`/cattle/entries/${move.id}`);
  await expect(page.locator("main")).toContainText(name.P);
  await expect(page.locator("main")).toContainText(name.P2);
  await expect(page.locator("main")).toContainText(gu.cattle.move);

  await page.goto(`/cattle/entries/${doctors.id}`);
  await page.getByRole("button", { name: gu.cattle.cancelEntry }).click();
  await page.getByRole("button", { name: gu.cattle.cancelConfirm }).click();
  await expect(page.locator("main")).toContainText(gu.errors.reason_required);
  await page.getByLabel(gu.cattle.cancelWhy).fill("ખોટી તારીખ");
  await page.getByRole("button", { name: gu.cattle.cancelConfirm }).click();
  await expect(page.getByRole("status")).toContainText(gu.cattle.cancelDone);
  await expect(page.locator("main")).toContainText("ખોટી તારીખ");
  expect((await admin.get(`/cattle/entries/${doctors.id}`)).body.cancelledAt).not.toBeNull();

  // All entries: 30 at a time; "show more" adds the next page.
  await page.goto("/cattle/entries");
  const rows = page.locator('main a[href^="/cattle/entries/"]');
  await expect(rows).toHaveCount(30);
  await page.getByRole("button", { name: gu.common.showMoreAll }).click();
  await expect.poll(() => rows.count()).toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test("screen: the day-wise register shows opening, came, left, closing, the aid and an Excel file", async ({ page }) => {
  const errors = watchErrors(page);
  const m6 = monthRange(M(6));
  const api = (await register(id.P, m6.from, m6.to)).body;
  const days = api.days as Day[];
  await login(page, "manager");
  await page.goto("/cattle/report");
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: gu.common.prevMonth }).click();
  await radio(page, name.P).click();
  await radio(page, name.TA).click();
  const row = page.locator(`tr[data-day="${on(6, 10)}"]`);
  await expect(row.locator("td")).toHaveText(["20", "–", "−3", "17"]);
  const sum = days.reduce((s, d) => s + (d.counts[id.TA] ?? 0), 0);
  await expect(page.getByTestId("register-animal-days")).toContainText(new Intl.NumberFormat("en-IN").format(sum));
  await expect(page.getByTestId("register-aid")).toContainText(formatRupees(api.aid.expectedPaise));

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: gu.cattle.download }).click()]);
  const csv = readFileSync((await download.path())!, "utf8").replace(/^\uFEFF/, "");
  // Every cell is quoted, so a comma inside a cell is not a new column.
  const lines = csv.split("\r\n").map((l) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replace(/""/g, '"')));
  expect(lines[0]![0]).toContain(name.P);
  expect(lines[1]).toContain(`${name.TA}: ${gu.cattle.closing}`);
  const col = lines[1]!.indexOf(`${name.TA}: ${gu.cattle.closing}`);
  const day10 = lines.find((l) => l[0] === on(6, 10))!;
  expect(day10[col]).toBe("17");
  expect(lines.find((l) => l[0] === gu.cattle.animalDays)![col]).toBe(String(sum));

  // A month before anything was entered.
  await page.getByRole("button", { name: gu.common.prevMonth }).click();
  await expect(page.locator("main")).toContainText(gu.cattle.noAnimalsMonth);
  expect(errors).toEqual([]);
});

test("screen: a three-month claim, money that came short and undone; a volunteer only reads", async ({ page }) => {
  const errors = watchErrors(page);
  const from = monthRange(M(5)).from;
  const to = monthRange(M(3)).to;
  const expected = (await admin.get(`/aid/expected?from=${from}&to=${to}&placeId=${id.P}`)).body;
  await login(page, "treasurer");
  await page.goto("/cattle/aid/new");
  await radio(page, name.P).click();
  // The form starts at last month; go back to five months ago.
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: gu.common.prevMonth }).click();
  await radio(page, gu.aid.threeMonths).click();
  await expect(page.locator("main")).toContainText(formatRupees(expected.expectedPaise));
  await page.getByLabel(gu.aid.applicationNo).fill(`E2E-3/${tag}`);
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page).toHaveURL(/\/cattle\/aid\/[0-9a-f-]{36}$/);
  const claimId = page.url().split("/").at(-1)!;
  claims.push(claimId);
  const saved = (await admin.get("/aid")).body.find((c: any) => c.id === claimId);
  expect(saved).toMatchObject({ fromDate: from, toDate: to, placeId: id.P, animalDays: expected.animalDays, expectedPaise: expected.expectedPaise });
  await expect(page.locator("main")).toContainText(formatRupees(expected.expectedPaise));

  // Money came, ₹100 short, typed with Gujarati digits.
  await page.getByRole("button", { name: gu.aid.receive }).click();
  const came = expected.expectedPaise - 100_00;
  await page.getByLabel(gu.aid.receivedAmount).fill(String(came / 100).replace(/\d/g, (d) => "૦૧૨૩૪૫૬૭૮૯"[Number(d)]!));
  await page.getByRole("button", { name: gu.aid.receiveConfirm }).click();
  await expect(page.locator("main")).toContainText(gu.aid.short);
  await expect(page.locator("main")).toContainText(formatRupees(100_00));
  expect((await admin.get("/aid")).body.find((c: any) => c.id === claimId)).toMatchObject({ status: "received", receivedPaise: came });

  // Entered by mistake: back to waiting, with a reason.
  await page.getByRole("button", { name: gu.aid.undoReceived }).click();
  await page.getByLabel(gu.aid.rejectWhy).fill("બેંકમાં હજી આવ્યા નથી");
  await page.getByRole("button", { name: gu.aid.undoConfirm }).click();
  await expect(page.locator("main")).toContainText(gu.aid.status.applied);

  // The claim for six months ago: the register was corrected after it, and the screen says so.
  await page.goto(`/cattle/aid/${claims[0]}`);
  await expect(page.locator("main")).toContainText(gu.aid.changed.split("{{")[0]!.trim());

  // A volunteer sees the claims but cannot change them.
  await login(page, "volunteer");
  await page.goto("/cattle/aid");
  await expect(page.locator("main")).toContainText(gu.aid.waitingList);
  await expect(page.getByRole("link", { name: gu.aid.add })).toHaveCount(0);
  await page.goto(`/cattle/aid/${claimId}`);
  await expect(page.locator("main")).toContainText(formatRupees(expected.expectedPaise));
  await expect(page.getByRole("button", { name: gu.aid.receive })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("screen: land with a decimal comma and Gujarati digits, uses that do not fit, switched off", async ({ page }) => {
  const errors = watchErrors(page);
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await login(page, "manager");
  await page.goto("/land/new");
  await radio(page, name.P).click();
  await page.getByLabel(gu.land.name).fill(`ઈટુઈ વાડી ${tag}`);
  await page.getByLabel(gu.land.area, { exact: true }).first().fill("૧૨,૫");
  await page.getByRole("button", { name: gu.land.addUse }).click();
  const useArea = page.getByRole("textbox", { name: gu.land.area }).nth(1);
  await useArea.fill("13");
  await expect(page.locator("main")).toContainText(gu.land.overUsed);
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page.locator("main")).toContainText(gu.errors.land_overused);
  await useArea.fill("૧૨,૫");
  await expect(page.locator("main")).not.toContainText(gu.land.overUsed);
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page).toHaveURL(/\/land\/[0-9a-f-]{36}$/);
  const parcelId = page.url().split("/").at(-1)!;
  parcels.push(parcelId);
  await expect(page.locator("main")).toContainText(`12.5 ${gu.land.units.vigha}`);
  expect((await admin.get("/land")).body.find((p: any) => p.id === parcelId)).toMatchObject({ areaValue: 1250, areaUnit: "vigha" });

  // Switched off: it stays in the list, out of the totals.
  await page.getByRole("link", { name: gu.common.edit }).click();
  await page.getByText(gu.land.active).click();
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page.locator("main")).toContainText(gu.land.inactiveTag);
  await page.goto("/land");
  await expect(page.locator("main")).toContainText(`${name.P} (0 ${gu.land.units.vigha})`);
  expect(errors).toEqual([]);
});

test("screen: setting a place on the map, and the land page without the map", async ({ page, context }) => {
  // No internet for map pictures in this test.
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await login(page, "admin");
  await page.goto(`/settings/places/${id.P}`);
  // The phone will not give its location: the screen says what to do instead.
  await context.clearPermissions();
  await page.getByRole("button", { name: gu.land.iAmHere }).click();
  await expect(page.locator("main")).toContainText(gu.land.gpsOff, { timeout: 20_000 });
  // Touching the map puts the spot there; it can be removed and put again.
  const map = page.locator(".leaflet-container");
  await map.click();
  await expect(page.getByRole("button", { name: gu.land.clearPosition })).toBeVisible();
  await page.getByRole("button", { name: gu.land.clearPosition }).click();
  await expect(page.locator("main")).toContainText(gu.land.noPositionYet);
  await map.click({ position: { x: 60, y: 60 } });
  await page.getByRole("button", { name: gu.common.save }).click();
  await expect(page).toHaveURL(/\/settings\/places$/);
  const placed = (await admin.get("/places")).body.find((p: any) => p.id === id.P);
  expect(placed.lat).not.toBeNull();
  expect(placed.lng).not.toBeNull();

  // The land page: one pin for each place in use that has a spot; the map pictures did not come.
  const places = (await admin.get("/places")).body.filter((p: any) => p.isActive);
  await page.goto("/land");
  await expect(page.locator(".leaflet-marker-icon")).toHaveCount(places.filter((p: any) => p.lat !== null).length);
  await expect(page.locator("main")).toContainText(gu.land.tilesFailed);
  // P2 has no spot yet, and the page says so.
  await expect(page.locator("main")).toContainText(gu.land.notOnMap.split("{{")[0]!);

  // The map itself cannot be fetched (offline on first use): the rest of the page still works.
  await page.route("**/components/PlaceMap.tsx*", (r) => r.abort());
  await page.goto("/land");
  await expect(page.locator("main")).toContainText(gu.land.mapFailed);
  await expect(page.locator("main")).toContainText(name.P);
  await expect(page.getByRole("link", { name: gu.land.add })).toBeVisible();
});

test("screen: today's count on WhatsApp adds up", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "manager");
  await page.goto("/cattle");
  const href = await page.getByRole("link", { name: gu.cattle.share }).getAttribute("href");
  const text = new URL(href!).searchParams.get("text")!;
  const rows = (await admin.get("/cattle/summary")).body.rows as { placeId: string; typeId: string; count: number }[];
  const total = rows.reduce((s, r) => s + r.count, 0);
  const lines = text.split("\n");
  expect(lines[0]).toContain(gu.app.org);
  expect(lines.at(-1)).toBe(`${gu.cattle.total}: ${total}`);
  const here = rows.filter((r) => r.placeId === id.P);
  const ta = here.find((r) => r.typeId === id.TA)!.count;
  const tn = here.find((r) => r.typeId === id.TN)!.count;
  expect(lines).toContain(`${name.P}: ${ta + tn} (${name.TA} ${ta}, ${name.TN} ${tn})`);
  // The places' lines add up to the total.
  const sum = lines.slice(1, -1).reduce((s, l) => s + Number(/: (\d+) \(/.exec(l)?.[1] ?? 0), 0);
  expect(sum).toBe(total);
  await expect(page.getByTestId("cattle-total")).toHaveText(String(total));
  expect(errors).toEqual([]);
});

test("clean up: this test's entries cancelled, claims refused, places and kinds switched off", async () => {
  for (const c of claims) {
    const now = (await admin.get("/aid")).body.find((x: any) => x.id === c);
    if (now.status === "received") await admin.post(`/aid/${c}/undo`, { reason: "E2E" });
    if (now.status !== "rejected") expect((await admin.post(`/aid/${c}/reject`, { reason: "E2E" })).status).toBe(200);
  }
  const live = [...(await entriesOf(admin, id.P)), ...(await entriesOf(admin, id.P2))].filter((e) => !e.cancelledAt);
  // Animals that left first, then those that came, latest first, so no day goes below zero on the way.
  const order = [...live].sort((a, b) => a.sign - b.sign || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const e of order) {
    const r = await admin.post(`/cattle/entries/${e.id}/cancel`, { reason: "E2E" });
    expect([200, 400]).toContain(r.status); // the other half of a move is already cancelled
  }
  expect((await entriesOf(admin, id.P)).filter((e) => !e.cancelledAt)).toEqual([]);
  for (const p of parcels) await manager.patch(`/land/${p}`, { isActive: false });
  for (const t of [id.TA, id.TN]) expect((await admin.patch(`/lists/${t}`, { isActive: false })).status).toBe(200);
  for (const p of [id.P, id.P2]) expect((await admin.patch(`/places/${p}`, { isActive: false, lat: null, lng: null })).status).toBe(200);
});
