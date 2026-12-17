import { readFileSync } from "node:fs";
import { type Page, expect, test } from "@playwright/test";
import { formatRupees } from "../../src/shared/money";
import { type Api, type Who, PHONE, apiAs, daysAgo, login, today, watchErrors } from "./helpers";

// Expenses, checking them, giving own-pocket money back, bill photos and the month's report.
// Every expense made here carries `tag` in its vendor, so the tests find their own rows on a shared database.
test.describe.configure({ mode: "serial" });

const tag = `e2e-exp-${Date.now().toString(36)}`;
const FODDER = "expense_category:fodder";
const bill = readFileSync("scripts/demo-bill.jpg");
const as = {} as Record<Who, Api>;
const id = {} as Record<Who, string>;
let virdi = "";
let leadTeam = "";

test.beforeAll(async () => {
  for (const who of Object.keys(PHONE) as Who[]) {
    as[who] = await apiAs(who);
    id[who] = (await as[who].get("/auth/me")).body.personId;
  }
  virdi = (await as.volunteer.get("/places")).body.find((p: { nameEn: string }) => p.nameEn === "Virdi Gavshala").id;
  leadTeam = (await as.mandalLead.get("/teams")).body.find((t: { leadPersonId: string }) => t.leadPersonId === id.mandalLead).id;
});
test.afterAll(async () => {
  for (const api of Object.values(as)) await api.dispose();
});

