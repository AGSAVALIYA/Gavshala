import { readFileSync } from "node:fs";
import { type Browser, devices, expect, test } from "@playwright/test";
import { BASE } from "../../playwright.config";
import { cycleOf } from "../../src/shared/dates";
import { formatRupees } from "../../src/shared/money";
import { type Api, apiAs, login, today, watchErrors } from "./helpers";

// Receipt books, donations, the cash each person holds, and programs with their accounts.
// Every test makes its own books, donations and events and finds them by their ids, so it does not
// matter what other tests did to the shared database before.

const thisYear = cycleOf(today());
const startYear = Number(thisYear.slice(0, 4));
const lastYear = `${startYear - 1}-${String(startYear % 100).padStart(2, "0")}`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

/** Slip numbers no other test will use: a random block of a thousand far above the demo books. */
const freshBase = () => 3_000_000 + Math.floor(Math.random() * 6_000) * 1000;

async function personId(api: Api) {
  return (await api.get("/auth/me")).body.personId as string;
}

async function cashRow(api: Api, id: string) {
  const row = (await api.get("/cash")).body.rows.find((r: { personId: string }) => r.personId === id);
  return {
    collected: row?.collectedPaise ?? 0,
    confirmed: row?.confirmedPaise ?? 0,
    waiting: row?.waitingPaise ?? 0,
    free: row ? row.collectedPaise - row.confirmedPaise - row.waitingPaise : 0,
  };
}

/** A second phone, for a second person at the same time. */
async function phoneOf(browser: Browser) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL: BASE, locale: "gu-IN", timezoneId: "Asia/Kolkata" });
  return ctx.newPage();
}

const cash = (amountPaise: number, extra: Record<string, unknown> = {}) => ({
  date: today(),
  amountPaise,
  mode: "cash",
  ...extra,
});

