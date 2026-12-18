import { expect, type Page, test } from "@playwright/test";
import { type Api, apiAs, daysAgo, login, watchErrors } from "./helpers";

// Long lists, one way everywhere: on a computer a table whose headers sort, with numbered pages and
// a choice of rows per page; on a phone cards with an order to choose, that load more while scrolling
// and keep their place after opening one. Every test makes its own rows, named with TOKEN, and finds
// them by it, so what other tests left in the shared database changes nothing here.

test.describe.configure({ mode: "serial" });

const RUN = Date.now().toString(36).slice(-5).replace(/\d/g, (d) => "abcdefghij"[Number(d)]!);
const TOKEN = `tbl${RUN}`;
/** A month in the past, so these rows do not crowd this month's screens. */
const OLD = daysAgo(50);
const MORE = /વધુ બતાવો/;
const pad = (n: number) => String(n).padStart(2, "0");

/** 32 members named "<TOKEN> 01" … "<TOKEN> 32", made once for the whole file. */
let peopleMade = false;
async function makePeople(admin: Api) {
  if (peopleMade) return;
  for (let i = 1; i <= 32; i++) {
    const r = await admin.post("/people", { name: `${TOKEN} ${pad(i)}`, kind: "volunteer" });
    expect(r.status).toBe(201);
  }
  peopleMade = true;
}