/** Adds an expense through the API and returns its id. */
async function add(who: Who, data: Record<string, unknown> = {}): Promise<string> {
  const res = await as[who].post("/expenses", {
    date: today(),
    amountPaise: 100_00,
    categoryId: FODDER,
    paidFrom: "cash",
    vendor: tag,
    ...data,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id;
}
const get = async (who: Who, expenseId: string) => (await as[who].get(`/expenses/${expenseId}`)).body;
const check = (who: Who, expenseId: string) => as[who].post(`/expenses/${expenseId}/check`);
const upload = async (who: Who) => (await as[who].upload(bill)).body.id as string;
/** This month's spending as the treasurer sees it: everything not rejected. */
async function monthTotal() {
  const list = (await as.treasurer.get(`/expenses?month=${today().slice(0, 7)}&scope=all`)).body as {
    amountPaise: number;
    status: string;
  }[];
  return list.filter((e) => e.status !== "rejected").reduce((s, e) => s + e.amountPaise, 0);
}
const owedTo = async (who: Who) => {
  const rows = (await as.treasurer.get("/payback")).body.rows as { personId: string; readyPaise: number; waitingPaise: number }[];
  return rows.find((r) => r.personId === id[who]) ?? { readyPaise: 0, waitingPaise: 0 };
};

// ---- Rules, through the API

test("an expense is checked before it is saved: amount, date, kind, where and who spent it", async () => {
  const bad = (data: Record<string, unknown>) =>
    as.volunteer.post("/expenses", { date: today(), amountPaise: 100_00, categoryId: FODDER, paidFrom: "cash", ...data });
  expect((await bad({ amountPaise: 0 })).status).toBe(400);
  expect((await bad({ amountPaise: 12.5 })).status).toBe(400);
  expect((await bad({ amountPaise: 100_00_00_001 })).status).toBe(400);
  expect((await bad({ amountPaise: "100" })).status).toBe(400);
  expect((await bad({ date: daysAgo(-1) })).body.error).toBe("date_in_future");
  expect((await bad({ date: "2019-05-01" })).body.error).toBe("date_too_old");
  expect((await bad({ date: "2026-02-30" })).status).toBe(400);
  expect((await bad({ placeId: virdi, teamId: leadTeam })).status).toBe(400);
  expect((await bad({ categoryId: "expense_category:nope" })).status).toBe(400);
  expect((await bad({ paidFrom: "cheque" })).status).toBe(400);
  // A volunteer enters only what they spent themselves.
  expect((await bad({ spentBy: id.rekha })).status).toBe(403);

  const before = await monthTotal();
  const mine = await add("volunteer", { spentBy: id.volunteer, amountPaise: 100_00_00_000, placeId: virdi });
  // It counts as soon as it is saved, before anyone checks it.
  expect((await get("volunteer", mine)).status).toBe("open");
  expect(await monthTotal()).toBe(before + 100_00_00_000);
  expect((await as.manager.post(`/expenses/${mine}/reject`, { reason: "test amount" })).status).toBe(403);
  expect((await as.trustee.post(`/expenses/${mine}/reject`, { reason: "test amount" })).status).toBe(200);
  expect(await monthTotal()).toBe(before);

  // Those who see all expenses can enter one for someone else; it is then theirs, and the enterer cannot check it.
  const forHim = await add("treasurer", { spentBy: id.volunteer, paidFrom: "own" });
  const seen = await get("volunteer", forHim);
  expect(seen.spentBy).toBe(id.volunteer);
  expect(seen.createdByPersonId).toBe(id.treasurer);
  expect((await get("treasurer", forHim)).canCheck).toBe(false);
  expect((await check("treasurer", forHim)).body.error).toBe("own_expense");

  // Cash from the Gavshala's box has no payment screenshot; UPI keeps it.
  const shot = await upload("volunteer");
  const cash = await add("volunteer", { payPhotoIds: [shot] });
  expect((await get("volunteer", cash)).payPhotoIds).toEqual([]);
  const upi = await add("volunteer", { paidFrom: "upi", payPhotoIds: [shot] });
  expect((await get("volunteer", upi)).payPhotoIds).toEqual([shot]);
});

test("who sees an expense and its photos", async () => {
  const billId = await upload("volunteer");
  const payId = await upload("volunteer");
  const e = await add("volunteer", { teamId: leadTeam, paidFrom: "upi", attachmentIds: [billId], payPhotoIds: [payId] });
  const month = `/expenses?month=${today().slice(0, 7)}`;
  const listed = async (who: Who, scope = "mine") =>
    ((await as[who].get(`${month}&scope=${scope}`)).body as { id: string }[]).some((x) => x.id === e);

  // The spender, and everyone who sees all expenses.
  for (const who of ["volunteer", "treasurer", "manager", "trustee", "admin"] as const) {
    expect((await as[who].get(`/expenses/${e}`)).status, who).toBe(200);
    expect((await as[who].get(`/files/${billId}`)).status, who).toBe(200);
    expect((await as[who].get(`/files/${payId}`)).status, who).toBe(200);
  }
  expect(await listed("volunteer")).toBe(true);
  expect(await listed("treasurer", "all")).toBe(true);
  expect(await listed("treasurer")).toBe(false);
  // The lead of the mandal it was spent for sees it, but cannot change or check it.
  const lead = await get("mandalLead", e);
  expect(lead.id).toBe(e);
  expect([lead.canEdit, lead.canCheck, lead.canReject]).toEqual([false, false, false]);
  expect(await listed("mandalLead")).toBe(true);
  expect((await as.mandalLead.get(`/files/${billId}`)).status).toBe(200);
  expect((await as.mandalLead.patch(`/expenses/${e}`, { note: "x" })).status).toBe(403);
  // Other volunteers and the doctor do not, not even by asking for everyone's.
  for (const who of ["rekha", "doctor"] as const) {
    expect((await as[who].get(`/expenses/${e}`)).status, who).toBe(403);
    expect((await as[who].get(`/files/${billId}`)).status, who).toBe(403);
    expect((await as[who].get(`/files/${payId}`)).status, who).toBe(403);
    expect(await listed(who, "all"), who).toBe(false);
  }

  // A photo not yet saved with anything is only for the person who took it.
  const loose = await upload("rekha");
  expect((await as.rekha.get(`/files/${loose}`)).status).toBe(200);
  expect((await as.volunteer.get(`/files/${loose}`)).status).toBe(403);
  expect((await as.treasurer.get(`/files/${loose}`)).status).toBe(403);
  // And nobody else can tie it to their own expense to see it.
  const taken = await add("volunteer", { attachmentIds: [loose] });
  expect((await get("volunteer", taken)).attachmentIds).toEqual([]);
  expect((await as.volunteer.get(`/files/${loose}`)).status).toBe(403);

  // Only pictures and PDFs, not empty, not too big.
  expect((await as.volunteer.upload(Buffer.from("hello"), "text/plain")).body.error).toBe("file_type");
  expect((await as.volunteer.upload(Buffer.alloc(0))).status).toBe(400);
  expect((await as.volunteer.upload(Buffer.alloc(5 * 1024 * 1024 + 1))).body.error).toBe("file_too_big");
});

test("checking: nobody checks their own, and above the limit only a trustee", async () => {
  const limit = (await as.volunteer.get("/settings")).body.expenseTrusteeAbovePaise as number;
  const atLimit = await add("volunteer", { amountPaise: limit });
  const above = await add("volunteer", { amountPaise: limit + 1 });

  expect((await check("volunteer", atLimit)).body.error).toBe("own_expense");
  expect((await check("vipul", atLimit)).status).toBe(403);
  expect((await check("doctor", atLimit)).status).toBe(403);
  // Exactly at the limit is still a normal check.
  expect((await get("manager", atLimit)).canCheck).toBe(true);
  expect((await check("manager", atLimit)).status).toBe(200);
  const done = await get("volunteer", atLimit);
  expect([done.status, done.checkedByPersonId]).toEqual(["checked", id.manager]);
  expect((await check("trustee", atLimit)).body.error).toBe("not_open");

  expect((await get("manager", above)).canCheck).toBe(false);
  expect((await check("manager", above)).status).toBe(403);
  expect((await check("treasurer", above)).status).toBe(403);
  expect((await check("trustee", above)).status).toBe(200);

  // The limit can be changed; it is read each time, so an open expense moves to the trustees at once.
  const small = await add("volunteer", { amountPaise: 100_00 });
  try {
    expect((await as.admin.put("/settings", { expenseTrusteeAbovePaise: 50_00 })).status).toBe(200);
    expect((await get("manager", small)).canCheck).toBe(false);
    expect((await check("manager", small)).status).toBe(403);
  } finally {
    expect((await as.admin.put("/settings", { expenseTrusteeAbovePaise: limit })).status).toBe(200);
  }
  expect((await check("manager", small)).status).toBe(200);

  // Whoever changed someone else's expense leaves the check to a third person.
  const changed = await add("volunteer", { amountPaise: 300_00 });
  expect((await as.manager.patch(`/expenses/${changed}`, { amountPaise: 350_00 })).status).toBe(200);
  expect((await get("manager", changed)).canCheck).toBe(false);
  expect((await check("manager", changed)).body.error).toBe("own_edit");
  expect((await check("treasurer", changed)).status).toBe(200);
});

test("a change to a checked expense sends it back to be checked, and the history keeps old and new", async () => {
  const e = await add("volunteer", { amountPaise: 200_00, paidFrom: "upi", payPhotoIds: [await upload("volunteer")] });
  expect((await check("manager", e)).status).toBe(200);

  // Saving the same values changes nothing and keeps the check.
  expect((await as.volunteer.patch(`/expenses/${e}`, { amountPaise: 200_00, vendor: tag })).body.reopened).toBeUndefined();
  expect((await get("volunteer", e)).status).toBe("checked");

  const res = await as.volunteer.patch(`/expenses/${e}`, { amountPaise: 250_00 });
  expect(res.body).toEqual({ ok: true, reopened: true });
  const now = await get("volunteer", e);
  expect([now.status, now.amountPaise, now.checkedByPersonId]).toEqual(["open", 250_00, null]);
  const history = (await as.treasurer.get(`/audit?entity=expense&entityId=${e}`)).body as {
    action: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }[];
  const edit = history.find((h) => h.action === "update")!;
  expect(edit.before).toMatchObject({ amountPaise: 200_00, status: "checked" });
  expect(edit.after).toMatchObject({ amountPaise: 250_00, status: "open" });

  // The manager checked it before but did not change it, so may check it again.
  expect((await check("manager", e)).status).toBe(200);
  // Adding a bill afterwards is a change too.
  const billId = await upload("volunteer");
  expect((await as.volunteer.patch(`/expenses/${e}`, { attachmentIds: [billId] })).body.reopened).toBe(true);
  expect((await get("volunteer", e)).attachmentIds).toEqual([billId]);
  // Switching to cash lets go of the payment screenshot.
  await as.volunteer.patch(`/expenses/${e}`, { paidFrom: "cash" });
  expect((await get("volunteer", e)).payPhotoIds).toEqual([]);
  // A volunteer cannot move their expense into someone else's name.
  expect((await as.volunteer.patch(`/expenses/${e}`, { spentBy: id.rekha })).status).toBe(403);
});

test("rejecting: always with a reason, out of the totals, and final", async () => {
  const before = await monthTotal();
  const e = await add("volunteer", { amountPaise: 777_00 });
  expect(await monthTotal()).toBe(before + 777_00);
  expect((await as.manager.post(`/expenses/${e}/reject`, { reason: " " })).status).toBe(400);
  expect((await as.vipul.post(`/expenses/${e}/reject`, { reason: "no" })).status).toBe(403);
  expect((await as.manager.post(`/expenses/${e}/reject`, { reason: "બે વાર નોંધાયો" })).status).toBe(200);
  const gone = await get("volunteer", e);
  expect([gone.status, gone.rejectReason, gone.checkedByPersonId]).toEqual(["rejected", "બે વાર નોંધાયો", id.manager]);
  expect([gone.canEdit, gone.canCheck, gone.canReject]).toEqual([false, false, false]);
  expect(await monthTotal()).toBe(before);
  expect((await as.volunteer.patch(`/expenses/${e}`, { amountPaise: 1_00 })).status).toBe(403);
  expect((await check("trustee", e)).body.error).toBe("not_open");
  expect((await as.trustee.post(`/expenses/${e}/reject`, { reason: "again" })).body.error).toBe("not_open");

  // The spender can take back their own entry until it is checked, but not after.
  const mine = await add("volunteer");
  expect((await as.volunteer.post(`/expenses/${mine}/reject`, { reason: "ભૂલથી નોંધાયો" })).status).toBe(200);
  const checked = await add("volunteer");
  await check("manager", checked);
  expect((await as.volunteer.post(`/expenses/${checked}/reject`, { reason: "x" })).status).toBe(403);
  // A checker can reject a checked one, which takes it out again.
  expect((await as.manager.post(`/expenses/${checked}/reject`, { reason: "બિલ ખોટું" })).status).toBe(200);
});

test("own-pocket money: only checked expenses, never twice, never to oneself, and a pay-back can be cancelled", async () => {
  const startOwed = await owedTo("volunteer");
  const a = await add("volunteer", { paidFrom: "own", amountPaise: 500_00 });
  const b = await add("volunteer", { paidFrom: "own", amountPaise: 300_00 });
  const c = await add("volunteer", { paidFrom: "own", amountPaise: 200_00 });
  const cash = await add("volunteer", { paidFrom: "cash", amountPaise: 400_00 });
  for (const e of [a, b, cash]) expect((await check("manager", e)).status).toBe(200);
  const owed = await owedTo("volunteer");
  expect(owed.readyPaise - startOwed.readyPaise).toBe(800_00);
  expect(owed.waitingPaise - startOwed.waitingPaise).toBe(200_00);

  // A member sees only their own.
  const own = (await as.volunteer.get("/payback")).body;
  expect(own.rows.every((r: { personId: string }) => r.personId === id.volunteer)).toBe(true);
  expect(own.reimbursements.every((r: { personId: string }) => r.personId === id.volunteer)).toBe(true);
  expect((await as.volunteer.get(`/payback/${id.rekha}`)).status).toBe(403);
  expect((await as.volunteer.get(`/payback/${id.volunteer}`)).status).toBe(200);

  const pay = (who: Who, expenseIds: string[], more: Record<string, unknown> = {}) =>
    as[who].post("/payback", { personId: id.volunteer, expenseIds, date: today(), mode: "upi", ...more });
  // Only the treasurer's job.
  expect((await pay("volunteer", [a])).status).toBe(403);
  expect((await pay("manager", [a])).status).toBe(403);
  expect((await pay("trustee", [a])).status).toBe(403);
  // Not before it is checked, not for cash spent from the Gavshala's box, not for a future day, not without a way of paying.
  expect((await pay("treasurer", [c])).body.error).toBe("not_checked");
  expect((await pay("treasurer", [cash])).status).toBe(400);
  expect((await pay("treasurer", [a], { date: daysAgo(-1) })).body.error).toBe("date_in_future");
  expect((await pay("treasurer", [a], { mode: "cheque" })).status).toBe(400);
  expect((await pay("treasurer", [])).status).toBe(400);

  // Part of what is owed can be given back.
  const proof = await upload("treasurer");
  const first = await pay("treasurer", [a], { attachmentIds: [proof], note: tag });
  expect(first.status).toBe(201);
  expect(first.body.amountPaise).toBe(500_00);
  expect((await pay("treasurer", [a])).body.error).toBe("already_paid_back");
  expect((await pay("treasurer", [a, b])).body.error).toBe("already_paid_back");
  expect((await owedTo("volunteer")).readyPaise).toBe(owed.readyPaise - 500_00);

  // Once given back, the expense is fixed: no change, no reject.
  const paid = await get("volunteer", a);
  expect(paid.reimbursementId).toBe(first.body.id);
  expect([paid.canEdit, paid.canReject]).toEqual([false, false]);
  expect((await as.volunteer.patch(`/expenses/${a}`, { amountPaise: 1_00 })).body.error).toBe("already_paid_back");
  expect((await as.manager.patch(`/expenses/${a}`, { note: "x" })).body.error).toBe("already_paid_back");
  expect((await as.trustee.post(`/expenses/${a}/reject`, { reason: "x" })).body.error).toBe("already_paid_back");

  // The member sees it, with the proof; another volunteer cannot open the proof.
  const given = (await as.volunteer.get("/payback")).body.reimbursements.find((r: { id: string }) => r.id === first.body.id);
  expect(given).toMatchObject({ amountPaise: 500_00, mode: "upi", expenseIds: [a], attachmentIds: [proof], status: "ok" });
  expect((await as.volunteer.get(`/files/${proof}`)).status).toBe(200);
  expect((await as.rekha.get(`/files/${proof}`)).status).toBe(403);

  // Cancelling needs a reason, gives the expense back to the owed list, and happens once.
  expect((await as.treasurer.post(`/payback/${first.body.id}/cancel`, { reason: "" })).status).toBe(400);
  expect((await as.manager.post(`/payback/${first.body.id}/cancel`, { reason: "x" })).status).toBe(403);
  expect((await as.treasurer.post(`/payback/${first.body.id}/cancel`, { reason: "ખોટા સભ્યને" })).status).toBe(200);
  expect((await as.treasurer.post(`/payback/${first.body.id}/cancel`, { reason: "again" })).body.error).toBe("already_cancelled");
  expect((await get("volunteer", a)).reimbursementId).toBeNull();
  expect((await owedTo("volunteer")).readyPaise).toBe(owed.readyPaise);
  const both = await pay("treasurer", [a, b]);
  expect(both.body.amountPaise).toBe(800_00);

  // Nobody gives money back to themselves, nor undoes money given to them.
  const mine = await add("treasurer", { paidFrom: "own", amountPaise: 150_00 });
  await check("manager", mine);
  const self = { personId: id.treasurer, expenseIds: [mine], date: today(), mode: "cash" };
  expect((await as.treasurer.post("/payback", self)).body.error).toBe("own_payback");
  const byAdmin = await as.admin.post("/payback", self);
  expect(byAdmin.status).toBe(201);
  expect((await as.treasurer.post(`/payback/${byAdmin.body.id}/cancel`, { reason: "x" })).body.error).toBe("own_payback");
  expect((await as.admin.post(`/payback/${byAdmin.body.id}/cancel`, { reason: "test" })).status).toBe(200);
});

// ---- What people do on the phone

test("a volunteer adds an expense with a bill photo on the phone", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "volunteer");
  await page.goto("/expenses/new");

  const amount = page.getByLabel("કેટલા રૂપિયા");
  // Gujarati digits and Indian commas are understood, and a big amount is written out to catch a wrong zero.
  await amount.fill("૧,૨૫,૦૦૦");
  await expect(amount).toHaveValue("125000");
  await expect(page.getByTestId("amount-words")).toHaveText("₹1,25,000");
  await amount.fill("૧૨૫૦.૫૦");
  await expect(amount).toHaveValue("1250.50");

  await page.getByRole("radio", { name: "ઘાસચારો" }).click();
  await page.getByRole("radio", { name: "વીરડી ગૌશાળા" }).click();
  // The payment screenshot is asked for only when the money did not come from the Gavshala's cash.
  await page.getByRole("radio", { name: "ગૌશાળાની રોકડ" }).click();
  await expect(page.getByText("પેમેન્ટનો સ્ક્રીનશોટ (હોય તો)")).toHaveCount(0);
  await page.getByRole("radio", { name: "UPI" }).click();
  await expect(page.getByText("પેમેન્ટનો સ્ક્રીનશોટ (હોય તો)")).toBeVisible();
  await page.getByRole("radio", { name: "મારા ખિસ્સામાંથી" }).click();
  await page.getByLabel("કોને આપ્યા (દુકાન કે માણસ)").fill(`${tag}-ui`);

  // The bill picker comes first on the form; the payment screenshot picker after it.
  const bills = page.locator("input[type=file]").first();
  const billThumbs = page.getByRole("link", { name: "બિલ", exact: true });
  const save = page.locator("button[type=submit]");
  // Not a picture: said plainly, nothing added.
  await bills.setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByText("ફક્ત ફોટો અથવા PDF ચાલે.")).toBeVisible();
  // The network drops: said plainly, the form stays usable.
  await page.route("**/api/files", (route) => route.abort());
  await bills.setInputFiles({ name: "bill.jpg", mimeType: "image/jpeg", buffer: bill });
  await expect(page.getByText("નેટવર્ક મળતું નથી", { exact: false })).toBeVisible();
  await expect(save).toBeEnabled();
  await page.unroute("**/api/files");

  // A big phone photo is made smaller before it goes, and saving waits while it is on its way.
  const big = await bigPhoto(page);
  // Bigger than the server takes, so it only goes up because it was made smaller first.
  expect(big.length).toBeGreaterThan(5 * 1024 * 1024);
  await page.route("**/api/files", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await bills.setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: big });
  await expect(save).toBeDisabled();
  await expect(save).toHaveText("ફોટો મોકલી રહ્યા છીએ…");
  await expect(billThumbs).toHaveCount(1);
  await expect(save).toBeEnabled();
  await page.unroute("**/api/files");
  // A second photo, then taken away again.
  await bills.setInputFiles({ name: "bill.jpg", mimeType: "image/jpeg", buffer: bill });
  await expect(billThumbs).toHaveCount(2);
  await page.getByRole("button", { name: "ફોટો કાઢો" }).last().click();
  await expect(billThumbs).toHaveCount(1);

  await save.click();
  await page.waitForURL(/\/expenses$/);
  const list = (await as.volunteer.get(`/expenses?month=${today().slice(0, 7)}`)).body as {
    id: string;
    vendor: string;
    amountPaise: number;
    paidFrom: string;
    placeId: string;
    attachmentIds: string[];
    payPhotoIds: string[];
  }[];
  const saved = list.find((e) => e.vendor === `${tag}-ui`)!;
  expect(saved).toMatchObject({ amountPaise: 1250_50, paidFrom: "own", placeId: virdi, payPhotoIds: [] });
  expect(saved.attachmentIds).toHaveLength(1);
  const stored = await page.request.get(`/api/files/${saved.attachmentIds[0]}`);
  expect(stored.status()).toBe(200);
  expect((await stored.body()).length).toBeLessThan(big.length);

  await page.goto(`/expenses/${saved.id}`);
  await expect(page.getByText("₹1,250.50")).toBeVisible();
  await expect(page.getByText("ચેક બાકી").first()).toBeVisible();
  await expect(billThumbs).toHaveCount(1);
  // Only someone else can check it, so there is no check button for the spender.
  await expect(page.getByRole("button", { name: "બરાબર છે, ચેક કર્યું" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("checking, correcting and rejecting on the screen", async ({ page }) => {
  const e = await add("volunteer", { amountPaise: 640_00, vendor: `${tag}-screen` });
  await login(page, "manager");
  await page.goto(`/expenses/${e}`);
  await page.getByRole("button", { name: "બરાબર છે, ચેક કર્યું" }).click();
  await expect(page.getByText("ચેક થયું").first()).toBeVisible();
  await expect(page.locator("dd", { hasText: "ભરત ડાભી" })).toBeVisible();

  // The spender corrects the amount: told first that it will need checking again, then it does.
  await login(page, "volunteer");
  await page.goto(`/expenses/${e}`);
  await page.getByRole("link", { name: "સુધારો", exact: true }).click();
  await expect(page.getByText("સુધારો સાચવશો એટલે તે ફરી ચેક કરવાનો થશે", { exact: false })).toBeVisible();
  await page.getByLabel("કેટલા રૂપિયા").fill("650");
  await page.getByRole("button", { name: "સાચવો" }).click();
  await page.waitForURL(new RegExp(`/expenses/${e}$`));
  await expect(page.getByText("₹650")).toBeVisible();
  await expect(page.getByText("ચેક બાકી").first()).toBeVisible();

  await login(page, "manager");
  await page.goto(`/expenses/${e}`);
  await page.getByRole("button", { name: "આ ખર્ચ રદ કરો" }).click();
  await page.getByRole("button", { name: "હા, રદ કરો" }).click();
  await expect(page.getByText("કારણ જરૂરી છે.")).toBeVisible();
  await page.getByLabel("રદ કરવાનું કારણ લખો").fill("રકમ બે વાર લખાઈ");
  await page.getByRole("button", { name: "હા, રદ કરો" }).click();
  await expect(page.getByText("રદ", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("રકમ બે વાર લખાઈ")).toBeVisible();
  await expect(page.getByRole("link", { name: "સુધારો", exact: true })).toHaveCount(0);
});

test("the treasurer gives own-pocket money back on the screen, and the member sees it", async ({ page }) => {
  const one = await add("volunteer", { paidFrom: "own", amountPaise: 111_11, vendor: `${tag}-p1` });
  const two = await add("volunteer", { paidFrom: "own", amountPaise: 222_00, vendor: `${tag}-p2` });
  for (const e of [one, two]) await check("manager", e);

  await login(page, "treasurer");
  await page.goto(`/expenses/payback/${id.volunteer}`);
  const ticks = page.locator("label:has(input[type=checkbox])");
  await expect(ticks.filter({ hasText: `${tag}-p1` })).toBeVisible();
  // Give back only the first one: untick everything else.
  for (const other of await ticks.filter({ hasNotText: `${tag}-p1` }).all()) await other.click();
  await page.getByRole("radio", { name: "UPI" }).click();
  await page.getByRole("button", { name: "₹111.11 પાછા આપ્યા" }).click();
  await expect(page.getByText("પૈસા પાછા આપ્યાની નોંધ થઈ")).toBeVisible();
  const card = page.locator("li", { hasText: "₹111.11" }).filter({ hasText: "આપ્યા" });
  await expect(card).toBeVisible();
  expect((await get("volunteer", one)).reimbursementId).not.toBeNull();
  expect((await get("volunteer", two)).reimbursementId).toBeNull();

  await card.getByRole("button", { name: "આ નોંધ રદ કરો" }).click();
  await card.getByLabel("રદ કરવાનું કારણ લખો").fill("રકમ ખોટી");
  await card.getByRole("button", { name: "હા, નોંધ રદ કરો" }).click();
  await expect(page.getByText("રકમ ખોટી")).toBeVisible();
  expect((await get("volunteer", one)).reimbursementId).toBeNull();

  // The member finds what is owed to them, and what was given and taken back.
  await login(page, "volunteer");
  await page.goto("/expenses");
  await page.getByRole("link", { name: /મારા પાછા આવવાના પૈસા/ }).click();
  await expect(page.getByText("મને પાછા મળેલા પૈસા")).toBeVisible();
  await expect(page.getByText("રકમ ખોટી")).toBeVisible();
  await expect(page.getByRole("button", { name: "આ નોંધ રદ કરો" })).toHaveCount(0);
});

test("the month's report adds up what counts, and its Excel file keeps Gujarati and plain text", async ({ page }) => {
  const kept = await add("treasurer", { amountPaise: 4321_00, vendor: `${tag}-xl`, note: "=1+1" });
  const dropped = await add("treasurer", { amountPaise: 999_00, vendor: `${tag}-dropped` });
  await as.manager.post(`/expenses/${dropped}/reject`, { reason: "test" });
  const month = today().slice(0, 7);
  const total = await monthTotal();

  await login(page, "treasurer");
  await page.goto(`/expenses/report?month=${month}&scope=all`);
  await expect(page.getByTestId("report-total")).toHaveText(formatRupees(total));
  await expect(page.getByRole("heading", { name: "પ્રકાર પ્રમાણે" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "પૈસા ક્યાંથી" })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Excel ફાઈલ" }).click()]);
  expect(download.suggestedFilename()).toBe(`expenses-${month}.csv`);
  const csv = readFileSync(await download.path()).toString("utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain('"કેટલા રૂપિયા"');
  expect(csv).toContain(`"${tag}-xl"`);
  expect(csv).toContain(`"'=1+1"`);
  expect(csv).toContain('"ઘાસચારો"');
  expect(csv).not.toContain(`${tag}-dropped`);
  expect(kept).toBeTruthy();

  // Months step back and forth, never past this one; an empty month says so.
  await page.getByRole("button", { name: "આગલો મહિનો" }).click();
  await expect(page).not.toHaveURL(new RegExp(`month=${month}`));
  await page.getByRole("button", { name: "પછીનો મહિનો" }).click();
  await expect(page).toHaveURL(new RegExp(`month=${month}`));
  await expect(page.getByRole("button", { name: "પછીનો મહિનો" })).toBeDisabled();
  await page.goto("/expenses/report?month=2020-01&scope=all");
  await expect(page.getByText("આ મહિને કોઈ ખર્ચ નોંધાયો નથી.")).toBeVisible();
});

/** A large, detailed phone photo made in the browser, as a JPEG. */
async function bigPhoto(page: Page): Promise<Buffer> {
  // Written as text because it runs in the browser, which these tests are not type-checked for.
  const b64: string = await page.evaluate(`(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 3200;
    canvas.height = 2400;
    const g = canvas.getContext("2d");
    const img = g.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < img.data.length; i++) img.data[i] = i % 4 === 3 ? 255 : (Math.random() * 255) | 0;
    g.putImageData(img, 0, 0);
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  })()`);
  return Buffer.from(b64, "base64");
}