test("books: numbers, years, giving, moving, taking back and closing", async () => {
  const [treasurer, trustee, volunteer, vipul] = await Promise.all([
    apiAs("treasurer"),
    apiAs("trustee"),
    apiAs("volunteer"),
    apiAs("vipul"),
  ]);
  const [sanjayId, vipulId] = await Promise.all([personId(volunteer), personId(vipul)]);
  const base = freshBase();
  const no = `E2E-${base}`;

  // Only those who manage books may add them.
  const book = { bookNo: no, fromNo: base + 1, toNo: base + 50, cycle: thisYear };
  expect((await volunteer.post("/slips/books", book)).status).toBe(403);
  expect((await trustee.post("/slips/books", book)).status).toBe(403);
  const created = await treasurer.post("/slips/books", book);
  expect(created.status).toBe(201);
  const bookId = created.body.id as string;

  // The same book number, or numbers shared with another book of the same year, are refused.
  expect((await treasurer.post("/slips/books", { ...book, fromNo: base + 101, toNo: base + 150 })).body.error).toBe("book_exists");
  const overlap = await treasurer.post("/slips/books", { ...book, bookNo: `${no}b`, fromNo: base + 40, toNo: base + 90 });
  expect(overlap.status).toBe(400);
  expect(overlap.body.error).toBe("slips_overlap");
  // A wrong year, or a last number before the first, are refused too.
  expect((await treasurer.post("/slips/books", { ...book, bookNo: `${no}c`, cycle: "2026-99" })).status).toBe(400);
  expect((await treasurer.post("/slips/books", { ...book, bookNo: `${no}c`, fromNo: base + 60, toNo: base + 55 })).status).toBe(400);
  // Last year's books may use the same numbers again.
  const old = await treasurer.post("/slips/books", { ...book, cycle: lastYear });
  expect(old.status).toBe(201);
  const oldId = old.body.id as string;

  // Nobody writes in a book that is still in the office.
  expect((await volunteer.post("/donations", cash(500_00, { bookId, slipNo: base + 1 }))).status).toBe(403);

  // Give it to a volunteer: they see it and can write in it.
  expect((await treasurer.post(`/slips/books/${bookId}/give`, { personId: sanjayId, date: today() })).status).toBe(200);
  const mine = (await volunteer.get("/slips/books")).body as { id: string; canFill: boolean }[];
  expect(mine.find((b) => b.id === bookId)?.canFill).toBe(true);
  expect(mine.some((b) => b.id === oldId)).toBe(false);
  expect((await volunteer.get(`/slips/books/${oldId}`)).status).toBe(403);

  const first = await volunteer.post("/donations", cash(500_00, { bookId, slipNo: base + 1, donorName: "E2E દાતા" }));
  expect(first.status).toBe(201);
  // The same number twice, and numbers outside the book, are refused.
  expect((await volunteer.post("/donations", cash(100_00, { bookId, slipNo: base + 1 }))).body.error).toBe("slip_used");
  const outside = await volunteer.post("/donations", cash(100_00, { bookId, slipNo: base + 51 }));
  expect(outside.body).toMatchObject({ error: "slip_out_of_range", from: base + 1, to: base + 50 });
  expect((await volunteer.post("/donations", cash(100_00, { bookId }))).body.error).toBe("slip_out_of_range");

  // A slip is dated in its book's year: 31 March belongs to last year's book, 1 April to this year's.
  const lastDay = `${startYear}-03-31`;
  const firstDay = `${startYear}-04-01`;
  const wrongYear = await volunteer.post("/donations", cash(100_00, { bookId, slipNo: base + 5, date: lastDay }));
  expect(wrongYear.body).toMatchObject({ error: "slip_wrong_year", cycle: thisYear });
  expect((await treasurer.post("/donations", cash(100_00, { bookId: oldId, slipNo: base + 1, date: firstDay }))).body.error).toBe(
    "slip_wrong_year",
  );
  expect((await treasurer.post("/donations", cash(100_00, { bookId: oldId, slipNo: base + 1, date: lastDay }))).status).toBe(201);
  // A book with slips keeps its year.
  const nextYear = `${startYear + 1}-${String((startYear + 2) % 100).padStart(2, "0")}`;
  expect((await treasurer.patch(`/slips/books/${oldId}`, { cycle: nextYear })).body.error).toBe("book_has_slips");

  // A torn slip uses up its number without money.
  expect((await volunteer.post("/donations/spoiled", { bookId, slipNo: base + 2, reason: "ફાટી ગઈ" })).status).toBe(201);
  expect((await volunteer.post("/donations", cash(100_00, { bookId, slipNo: base + 2 }))).body.error).toBe("slip_used");
  expect((await volunteer.post("/donations/spoiled", { bookId, slipNo: base + 3, reason: " " })).status).toBe(400);
  let view = (await volunteer.get(`/slips/books/${bookId}`)).body;
  expect(view.book).toMatchObject({ filled: 1, cancelled: 1, amountPaise: 500_00, status: "issued", holderId: sanjayId });
  expect(view.slips.map((s: { slipNo: number; status: string }) => [s.slipNo, s.status])).toEqual([
    [base + 1, "ok"],
    [base + 2, "cancelled"],
  ]);

  // Move it to another volunteer: the first one can no longer write in it, the cash already written stays with them.
  expect((await treasurer.post(`/slips/books/${bookId}/give`, { personId: vipulId, date: today() })).status).toBe(200);
  expect((await volunteer.post("/donations", cash(100_00, { bookId, slipNo: base + 3 }))).status).toBe(403);
  const moved = await vipul.post("/donations", cash(300_00, { bookId, slipNo: base + 3 }));
  expect(moved.status).toBe(201);
  expect((await treasurer.get(`/donations/${moved.body.id}`)).body.collectedBy).toBe(vipulId);
  expect((await treasurer.get(`/donations/${first.body.id}`)).body.collectedBy).toBe(sanjayId);
  // The first volunteer still sees their own slip, with its book's number, though the book is no longer theirs.
  expect((await volunteer.get(`/donations/${first.body.id}`)).body).toMatchObject({ bookNo: no, slipNo: base + 1 });

  // Take it back: the volunteer cannot write any more; the office can still type in slips that came back with it.
  expect((await treasurer.post(`/slips/books/${bookId}/return`)).status).toBe(200);
  expect((await vipul.post("/donations", cash(100_00, { bookId, slipNo: base + 4 }))).status).toBe(403);
  expect((await treasurer.post("/donations", cash(100_00, { bookId, slipNo: base + 4 }))).status).toBe(201);

  // Close it at the year end: nothing more can be written or changed, by anyone.
  expect((await volunteer.post(`/slips/books/${bookId}/archive`)).status).toBe(403);
  expect((await treasurer.post(`/slips/books/${bookId}/archive`)).status).toBe(200);
  expect((await treasurer.post("/donations", cash(100_00, { bookId, slipNo: base + 5 }))).body.error).toBe("book_archived");
  expect((await treasurer.post("/donations/spoiled", { bookId, slipNo: base + 5, reason: "x" })).body.error).toBe("book_archived");
  expect((await treasurer.patch(`/donations/${moved.body.id}`, { amountPaise: 1 })).status).toBe(403);
  expect((await treasurer.get(`/donations/${moved.body.id}`)).body).toMatchObject({ canEdit: false, canCancel: false });
  expect((await treasurer.post(`/slips/books/${bookId}/give`, { personId: sanjayId, date: today() })).body.error).toBe("book_archived");
  expect((await treasurer.post(`/slips/books/${bookId}/reopen`)).status).toBe(200);
  view = (await treasurer.get(`/slips/books/${bookId}`)).body;
  expect(view.book).toMatchObject({ status: "returned", filled: 3, cancelled: 1, amountPaise: 900_00 });
});