/** 35 donations of this test, with amounts out of order (₹3,000 + a shuffled 0…34). */
let donationsMade = false;
const AMOUNTS = Array.from({ length: 35 }, (_, i) => 3000 + ((i * 13) % 35));
async function makeDonations(treasurer: Api) {
  if (donationsMade) return;
  for (const [i, rupees] of AMOUNTS.entries()) {
    const r = await treasurer.post("/donations", {
      date: OLD,
      amountPaise: rupees * 100,
      mode: "upi",
      reference: `UTR${TOKEN}${i}`,
      donorName: `${TOKEN} દાતા ${pad(i)}`,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }
  donationsMade = true;
}

/** Scrolls the way a finger does (the page only loads more while a person scrolls, not when it jumps by itself). */
async function swipeDown(page: Page) {
  await page.evaluate('window.dispatchEvent(new Event("touchmove")); window.scrollBy(0, window.innerHeight * 3)');
}

test("the server sorts a paged list only in the ways it allows, and the cursor keeps the order", async () => {
  const treasurer = await apiAs("treasurer");
  await makeDonations(treasurer);
  const base = `/donations/page?scope=all&q=${TOKEN}`;
  // Smallest first, in pages of 10: every one once, each page carrying on from the last.
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const r = await treasurer.get(`${base}&sort=amount&dir=asc&limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    expect(r.status).toBe(200);
    seen.push(...r.body.items.map((d: { amountPaise: number }) => d.amountPaise / 100));
    cursor = r.body.next;
  } while (cursor);
  expect(seen).toEqual([...AMOUNTS].sort((a, b) => a - b));
  // Biggest first.
  const desc = (await treasurer.get(`${base}&sort=amount&dir=desc&limit=3`)).body.items.map((d: { amountPaise: number }) => d.amountPaise);
  expect(desc).toEqual([3034_00, 3033_00, 3032_00]);
  // By name, A to Z and back.
  const names = (await treasurer.get(`${base}&sort=name&dir=asc&limit=2`)).body.items.map((d: { donorName: string }) => d.donorName);
  expect(names).toEqual([`${TOKEN} દાતા 00`, `${TOKEN} દાતા 01`]);
  // Anything not on the list is the usual order (newest first), never an error.
  const usual = (await treasurer.get(`${base}&limit=5`)).body.items.map((d: { id: string }) => d.id);
  for (const sort of ["amount_paise", "donor_name; drop table donations", "__proto__", "id"]) {
    const r = await treasurer.get(`${base}&sort=${encodeURIComponent(sort)}&dir=asc&limit=5`);
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(5);
  }
  expect((await treasurer.get(`${base}&sort=nothing&dir=sideways&limit=5`)).body.items.map((d: { id: string }) => d.id)).toEqual(usual);
  // A cursor made for one order means nothing in another: the list starts again from its top.
  const byDate = await treasurer.get(`${base}&limit=5`);
  const restart = await treasurer.get(`${base}&sort=amount&dir=asc&limit=5&cursor=${encodeURIComponent(byDate.body.next)}`);
  expect(restart.body.items[0].amountPaise).toBe(3000_00);

  // The other paged lists take an order too.
  const admin = await apiAs("admin");
  const counts = (await admin.get("/cattle/entries?sort=count&dir=asc&limit=20")).body.map((e: { count: number }) => e.count);
  expect(counts).toEqual([...counts].sort((a, b) => a - b));
  const oldest = (await admin.get("/audit?dir=asc&limit=5")).body.map((e: { at: number }) => e.at);
  expect(oldest).toEqual([...oldest].sort((a, b) => a - b));
  const newest = (await admin.get("/audit?limit=5")).body.map((e: { at: number }) => e.at);
  expect(newest[0]).toBeGreaterThanOrEqual(oldest[0]);
  for (const path of ["/payback/given?sort=amount&dir=asc", "/cash/handovers?sort=amount", "/aid/claims?status=done&sort=amount&dir=asc", "/events?limit=5&sort=name&dir=asc"]) {
    expect((await admin.get(path)).status, path).toBe(200);
  }
  await Promise.all([treasurer.dispose(), admin.dispose()]);
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1366, height: 900 }, isMobile: false, hasTouch: false });

  test("members: a table whose headers sort, pages with numbers, and rows per page", async ({ page }) => {
    const errors = watchErrors(page);
    const admin = await apiAs("admin");
    await makePeople(admin);
    await login(page, "admin");
    await page.goto("/people");
    await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(TOKEN);
    const table = page.locator("main table");
    const rows = table.locator("tbody tr");
    const pager = page.getByRole("navigation", { name: "પાનાં" });
    await expect(rows).toHaveCount(25);
    await expect(pager).toContainText("32 માંથી 1–25");
    // A to Z by name to start with; the header says so.
    const nameHead = table.locator("th", { hasText: "નામ" });
    await expect(nameHead).toHaveAttribute("aria-sort", "ascending");
    await expect(rows.first()).toContainText(`${TOKEN} 01`);
    // Pressing the header turns the order round, and the link remembers it.
    await nameHead.getByRole("button").click();
    await expect(nameHead).toHaveAttribute("aria-sort", "descending");
    await expect(rows.first()).toContainText(`${TOKEN} 32`);
    await expect(page).toHaveURL(/sort=name&dir=desc/);
    // The next page holds the rest.
    await pager.getByRole("button", { name: "આગળ" }).click();
    await expect(rows).toHaveCount(7);
    await expect(pager).toContainText("32 માંથી 26–32");
    await expect(pager.getByRole("button", { name: "પાનું 2" })).toHaveAttribute("aria-current", "page");
    await expect(rows.first()).toContainText(`${TOKEN} 07`);
    await expect(page).toHaveURL(/page=2/);
    // More rows per page: one page again.
    await pager.getByRole("combobox").selectOption("50");
    await expect(rows).toHaveCount(32);
    await expect(pager).toContainText("32 માંથી 1–32");
    await expect(pager.getByRole("button", { name: "પાછળ" })).toBeDisabled();
    // A press anywhere on a row opens it; back comes to the same order.
    await rows.nth(1).locator("td").nth(1).click();
    await expect(page).toHaveURL(/\/people\/[^/]+$/);
    await page.goBack();
    await expect(page).toHaveURL(/sort=name&dir=desc/);
    await admin.dispose();
    expect(errors).toEqual([]);
  });

  test("month's donations: the server sorts by the header and sends the next page", async ({ page }) => {
    const errors = watchErrors(page);
    const treasurer = await apiAs("treasurer");
    await makeDonations(treasurer);
    await login(page, "treasurer");
    await page.goto(`/slips/month?q=${TOKEN}`);
    const table = page.locator("main table");
    const rows = table.locator("tbody tr");
    const pager = page.getByRole("navigation", { name: "પાનાં" });
    await expect(rows).toHaveCount(25);
    await expect(pager).toContainText("1–25");
    // Biggest first, then smallest first.
    const amountHead = table.locator("th", { hasText: "રકમ" });
    await amountHead.getByRole("button").click();
    await expect(amountHead).toHaveAttribute("aria-sort", "descending");
    await expect(rows.first()).toContainText("₹3,034");
    await amountHead.getByRole("button").click();
    await expect(amountHead).toHaveAttribute("aria-sort", "ascending");
    await expect(rows.first()).toContainText("₹3,000");
    await expect(page).toHaveURL(/sort=amount&dir=asc/);
    // The second page comes from the server, in the same order.
    await pager.getByRole("button", { name: "આગળ" }).click();
    await expect(rows).toHaveCount(10);
    await expect(rows.first()).toContainText("₹3,025");
    await expect(pager).toContainText("26–35");
    await expect(pager.getByRole("button", { name: "આગળ" })).toBeDisabled();
    await pager.getByRole("button", { name: "પાનું 1" }).click();
    await expect(rows.first()).toContainText("₹3,000");
    // Fifty a page: all of them at once.
    await pager.getByRole("combobox").selectOption("50");
    await expect(rows).toHaveCount(35);
    // A row opens the donation.
    await rows.first().getByRole("link").click();
    await expect(page).toHaveURL(/\/slips\/d\//);
    await treasurer.dispose();
    expect(errors).toEqual([]);
  });
});

test("phone: the order to choose, kept in the link", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  await makePeople(admin);
  await login(page, "admin");
  await page.goto("/people");
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(TOKEN);
  const rows = page.locator("main ul > li");
  await expect(rows.first()).toContainText(`${TOKEN} 01`);
  // No table on a phone: cards, and the order as a choice of its own.
  await expect(page.locator("main table")).toHaveCount(0);
  const order = page.getByRole("combobox", { name: "ક્રમ" });
  await order.selectOption({ label: "નામ: જ્ઞ થી ક" });
  await expect(rows.first()).toContainText(`${TOKEN} 32`);
  await expect(page).toHaveURL(/sort=name&dir=desc/);
  await page.reload();
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(TOKEN);
  await expect(rows.first()).toContainText(`${TOKEN} 32`);
  await expect(order).toHaveValue("name:desc");

  // The month's donations: sorted by the server, biggest first.
  const treasurer = await apiAs("treasurer");
  await makeDonations(treasurer);
  await login(page, "treasurer");
  await page.goto(`/slips/month?q=${TOKEN}`);
  const slips = page.locator('[data-testid="donation-list"] > li');
  await expect(slips).toHaveCount(30);
  await page.getByRole("combobox", { name: "ક્રમ" }).selectOption({ label: "રકમ: મોટી પહેલાં" });
  await expect(slips.first()).toContainText("₹3,034");
  await expect(slips.nth(1)).toContainText("₹3,033");
  await Promise.all([admin.dispose(), treasurer.dispose()]);
  expect(errors).toEqual([]);
});

test("phone: more cards come while scrolling, and back returns to the same place", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  await makePeople(admin);
  await login(page, "admin");
  await page.goto("/people");
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(TOKEN);
  const rows = page.locator("main ul > li");
  await expect(rows).toHaveCount(30);
  // A page that is only drawn does not load more by itself.
  await page.waitForTimeout(300);
  await expect(rows).toHaveCount(30);
  // Scrolling down brings the rest without pressing anything.
  await expect(async () => {
    await swipeDown(page);
    await expect(rows).toHaveCount(32, { timeout: 500 });
  }).toPass();
  await expect(page.getByRole("button", { name: MORE })).toHaveCount(0);

  // Open one far down, then go back: the cards are all there and the page is where it was.
  const far = rows.filter({ hasText: `${TOKEN} 31` });
  await far.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/people\/[^/]+$/);
  await page.goBack();
  await expect(rows).toHaveCount(32);
  await expect.poll(async () => Number(await page.evaluate("window.scrollY"))).toBeGreaterThan(500);
  await expect(far).toBeInViewport();

  // A list the server sends in parts does the same.
  const treasurer = await apiAs("treasurer");
  await makeDonations(treasurer);
  await login(page, "treasurer");
  await page.goto(`/slips/month?q=${TOKEN}`);
  const slips = page.locator('[data-testid="donation-list"] > li');
  await expect(slips).toHaveCount(30);
  await expect(async () => {
    await swipeDown(page);
    await expect(slips).toHaveCount(35, { timeout: 1000 });
  }).toPass();
  await Promise.all([admin.dispose(), treasurer.dispose()]);
  expect(errors).toEqual([]);
});
