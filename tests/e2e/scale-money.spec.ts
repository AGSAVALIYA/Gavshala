import { expect, type Page, test } from "@playwright/test";
import { type Api, apiAs, daysAgo, login, watchErrors } from "./helpers";

// Long money lists: search narrows them, and "show more" brings the next part.
// Every test makes its own rows with a word of its own (TOKEN) and finds them by it,
// so other tests' rows on the same database change nothing here.

test.describe.configure({ mode: "serial" });

const RUN = Date.now().toString(36).slice(-5).replace(/\d/g, (d) => "abcdefghij"[Number(d)]!);
const TOKEN = `scale${RUN}`;
const FODDER = "expense_category:fodder";
/** A month well in the past, so the rows made here do not crowd this month's screens. */
const OLD = daysAgo(45);
const MORE = /વધુ બતાવો/;

const rowsOf = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"] > li`);

test("expenses of a month: search narrows the list and show-more brings the rest", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  for (let i = 0; i < 35; i++) {
    const made = await admin.post("/expenses", {
      date: OLD,
      amountPaise: (1000 + i) * 100,
      categoryId: FODDER,
      paidFrom: "cash",
      note: `${TOKEN} નોંધ`,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
  }
  await login(page, "admin");
  await page.goto(`/expenses?month=${OLD.slice(0, 7)}&q=${TOKEN}`);
  const rows = rowsOf(page, "expense-list");
  await expect(rows).toHaveCount(30);
  await page.getByRole("button", { name: MORE }).click();
  await expect(rows).toHaveCount(35);
  await expect(page.getByRole("button", { name: MORE })).toHaveCount(0);
  // One amount picks out one expense.
  await page.getByRole("searchbox").fill(`${TOKEN} ૧૦૦૭`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("₹1,007");
  await page.getByRole("searchbox").fill(`${TOKEN} nothing-like-this`);
  await expect(page.getByText("આ શોધ સાથે કંઈ મળ્યું નહીં")).toBeVisible();
  expect(errors).toEqual([]);
});

test("donations: pages and search across every month on the server, only what one may see", async ({ page }) => {
  const errors = watchErrors(page);
  const [treasurer, volunteer] = await Promise.all([apiAs("treasurer"), apiAs("volunteer")]);
  for (let i = 0; i < 35; i++) {
    const made = await treasurer.post("/donations", {
      date: OLD,
      amountPaise: (2000 + i) * 100,
      mode: "upi",
      reference: `UTR${TOKEN}${i}`,
      donorName: `${TOKEN} દાતા`,
      village: "વીરડી",
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
  }

  // A page of 30, then the rest; nothing twice, nothing missed.
  const first = await treasurer.get(`/donations/page?scope=all&q=${TOKEN}&limit=30`);
  expect(first.body.items).toHaveLength(30);
  expect(first.body.next).toBeTruthy();
  const second = await treasurer.get(`/donations/page?scope=all&q=${TOKEN}&limit=30&cursor=${encodeURIComponent(first.body.next)}`);
  expect(second.body.items).toHaveLength(5);
  expect(second.body.next).toBeNull();
  const ids = [...first.body.items, ...second.body.items].map((d: { id: string }) => d.id);
  expect(new Set(ids).size).toBe(35);
  // An amount or a word of the reference finds one; % typed is a plain letter, not "anything".
  expect((await treasurer.get(`/donations/page?scope=all&q=${TOKEN}%202007`)).body.items).toHaveLength(1);
  expect((await treasurer.get(`/donations/page?scope=all&q=${encodeURIComponent("%")}${TOKEN}`)).body.items).toHaveLength(0);
  // Without a book: all of these. A volunteer finds none of the treasurer's.
  expect((await treasurer.get(`/donations/page?scope=all&book=none&q=${TOKEN}&limit=200`)).body.items).toHaveLength(35);
  expect((await volunteer.get(`/donations/page?scope=all&q=${TOKEN}`)).body.items).toHaveLength(0);
  // The month's totals come from the server and count these.
  const sums = (await treasurer.get(`/donations/summary?scope=all&month=${OLD.slice(0, 7)}`)).body;
  expect(sums.totalPaise).toBeGreaterThanOrEqual(35 * 2000_00);
  expect(sums.byMode.find((r: { key: string }) => r.key === "upi").paise).toBeGreaterThanOrEqual(35 * 2000_00);
  expect((await treasurer.get("/donations/summary?month=2026-13")).status).toBe(400);

  await login(page, "treasurer");
  await page.goto("/slips/month");
  await page.getByRole("searchbox").fill(TOKEN);
  const rows = rowsOf(page, "donation-list");
  await expect(rows).toHaveCount(30);
  await expect(page.getByText("બધા મહિનામાંથી મળેલું")).toBeVisible();
  await page.getByRole("button", { name: MORE }).click();
  await expect(rows).toHaveCount(35);
  await expect(page.getByRole("button", { name: MORE })).toHaveCount(0);
  await page.getByRole("searchbox").fill(`${TOKEN} 2010`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("₹2,010");
  expect(errors).toEqual([]);
});

test("bank statement: lines a page at a time, the month's totals, and search by words or amount", async ({ page }) => {
  const errors = watchErrors(page);
  const treasurer = await apiAs("treasurer");
  const id = (await treasurer.post("/finance/accounts", { name: `પાનાં ${TOKEN}`, bankName: "Demo Bank" })).body.id as string;
  const month = daysAgo(70).slice(0, 7);
  const rows = Array.from({ length: 40 }, (_, i) => ({
    date: `${month}-${String(1 + (i % 25)).padStart(2, "0")}`,
    description: `${TOKEN} LINE ${i}`,
    refNo: null,
    debitPaise: 0,
    creditPaise: (300 + i) * 100,
    balancePaise: null,
    twin: 1,
  }));
  const sent = await treasurer.post(`/finance/accounts/${id}/import`, { fileName: "scale.csv", rows, importId: null });
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);

  const first = (await treasurer.get(`/finance/accounts/${id}/txns?month=${month}&limit=30`)).body;
  expect(first.txns).toHaveLength(30);
  expect(first.monthCount).toBe(40);
  expect(first.inPaise).toBe(rows.reduce((s, r) => s + r.creditPaise, 0));
  const rest = (await treasurer.get(`/finance/accounts/${id}/txns?month=${month}&limit=30&cursor=${encodeURIComponent(first.next)}`)).body;
  expect(rest.txns).toHaveLength(10);
  expect(rest.next).toBeNull();
  expect(new Set([...first.txns, ...rest.txns].map((x: { id: string }) => x.id)).size).toBe(40);
  // Newest first, across both pages.
  const days = [...first.txns, ...rest.txns].map((x: { date: string }) => x.date);
  expect(days).toEqual([...days].sort().reverse());
  // A search looks in every month: by an amount, and by words.
  const thisMonth = daysAgo(0).slice(0, 7);
  expect((await treasurer.get(`/finance/accounts/${id}/txns?month=${thisMonth}&q=325`)).body.txns).toHaveLength(1);
  expect((await treasurer.get(`/finance/accounts/${id}/txns?month=${thisMonth}&q=line%2033`)).body.txns).toHaveLength(1);
  expect((await (await apiAs("volunteer")).get(`/finance/accounts/${id}/txns?month=${month}`)).status).toBe(403);

  await login(page, "treasurer");
  await page.goto(`/money/accounts/${id}/txns?month=${month}`);
  const list = rowsOf(page, "txn-list");
  await expect(list).toHaveCount(30);
  await page.getByRole("button", { name: MORE }).click();
  await expect(list).toHaveCount(40);
  await page.getByRole("searchbox").fill("LINE 39");
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText(`${TOKEN} LINE 39`);
  expect(errors).toEqual([]);
});

test("pay-backs, cash handovers and aid claims come a page at a time, each page after the last", async () => {
  const [treasurer, volunteer, admin] = await Promise.all([apiAs("treasurer"), apiAs("volunteer"), apiAs("admin")]);
  const readAll = async (api: Api, path: string) => {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let n = 0; n < 50; n++) {
      const out: { status: number; body: { items: { id: string }[]; next: string | null } } = await api.get(
        `${path}${path.includes("?") ? "&" : "?"}limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      expect(out.status).toBe(200);
      expect(out.body.items.length).toBeLessThanOrEqual(2);
      seen.push(...out.body.items.map((x) => x.id));
      cursor = out.body.next;
      if (!cursor) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    return seen;
  };

  // Pay-backs: page by page gives the same as one big page; a member sees only their own.
  const given = await readAll(treasurer, "/payback/given");
  expect(given).toEqual((await treasurer.get("/payback/given?limit=200")).body.items.map((x: { id: string }) => x.id));
  const own = (await volunteer.get("/payback/given?limit=200")).body.items as { personId: string }[];
  const me = (await volunteer.get("/auth/me")).body.personId;
  expect(own.every((r) => r.personId === me)).toBe(true);
  const other = (await treasurer.get("/auth/me")).body.personId;
  expect((await volunteer.get(`/payback/given?personId=${other}`)).status).toBe(403);

  // Handovers already settled; a volunteer sees only their own.
  const settled = await readAll(treasurer, "/cash/handovers");
  expect(settled).toEqual((await treasurer.get("/cash/handovers?limit=200")).body.items.map((x: { id: string }) => x.id));
  const mine = (await volunteer.get("/cash/handovers?limit=200")).body.items as { personId: string; status: string }[];
  expect(mine.every((h) => h.personId === me && h.status !== "open")).toBe(true);

  // Aid claims: waiting and done never mix; one claim can be read alone; the totals come with each page.
  const done = (await admin.get("/aid/claims?status=done&limit=200")).body;
  expect(done.items.every((c: { status: string }) => c.status !== "applied")).toBe(true);
  expect(typeof done.totals.receivedPaise).toBe("number");
  const waiting = (await admin.get("/aid/claims?status=applied&limit=200")).body.items as { id: string; status: string }[];
  expect(waiting.every((c) => c.status === "applied")).toBe(true);
  expect(await readAll(admin, "/aid/claims")).toHaveLength(done.totals.count);
  const any = done.items[0] ?? waiting[0];
  if (any) expect((await admin.get(`/aid/${any.id}`)).body.id).toBe(any.id);
  // The new-claim form asks whether days are already claimed: every claim's own days are.
  const held = waiting[0] ?? done.items.find((c: { status: string }) => c.status === "received");
  if (held) {
    const c = held as unknown as { fromDate: string; toDate: string; placeId: string | null };
    const asked = await admin.get(`/aid/taken?from=${c.fromDate}&to=${c.toDate}${c.placeId ? `&placeId=${c.placeId}` : ""}`);
    expect(asked.body).toEqual({ taken: true });
  }
  expect((await admin.get("/aid/taken?from=2026-02-01&to=2026-01-01")).status).toBe(400);
  expect((await admin.get("/aid/taken?from=1990-01-01&to=1990-01-31")).body).toEqual({ taken: false });
  expect((await admin.get("/aid/nope")).status).toBe(404);
  // A broken cursor starts from the beginning rather than failing.
  expect((await admin.get("/aid/claims?cursor=broken")).status).toBe(200);
});

test("books, cash, cattle entries, closed FDs and the salary list: search, filters and folds on screen", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "admin");

  // A slip number finds the book that holds it.
  await page.goto("/slips/books");
  const books = rowsOf(page, "book-list");
  await expect.poll(() => books.count()).toBeGreaterThan(1);
  await page.goto("/slips/books?q=250");
  await expect(books).toHaveCount(1);
  await expect(books.first()).toContainText("201");

  // Cattle entries: only those that left.
  await page.goto("/cattle/entries");
  await page.getByRole("radio", { name: "ગયેલાં" }).click();
  await expect(page).toHaveURL(/sign=-1/);
  const signs = page.locator('main a[href^="/cattle/entries/"] > span:first-child');
  await expect.poll(async () => {
    const all = await signs.allTextContents();
    return all.length > 0 && all.every((s) => s.startsWith("−"));
  }).toBe(true);

  // Closed FDs fold away until opened.
  await page.goto("/money");
  const fold = page.locator("details", { hasText: "બંધ થયેલી FD" });
  await expect(fold).toBeVisible();
  await expect(fold.locator('a[href^="/money/fd/"]').first()).toBeHidden();
  await fold.locator("summary").click();
  await expect(fold.locator('a[href^="/money/fd/"]').first()).toBeVisible();

  // The salary list narrowed to one worker by name.
  const salary = (await (await apiAs("admin")).get("/salary")).body;
  const people = (await (await apiAs("admin")).get("/people")).body as { id: string; name: string }[];
  const worker = people.find((p) => p.id === salary.staff[0]?.personId);
  if (worker) {
    await page.goto(`/pay?q=${encodeURIComponent(worker.name)}`);
    await expect(rowsOf(page, "pay-list")).toHaveCount(1);
    await expect(rowsOf(page, "pay-list").first()).toContainText(worker.name);
  }

  // Cash with each person: the list of holders stays complete without a search.
  await page.goto("/slips/cash");
  await expect(page.getByTestId("cash-total")).toBeVisible();
  expect(errors).toEqual([]);
});