test("donations: amounts, ways of paying, PAN, phone, corrections, cancelling and photos", async () => {
  const [treasurer, volunteer, vipul] = await Promise.all([apiAs("treasurer"), apiAs("volunteer"), apiAs("vipul")]);

  // Amounts are whole paise above zero; a future date is refused.
  expect((await volunteer.post("/donations", cash(0))).body.error).toBe("amount_required");
  expect((await volunteer.post("/donations", cash(100.5))).status).toBe(400);
  expect((await volunteer.post("/donations", cash(100_00, { date: "2999-01-01" }))).body.error).toBe("date_in_future");
  expect((await volunteer.post("/donations", cash(100_50))).status).toBe(201);

  // Cash of ₹2,00,000 or more is against the law; by bank it is fine.
  expect((await volunteer.post("/donations", cash(2_00_000_00))).body.error).toBe("cash_limit");
  expect((await treasurer.post("/donations", cash(2_00_000_00, { mode: "bank", reference: "NEFT E2E" }))).status).toBe(201);

  // A cheque needs its number; UPI needs a number or a screenshot.
  expect((await volunteer.post("/donations", cash(500_00, { mode: "cheque" }))).body.error).toBe("cheque_no_required");
  expect((await volunteer.post("/donations", cash(500_00, { mode: "upi" }))).body.error).toBe("reference_required");
  const shot = await volunteer.upload(JPEG);
  expect(shot.status).toBe(201);
  const upi = await volunteer.post("/donations", cash(700_00, { mode: "upi", payPhotoIds: [shot.body.id] }));
  expect(upi.status).toBe(201);

  // PAN and phone are tidied, wrong ones refused; Gujarati digits in a phone number are read.
  const tidy = await volunteer.post("/donations", cash(1500_00, { pan: " abcde1234f ", phone: "+91 98765 43210" }));
  expect(tidy.status).toBe(201);
  expect((await volunteer.get(`/donations/${tidy.body.id}`)).body).toMatchObject({ pan: "ABCDE1234F", phone: "9876543210" });
  expect((await volunteer.post("/donations", cash(100_00, { phone: "૯૮૭૬૫૪૩૨૧૦" }))).status).toBe(201);
  expect((await volunteer.post("/donations", cash(100_00, { pan: "ABC123" }))).body.error).toBe("invalid_pan");
  expect((await volunteer.post("/donations", cash(100_00, { phone: "12345" }))).body.error).toBe("invalid_phone");

  // The writer may correct their own slip on the day; someone else may not even see it.
  expect((await volunteer.patch(`/donations/${tidy.body.id}`, { village: "વીરડી" })).status).toBe(200);
  expect((await vipul.get(`/donations/${tidy.body.id}`)).status).toBe(403);
  expect((await vipul.patch(`/donations/${tidy.body.id}`, { village: "x" })).status).toBe(403);
  expect((await vipul.post(`/donations/${tidy.body.id}/cancel`, { reason: "x" })).status).toBe(403);
  // A correction must keep the money rules: UPI without a number or screenshot is refused.
  expect((await volunteer.patch(`/donations/${tidy.body.id}`, { mode: "upi" })).body.error).toBe("reference_required");

  // Cancelling needs a reason and leaves the slip visible, struck out.
  expect((await volunteer.post(`/donations/${upi.body.id}/cancel`, { reason: "" })).status).toBe(400);
  expect((await volunteer.post(`/donations/${upi.body.id}/cancel`, { reason: "બે વાર લખાયું" })).status).toBe(200);
  expect((await volunteer.post(`/donations/${upi.body.id}/cancel`, { reason: "ફરી" })).body.error).toBe("already_cancelled");
  expect((await volunteer.get(`/donations/${upi.body.id}`)).body).toMatchObject({ status: "cancelled", cancelReason: "બે વાર લખાયું", canEdit: false });

  // The payment screenshot is seen by the writer and those who see all donations, nobody else.
  expect((await volunteer.get(`/files/${shot.body.id}`)).status).toBe(200);
  expect((await treasurer.get(`/files/${shot.body.id}`)).status).toBe(200);
  expect((await vipul.get(`/files/${shot.body.id}`)).status).toBe(403);
});

test("cash: what each person holds, handing it over, confirming, refusing, and what cancelling may not undo", async () => {
  const [treasurer, trustee, volunteer, manager] = await Promise.all([
    apiAs("treasurer"),
    apiAs("trustee"),
    apiAs("volunteer"),
    apiAs("manager"),
  ]);
  const me = await personId(volunteer);
  const start = await cashRow(volunteer, me);

  // Only cash counts; UPI money is in the bank already.
  const c1 = (await volunteer.post("/donations", cash(1000_00))).body.id as string;
  const u1 = (await volunteer.post("/donations", cash(700_00, { mode: "upi", reference: "UPI-E2E-1" }))).body.id as string;
  let now = await cashRow(volunteer, me);
  expect(now.collected - start.collected).toBe(1000_00);
  expect(now.free).toBe(start.free + 1000_00);

  // A handover above what is held is refused, saying how much can be given.
  const tooMuch = await volunteer.post("/cash/handovers", { date: today(), amountPaise: now.free + 1, to: "treasurer" });
  expect(tooMuch.body).toMatchObject({ error: "more_than_holding", have: now.free / 100 });

  // Hand over everything; the giver cannot confirm it, the treasurer does.
  const h1 = (await volunteer.post("/cash/handovers", { date: today(), amountPaise: now.free, to: "treasurer" })).body.id as string;
  expect((await volunteer.post(`/cash/handovers/${h1}/confirm`)).status).toBe(403);
  expect((await manager.post(`/cash/handovers/${h1}/confirm`)).status).toBe(403);
  expect((await treasurer.post(`/cash/handovers/${h1}/confirm`)).status).toBe(200);
  expect((await treasurer.post(`/cash/handovers/${h1}/confirm`)).body.error).toBe("not_open");
  now = await cashRow(volunteer, me);
  expect(now.free).toBe(0);

  // That cash is with the treasurer now: the slip behind it can be neither cancelled nor lowered.
  expect((await volunteer.post(`/donations/${c1}/cancel`, { reason: "ભૂલ" })).body.error).toBe("cash_handed_over");
  expect((await treasurer.post(`/donations/${c1}/cancel`, { reason: "ભૂલ" })).body.error).toBe("cash_handed_over");
  expect((await volunteer.patch(`/donations/${c1}`, { amountPaise: 900_00 })).body.error).toBe("cash_handed_over");
  expect((await volunteer.patch(`/donations/${c1}`, { mode: "upi", reference: "UPI-X" })).body.error).toBe("cash_handed_over");
  // Raising it is fine (more cash with the volunteer), and a UPI slip never touches cash.
  expect((await volunteer.patch(`/donations/${c1}`, { amountPaise: 1100_00 })).status).toBe(200);
  expect((await volunteer.post(`/donations/${u1}/cancel`, { reason: "ભૂલ" })).status).toBe(200);
  expect((await cashRow(volunteer, me)).free).toBe(100_00);

  // While a handover waits, its cash is spoken for; taking the handover back frees it again.
  const c2 = (await volunteer.post("/donations", cash(200_00))).body.id as string;
  const h2 = (await volunteer.post("/cash/handovers", { date: today(), amountPaise: 300_00, to: "treasurer" })).body.id as string;
  expect((await volunteer.post(`/donations/${c2}/cancel`, { reason: "ભૂલ" })).body.error).toBe("cash_handed_over");
  expect((await volunteer.post(`/cash/handovers/${h2}/reject`, { reason: "રકમ ખોટી" })).status).toBe(200);
  expect((await volunteer.post(`/donations/${c2}/cancel`, { reason: "ભૂલ" })).status).toBe(200);
  expect((await cashRow(volunteer, me)).free).toBe(100_00);

  // A bank deposit the treasurer cannot find is refused with a reason; the cash is with the volunteer again.
  const h3 = (await volunteer.post("/cash/handovers", { date: today(), amountPaise: 100_00, to: "bank" })).body.id as string;
  expect((await cashRow(volunteer, me)).waiting - start.waiting).toBe(100_00);
  expect((await treasurer.post(`/cash/handovers/${h3}/reject`, { reason: "" })).status).toBe(400);
  expect((await treasurer.post(`/cash/handovers/${h3}/reject`, { reason: "બેંકમાં જમા દેખાતા નથી" })).status).toBe(200);
  const after = await cashRow(volunteer, me);
  expect(after).toMatchObject({ free: 100_00, waiting: start.waiting });
  expect(after.confirmed - start.confirmed).toBe(start.free + 1000_00);

  // Someone who may confirm cash still cannot confirm their own.
  const gita = await personId(trustee);
  expect((await trustee.post("/donations", cash(300_00))).status).toBe(201);
  const free = (await cashRow(trustee, gita)).free;
  const own = (await trustee.post("/cash/handovers", { date: today(), amountPaise: free, to: "bank" })).body.id as string;
  expect((await trustee.post(`/cash/handovers/${own}/confirm`)).body.error).toBe("own_handover");
  expect((await treasurer.post(`/cash/handovers/${own}/confirm`)).status).toBe(200);

  // The volunteer sees only their own cash; the treasurer sees everyone's.
  const mine = (await volunteer.get("/cash")).body;
  expect(mine.rows.every((r: { personId: string }) => r.personId === me)).toBe(true);
  expect(mine.handovers.every((h: { personId: string }) => h.personId === me)).toBe(true);
  const all = (await treasurer.get("/cash")).body;
  expect(all.rows.some((r: { personId: string }) => r.personId === gita)).toBe(true);
  expect(all.handovers.find((h: { id: string }) => h.id === h3)).toMatchObject({ status: "rejected", rejectReason: "બેંકમાં જમા દેખાતા નથી" });
});

test("the month: who sees what, an empty month, and a wrong month", async () => {
  const [treasurer, volunteer] = await Promise.all([apiAs("treasurer"), apiAs("volunteer")]);
  const month = today().slice(0, 7);
  const direct = (await treasurer.post("/donations", cash(900_00, { mode: "bank", reference: "E2E-MONTH" }))).body.id;
  const own = (await volunteer.post("/donations", cash(250_00))).body.id;

  const all = (await treasurer.get(`/donations?month=${month}&scope=all`)).body as { id: string }[];
  expect(all.some((d) => d.id === direct)).toBe(true);
  expect(all.some((d) => d.id === own)).toBe(true);
  // A volunteer asking for everyone's still gets only their own.
  const mine = (await volunteer.get(`/donations?month=${month}&scope=all`)).body as { id: string }[];
  expect(mine.some((d) => d.id === own)).toBe(true);
  expect(mine.some((d) => d.id === direct)).toBe(false);

  expect((await treasurer.get("/donations?month=2001-01&scope=all")).body).toEqual([]);
  expect((await treasurer.get("/donations?month=2026-13")).status).toBe(400);
});

test("events: who may plan what, duties, linked money, announcements, the account, and closing", async () => {
  const [admin, treasurer, manager, trustee, lead, volunteer] = await Promise.all([
    apiAs("admin"),
    apiAs("treasurer"),
    apiAs("manager"),
    apiAs("trustee"),
    apiAs("mandalLead"),
    apiAs("volunteer"),
  ]);
  const [leadId, sanjayId] = await Promise.all([personId(lead), personId(volunteer)]);
  const teams = (await admin.get("/teams")).body as { id: string; leadPersonId: string | null; memberIds: string[] }[];
  const own = teams.find((x) => x.leadPersonId === leadId)!;
  const other = teams.find((x) => x.leadPersonId !== leadId && !x.memberIds.includes(leadId));
  expect(own).toBeTruthy();

  // A mandal lead plans their own mandal's programs; an event of the whole Gavshala is for the office.
  const ev = { name: `E2E મહોત્સવ ${Date.now()}`, fromDate: today(), toDate: today() };
  expect((await volunteer.post("/events", ev)).status).toBe(403);
  expect((await lead.post("/events", ev)).status).toBe(403);
  if (other) expect((await lead.post("/events", { ...ev, teamId: other.id })).status).toBe(403);
  const dhun = await lead.post("/events", { ...ev, name: `${ev.name} ધૂન`, teamId: own.id });
  expect(dhun.status).toBe(201);
  expect((await treasurer.post("/events", { ...ev, toDate: "2001-01-01" })).status).toBe(400);
  const made = await treasurer.post("/events", { ...ev, venue: "વીરડી" });
  expect(made.status).toBe(201);
  const id = made.body.id as string;
  // The lead may not edit the office's event, nor move their program to the whole Gavshala.
  expect((await lead.patch(`/events/${id}`, { venue: "x" })).status).toBe(403);
  expect((await lead.patch(`/events/${dhun.body.id}`, { teamId: null })).status).toBe(403);
  expect((await lead.patch(`/events/${dhun.body.id}`, { venue: "પરવડી" })).status).toBe(200);
  expect((await manager.patch(`/events/${id}`, { toDate: `${startYear + 5}-01-01`, fromDate: `${startYear + 5}-01-02` })).status).toBe(400);

  // Duties: given out by those who manage the event; the volunteer sees theirs.
  const duty = await manager.post("/duties", { eventId: id, name: "E2E રસોડું", mainPersonId: sanjayId, helperIds: [leadId] });
  expect(duty.status).toBe(201);
  expect((await lead.post("/duties", { eventId: id, name: "x" })).status).toBe(403);
  expect((await volunteer.post("/duties", { eventId: id, name: "x" })).status).toBe(403);
  expect((await lead.post("/duties", { eventId: dhun.body.id, name: "E2E ધૂન બેઠક", mainPersonId: leadId })).status).toBe(201);
  const duties = (await volunteer.get("/duties")).body as { id: string; eventId: string; mainPersonId: string }[];
  expect(duties.find((d) => d.id === duty.body.id)).toMatchObject({ eventId: id, mainPersonId: sanjayId });

  // Money linked to the event: expenses (a rejected one does not count) and donations (a cancelled one does not count).
  const expense = (amountPaise: number) => ({
    eventId: id,
    date: today(),
    amountPaise,
    categoryId: "expense_category:food",
    paidFrom: "cash",
  });
  const e1 = (await treasurer.post("/expenses", expense(1200_00))).body.id;
  const e2 = (await manager.post("/expenses", expense(450_00))).body.id;
  const e3 = (await manager.post("/expenses", expense(999_00))).body.id;
  expect((await treasurer.post(`/expenses/${e3}/reject`, { reason: "બે વાર" })).status).toBe(200);
  const d1 = (await volunteer.post("/donations", cash(2100_00, { eventId: id, purposeId: "donation_purpose:general" }))).body.id;
  const d2 = (await treasurer.post("/donations", cash(5000_00, { eventId: id, mode: "upi", reference: "UPI-EV" }))).body.id;
  const d3 = (await volunteer.post("/donations", cash(700_00, { eventId: id }))).body.id;
  expect((await volunteer.post(`/donations/${d3}/cancel`, { reason: "ભૂલ" })).status).toBe(200);
  // A counter book kept for the event: its slips count in the event's account.
  const base = freshBase();
  const counter = (await treasurer.post("/slips/books", { bookNo: `E2E-${base}`, fromNo: base + 1, toNo: base + 20, cycle: thisYear, eventId: id })).body.id;
  await treasurer.post(`/slips/books/${counter}/give`, { personId: sanjayId, date: today() });
  const s1 = await volunteer.post("/donations", cash(301_00, { bookId: counter, slipNo: base + 1 }));
  expect((await volunteer.get(`/donations/${s1.body.id}`)).body.eventId).toBe(id);

  // The account, checked against what was entered above.
  const account = (await volunteer.get(`/events/${id}/account`)).body;
  expect(Object.fromEntries(account.inByMode)).toEqual({ cash: 2401_00, upi: 5000_00 });
  expect(account.outByCategory).toEqual([["expense_category:food", 1650_00]]);
  expect(account).toMatchObject({ donationCount: 3, expenseCount: 2 });
  const listed = ((await volunteer.get("/events")).body as { id: string; inPaise: number; outPaise: number; canManage: boolean }[]).find(
    (e) => e.id === id,
  )!;
  expect(listed).toMatchObject({ inPaise: 7401_00, outPaise: 1650_00, canManage: false });

  // Announced on stage: partly received, then more than announced; things given; a cancelled one.
  const pledge = { kind: "money", donorName: "E2E દાતા", phone: "9876500001", amountPaise: 10000_00 };
  expect((await volunteer.post(`/events/${id}/pledges`, pledge)).status).toBe(403);
  expect((await manager.post(`/events/${id}/pledges`, { ...pledge, amountPaise: 0 })).body.error).toBe("amount_required");
  const p1 = (await manager.post(`/events/${id}/pledges`, pledge)).body.id;
  expect((await manager.patch(`/pledges/${p1}`, { receivedPaise: 4000_00 })).status).toBe(200);
  expect((await manager.patch(`/pledges/${p1}`, { amountPaise: 0 })).body.error).toBe("amount_required");
  const p2 = (await manager.post(`/events/${id}/pledges`, { ...pledge, donorName: "E2E બીજા", amountPaise: 1000_00, receivedPaise: 1500_00 })).body.id;
  const p3 = (await manager.post(`/events/${id}/pledges`, { kind: "item", donorName: "E2E ખેડૂત", item: "ઘઉં", quantity: "5 મણ", receivedPaise: 500_00 })).body.id;
  expect((await manager.post(`/events/${id}/pledges`, { kind: "item", donorName: "x" })).body.error).toBe("item_required");
  const p4 = (await manager.post(`/events/${id}/pledges`, { ...pledge, donorName: "E2E ના આવ્યા", amountPaise: 2000_00 })).body.id;
  expect((await manager.post(`/pledges/${p4}/cancel`, { reason: "ભૂલથી" })).status).toBe(200);
  expect((await manager.patch(`/pledges/${p4}`, { receivedPaise: 1 })).body.error).toBe("already_cancelled");
  const pledges = (await volunteer.get(`/events/${id}/pledges`)).body as { id: string; phone: string | null; receivedPaise: number; status: string }[];
  // Everyone sees the announcements; donors' phone numbers only those who follow them up.
  expect(pledges.find((p) => p.id === p1)).toMatchObject({ receivedPaise: 4000_00, phone: null });
  expect(pledges.find((p) => p.id === p3)).toMatchObject({ receivedPaise: 0 });
  expect(pledges.find((p) => p.id === p4)).toMatchObject({ status: "cancelled" });
  expect(((await manager.get(`/events/${id}/pledges`)).body as { id: string; phone: string }[]).find((p) => p.id === p1)?.phone).toBe("9876500001");
  expect(pledges.find((p) => p.id === p2)).toMatchObject({ receivedPaise: 1500_00 });

  // Closing: only those who look after every event's money, not the program's own lead.
  expect((await lead.post(`/events/${dhun.body.id}/close`)).status).toBe(403);
  expect((await volunteer.post(`/events/${id}/close`)).status).toBe(403);
  expect((await trustee.post(`/events/${id}/close`)).status).toBe(200);
  expect((await trustee.post(`/events/${id}/close`)).body.error).toBe("event_closed");

  // Closed means locked, through the API too, not only on the screen.
  const closed = async (p: Promise<{ status: number; body: { error?: string } }>) => expect((await p).body.error).toBe("event_closed");
  await closed(treasurer.post("/expenses", expense(100_00)));
  await closed(treasurer.patch(`/expenses/${e1}`, { amountPaise: 1_00 }));
  await closed(treasurer.patch(`/expenses/${e1}`, { eventId: null }));
  await closed(treasurer.post(`/expenses/${e2}/reject`, { reason: "x" }));
  await closed(volunteer.post("/donations", cash(100_00, { eventId: id })));
  await closed(volunteer.post("/donations", cash(100_00, { bookId: counter, slipNo: base + 2 })));
  await closed(treasurer.patch(`/donations/${d2}`, { amountPaise: 1_00 }));
  await closed(treasurer.patch(`/donations/${d2}`, { eventId: null }));
  await closed(treasurer.post(`/donations/${d1}/cancel`, { reason: "x" }));
  await closed(manager.post(`/events/${id}/pledges`, pledge));
  await closed(manager.patch(`/pledges/${p1}`, { receivedPaise: 10000_00 }));
  await closed(manager.post(`/pledges/${p2}/cancel`, { reason: "x" }));
  await closed(manager.post("/duties", { eventId: id, name: "x" }));
  await closed(manager.patch(`/duties/${duty.body.id}`, { note: "x" }));
  await closed(manager.patch(`/events/${id}`, { venue: "x" }));
  await closed(treasurer.patch(`/slips/books/${counter}`, { eventId: null }));
  expect((await treasurer.get(`/donations/${d2}`)).body).toMatchObject({ canEdit: false, canCancel: false });
  // A torn slip has no money, so it may still be marked in the counter book.
  expect((await volunteer.post("/donations/spoiled", { bookId: counter, slipNo: base + 2, reason: "ફાટી" })).status).toBe(201);
  expect((await volunteer.get(`/events/${id}/account`)).body).toEqual(account);

  // Reopening is for a late correction, by the same people.
  expect((await lead.post(`/events/${id}/reopen`)).status).toBe(403);
  expect((await treasurer.post(`/events/${id}/reopen`)).status).toBe(200);
  expect((await manager.patch(`/pledges/${p1}`, { receivedPaise: 10000_00 })).status).toBe(200);
  expect((await treasurer.patch(`/donations/${d2}`, { amountPaise: 5100_00 })).status).toBe(200);
  expect(((await volunteer.get("/events")).body as { id: string; inPaise: number }[]).find((e) => e.id === id)?.inPaise).toBe(7501_00);
});

test("a volunteer fills a slip, marks a torn one, and hands over the cash; the treasurer confirms it", async ({ page, browser }) => {
  const errors = watchErrors(page);
  const [treasurer, volunteer] = await Promise.all([apiAs("treasurer"), apiAs("volunteer")]);
  const me = await personId(volunteer);
  const base = freshBase();
  const bookNo = `E2E-${base}`;
  const bookId = (await treasurer.post("/slips/books", { bookNo, fromNo: base + 1, toNo: base + 25, cycle: thisYear })).body.id;
  await treasurer.post(`/slips/books/${bookId}/give`, { personId: me, date: today() });
  const before = await cashRow(volunteer, me);

  await login(page, "volunteer");
  await page.goto("/slips");
  await page.getByRole("link", { name: new RegExp(`બુક ${bookNo}`) }).click();
  await page.getByRole("link", { name: `પાવતી નં. ${base + 1} ભરો` }).click();
  // Typed on a Gujarati keyboard: ૫૦૧ is read as 501.
  await page.locator('input[inputmode="decimal"]').fill("૫૦૧");
  await expect(page.locator('input[inputmode="decimal"]')).toHaveValue("501");
  await page.getByRole("radio", { name: "રોકડ" }).click();
  await page.getByLabel("દાતાનું નામ").fill("E2E ભાવેશભાઈ");
  await page.getByLabel("ગામ").fill("વીરડી");
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page.getByText("સચવાઈ ગયું")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/slips/books/${bookId}$`));
  await expect(page.getByRole("link", { name: `પાવતી નં. ${base + 1}: ભરેલી` })).toBeVisible();

  // The next slip tore: mark it, and its number shows as spoiled.
  await page.getByRole("link", { name: `પાવતી નં. ${base + 2} ભરો` }).click();
  await page.getByRole("button", { name: "આ પાવતી ફાટી કે બગડી ગઈ છે" }).click();
  await page.getByLabel("શું થયું?").fill("પાણીમાં પલળી ગઈ");
  await page.getByRole("button", { name: "પાવતી રદ કરો" }).click();
  await expect(page.getByRole("link", { name: `પાવતી નં. ${base + 2}: બગડેલી` })).toBeVisible();

  // A cheque without its number is stopped on the screen.
  await page.getByRole("link", { name: `પાવતી નં. ${base + 3} ભરો` }).click();
  await page.locator('input[inputmode="decimal"]').fill("1100");
  await page.getByRole("radio", { name: "ચેક" }).click();
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page.getByText("ચેક નંબર લખો.")).toBeVisible();
  // Cash above ₹2,000 with a PAN gets a word about 80G.
  await page.getByRole("radio", { name: "રોકડ" }).click();
  await page.locator('input[inputmode="decimal"]').fill("2500");
  await page.getByLabel("PAN નંબર (80G માટે જોઈતો હોય તો)").fill("abcde1234f");
  await expect(page.getByText("₹2,000 થી વધુ રોકડ દાન પર 80G નો લાભ મળતો નથી", { exact: false })).toBeVisible();

  // Hand over the cash of the first slip.
  await page.goto("/slips/cash");
  await expect(page.getByText(formatRupees(before.collected - before.confirmed + 501_00)).first()).toBeVisible();
  await page.getByRole("link", { name: "રોકડ જમા કરાવો" }).click();
  await page.locator('input[inputmode="decimal"]').fill("501");
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page.getByText("નોંધાઈ ગયું. હવે ખજાનચી ખાતરી કરશે.")).toBeVisible();
  const waiting = (await volunteer.get("/cash")).body.handovers.find(
    (h: { status: string; amountPaise: number }) => h.status === "open" && h.amountPaise === 501_00,
  );
  expect(waiting).toBeTruthy();

  // The treasurer confirms it on their own phone, and sees everyone's cash added up.
  const other = await phoneOf(browser);
  const otherErrors = watchErrors(other);
  await login(other, "treasurer");
  await other.goto("/slips/cash");
  const card = other
    .locator("li")
    .filter({ has: other.getByRole("button", { name: "હા, મળી ગઈ" }) })
    .filter({ hasText: "₹501" })
    .first();
  await card.getByRole("button", { name: "હા, મળી ગઈ" }).click();
  await expect(other.getByText("ખાતરી થઈ ગઈ").first()).toBeVisible();
  expect((await treasurer.get("/cash")).body.handovers.find((h: { id: string }) => h.id === waiting.id).status).toBe("confirmed");
  const rows = (await treasurer.get("/cash")).body.rows as { collectedPaise: number; confirmedPaise: number }[];
  const held = rows.map((r) => r.collectedPaise - r.confirmedPaise).filter((x) => x !== 0).reduce((s, x) => s + x, 0);
  await expect(other.getByTestId("cash-total")).toContainText(formatRupees(held));
  await other.context().close();
  expect(errors).toEqual([]);
  expect(otherErrors).toEqual([]);
});

test("the month screen adds up the volunteer's donations and gives an Excel file", async ({ page }) => {
  const errors = watchErrors(page);
  const volunteer = await apiAs("volunteer");
  await volunteer.post("/donations", cash(111_00, { donorName: "=HYPERLINK(1)" }));
  const month = today().slice(0, 7);
  const mine = ((await volunteer.get(`/donations?month=${month}`)).body as { status: string; amountPaise: number }[]).filter(
    (d) => d.status === "ok",
  );
  await login(page, "volunteer");
  await page.goto(`/slips/month?month=${month}`);
  await expect(page.getByText(formatRupees(mine.reduce((s, d) => s + d.amountPaise, 0))).first()).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Excel ફાઈલ" }).click()]);
  const text = readFileSync((await file.path())!, "utf8");
  expect(text.startsWith("\ufeff")).toBe(true);
  // A name typed like a formula stays plain text in Excel.
  expect(text).toContain(`"'=HYPERLINK(1)"`);
  await page.goto("/slips/month?month=2001-01");
  await expect(page.getByText("આ મહિનામાં કોઈ દાન નોંધાયું નથી.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("an event from the form: a duty on the volunteer's home screen, an announcement, the account, and closing", async ({ page, browser }) => {
  const errors = watchErrors(page);
  const [manager, volunteer] = await Promise.all([apiAs("manager"), apiAs("volunteer")]);
  const sanjayId = await personId(volunteer);
  const name = `E2E ગૌ પૂજન ${Date.now() % 100000}`;

  await login(page, "manager");
  await page.goto("/events");
  await page.getByRole("link", { name: "નવો કાર્યક્રમ ઉમેરો" }).click();
  await page.getByLabel("કાર્યક્રમનું નામ").fill(name);
  await page.getByRole("radio", { name: "આખી ગૌશાળાનો" }).click();
  await page.getByLabel("ગામ અથવા સ્થળ").fill("વીરડી");
  await page.getByRole("button", { name: "સાચવો" }).click();
  await page.waitForURL(/\/events\/[0-9a-f-]{36}$/);
  await expect(page.getByText(name)).toBeVisible();
  const id = page.url().split("/").pop()!;

  // Give the volunteer a duty there.
  await page.getByRole("link", { name: "કામ ઉમેરો" }).click();
  await page.getByLabel("કયું કામ").fill("E2E પાણીની વ્યવસ્થા");
  // The first of the two: the backup field's help also names the main person.
  await page.getByLabel("મુખ્ય જવાબદાર").first().selectOption(sanjayId);
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page.getByText("E2E પાણીની વ્યવસ્થા")).toBeVisible();

  // An announcement on stage, partly received.
  await page.goto(`/events/${id}/pledges`);
  await page.getByRole("link", { name: "જાહેરાત અથવા વસ્તુ ઉમેરો" }).click();
  await page.getByLabel("દાતાનું નામ").fill("E2E મનસુખભાઈ");
  await page.getByLabel("કેટલા જાહેર કર્યા (₹)").fill("11000");
  await page.getByLabel("અત્યાર સુધી કેટલા આવ્યા (₹)", { exact: false }).fill("5000");
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page.getByText("બાકી ₹6,000")).toBeVisible();

  // Money in, then the account sheet and the WhatsApp text.
  await manager.post("/donations", cash(5000_00, { eventId: id, donorName: "E2E મનસુખભાઈ" }));
  await page.goto(`/events/${id}/account`);
  await expect(page.getByText("₹5,000").first()).toBeVisible();
  const share = await page.getByRole("link", { name: "હિસાબ WhatsApp પર મોકલો" }).getAttribute("href");
  const text = new URL(share!).searchParams.get("text")!;
  expect(text).toContain(name);
  expect(text).toContain("આવક: ₹5,000");
  expect(text).toContain("જાહેર કરેલા: ₹11,000");

  // The volunteer sees the duty on their home screen.
  const volunteerPage = await phoneOf(browser);
  await login(volunteerPage, "volunteer");
  await expect(volunteerPage.getByRole("link", { name: new RegExp(`E2E પાણીની વ્યવસ્થા`) })).toContainText(name);
  await expect(volunteerPage.getByRole("link", { name: /E2E પાણીની વ્યવસ્થા/ })).toContainText("તમે મુખ્ય જવાબદાર છો");
  await volunteerPage.context().close();

  // Close the account: adding money and duties is gone from the screen.
  await page.goto(`/events/${id}`);
  await page.getByRole("button", { name: "હિસાબ બંધ કરો" }).click();
  await page.getByRole("button", { name: "હા, બંધ કરો" }).click();
  await expect(page.getByText("હિસાબ બંધ થયો")).toBeVisible();
  await expect(page.getByRole("link", { name: "ખર્ચ નોંધો" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "કામ ઉમેરો" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "ફરી ખોલો" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a mandal lead plans only for their own mandal on the form", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "mandalLead");
  await page.goto("/events/new");
  await expect(page.getByLabel("કાર્યક્રમનું નામ")).toBeVisible();
  await expect(page.getByRole("radio", { name: "આખી ગૌશાળાનો" })).toHaveCount(0);
  await expect(page.getByRole("radio").first()).toHaveAttribute("aria-checked", "true");
  expect(errors).toEqual([]);
});
