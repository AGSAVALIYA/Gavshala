// Takes a phone-sized picture of every screen, and a few computer-sized ones, into docs/screenshots.
// Needs the dev server running with demo data (`npm run dev`, `npm run seed`)
// and Playwright available (`npx playwright install chromium` on your own computer).
//   node scripts/screenshots.cjs
const { chromium } = require("playwright");
const path = require("node:path");

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const OUT = process.env.OUT ?? path.join(__dirname, "..", "docs", "screenshots");
const SCALE = Number(process.env.SCALE ?? 2);
const PIN = "246810";

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    deviceScaleFactor: SCALE,
    locale: "gu-IN",
  });
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => {
    // Asking "who am I?" before login is answered with 401; that one is expected.
    if (m.type() === "error" && !m.text().includes("status of 401")) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(String(e)));

  const shot = async (name, full = true) => {
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    // A screen scrolled by typing would show its sticky header in the middle of a full-page picture.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
    console.log("saved", name);
  };
  const go = async (to) => {
    await page.goto(BASE + to);
    await page.waitForLoadState("networkidle");
  };
  const openRow = async (text) => {
    await page.getByRole("link", { name: new RegExp(text) }).first().click();
    await page.waitForLoadState("networkidle");
  };

  // Before login
  await go("/login");
  await page.locator("input").fill("9000000001");
  await shot("01-login-phone", false);
  await page.keyboard.press("Enter");
  await page.keyboard.type("246");
  await shot("02-login-pin", false);
  await page.keyboard.type("810");
  await page.waitForURL(BASE + "/");

  // After login, as the admin
  await shot("03-home");
  // The phone menu (☰ in the header)
  await page.getByRole("button", { name: "મેનુ ખોલો" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "03b-phone-menu.png") });
  console.log("saved", "03b-phone-menu");
  await page.keyboard.press("Escape");
  await go("/people");
  await shot("04-members");
  await openRow("સંજય");
  await shot("05-member");
  await page.getByRole("link", { name: /સુધારો|Edit/ }).first().click();
  await shot("06-member-edit");
  await go("/people/new");
  await shot("07-member-add");
  await go("/teams");
  await shot("08-mandals");
  await openRow("ધૂન મંડળ 1");
  await shot("09-mandal");
  await page.getByRole("link", { name: /સુધારો|Edit/ }).first().click();
  await shot("10-mandal-edit");
  await go("/settings");
  await shot("11-settings");
  await go("/settings/places");
  await shot("12-places");
  await go("/settings/roles");
  await shot("13-roles");
  await openRow("વ્યવસ્થાપક");
  await shot("14-role-edit");
  await go("/history");
  await shot("15-history", false);
  await go("/me");
  await shot("16-me");
  await go("/change-pin");
  await shot("17-change-pin", false);

  // Cattle count
  await go("/cattle");
  await shot("22-cattle");
  await go("/cattle/in");
  await page.getByRole("radio", { name: "વાછરડાં" }).click();
  await page.getByRole("button", { name: "વધુ" }).click();
  await page.getByRole("radio", { name: "જન્મ" }).click();
  await shot("23-cattle-came");
  await go("/cattle/out");
  await page.getByRole("radio", { name: "મૃત્યુ" }).click();
  await shot("24-cattle-left");
  await go("/cattle/move");
  await shot("25-cattle-move");
  await go("/cattle/entries");
  await shot("26-cattle-entries", false);
  await page.getByRole("link", { name: /રદ થયેલી/ }).first().click();
  await shot("27-cattle-entry-cancelled");
  await go("/cattle/report");
  await shot("28-cattle-report");
  await go("/settings/lists");
  await shot("29-lists");
  await go("/settings/lists/expense_category");
  await shot("29b-list-expense-kinds");
  await go("/settings/aid");
  await shot("30-aid", false);

  // Expenses
  await go("/expenses");
  await shot("31-expenses");
  await page.getByRole("link", { name: /18,500/ }).click();
  await shot("32-expense");
  await go("/expenses/new");
  await page.locator("input").first().fill("1250");
  await page.getByRole("radio", { name: "ઘાસચારો" }).click();
  await page.getByRole("radio", { name: "મારા ખિસ્સામાંથી" }).click();
  await shot("33-expense-add");
  await go("/expenses/report");
  await shot("34-expense-report");

  // Who looks after what, and the organisation chart
  await go("/duties");
  await shot("35-duties");
  await go("/duties/new");
  await page.locator("input").first().fill("ગોબર અને ખાતર");
  await shot("36-duty-add");
  await go("/people/chart");
  await shot("37-org-chart");
  await page.getByRole("button", { name: "બધું ખોલો" }).click();
  await shot("37b-org-chart-open");

  // Receipt books, as the admin sees them: every book, the month's donations, everyone's cash
  await go("/slips/books");
  await shot("44-books");
  await go("/slips/month");
  await shot("45-donations-month", false);
  await go("/slips/cash");
  await shot("46-cash-all");

  // Programs and events: the list, one big event, its account, and what was announced
  await go("/events");
  await shot("47-events");
  await openRow("ગૌ ભક્તિ મહોત્સવ");
  await shot("48-event");
  await page.getByRole("link", { name: /પૂરો હિસાબ/ }).click();
  await shot("49-event-account");
  await page.goBack();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: /જાહેર કરેલા/ }).click();
  await shot("50-pledges");
  await page.goBack();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: /કામ ઉમેરો/ }).click();
  await page.locator("input").first().fill("પ્રસાદ વહેંચણી");
  await page.getByRole("checkbox").nth(1).check();
  await page.getByRole("checkbox").nth(3).check();
  await shot("51-event-duty-add");

  // Bank accounts and FDs
  await go("/money");
  await shot("52-money");
  await openRow("મુખ્ય ખાતું");
  await page.getByRole("button", { name: /આજનું બેલેન્સ લખો/ }).click();
  await page.locator("form input").first().fill("495800");
  await shot("53-bank-account");
  await go("/money");
  await openRow("40218800157");
  await shot("54-fd");
  await go("/money/fd/new");
  await page.locator("form input").nth(0).fill("સ્ટેટ બેંક ઓફ ઇન્ડિયા");
  await page.locator("form input").nth(1).fill("150000");
  await shot("55-fd-add");

  // Bank statement: what was uploaded, and the check before adding a new file
  await go("/money");
  await openRow("મુખ્ય ખાતું");
  await page.getByRole("link", { name: /આવક-જાવક/ }).click();
  await shot("63-statement");
  await go("/money");
  await openRow("ઘાસચારા ખાતું");
  await page.getByRole("link", { name: /બેંક સ્ટેટમેન્ટ ચડાવો/ }).click();
  await page.locator('input[type="file"]').setInputFiles(path.join(__dirname, "demo-statement.csv"));
  await page.getByRole("button", { name: /નવી એન્ટ્રી ઉમેરો/ }).waitFor();
  await shot("64-statement-upload");

  // Salaries: the month for everyone, one worker, recording a payment
  await go("/pay");
  await shot("59-pay");
  await openRow("લાલજી");
  await shot("60-pay-person");
  await page.getByRole("link", { name: /પગાર આપ્યો તે નોંધો/ }).click();
  await page.getByRole("radio", { name: "રોકડ" }).click();
  await shot("61-pay-give");

  // Equipment of the places, the mandals and the trust
  await go("/things");
  await shot("56-things");
  await go("/things/new");
  await page.locator("form input").first().fill("ઘાસ કાપવાનું મશીન");
  await page.getByRole("radio", { name: "મશીન" }).click();
  await page.getByRole("radio", { name: /નંદીશાળા/ }).click();
  await shot("57-thing-add");
  await go("/teams");
  await openRow("ધૂન મંડળ 1");
  await shot("58-team-things");

  // The same home screen in English
  await page.evaluate(() => localStorage.setItem("gs_lang", "en"));
  await go("/");
  await shot("18-home-english");
  await go("/people");
  await shot("19-members-english", false);

  // What a volunteer sees: fewer tiles, hidden numbers stay hidden
  await context.clearCookies();
  await page.evaluate(() => {
    localStorage.clear();
  });
  await go("/login");
  await page.locator("input").fill("9000000009");
  await page.keyboard.press("Enter");
  await page.keyboard.type(PIN);
  await page.waitForURL(BASE + "/");
  await shot("20-home-volunteer");
  await go("/people");
  await openRow("કાજલ");
  await shot("21-member-hidden-number");

  // Receipt books, as a volunteer with a book sees them
  await context.clearCookies();
  await page.evaluate(() => {
    localStorage.clear();
  });
  await go("/login");
  await page.locator("input").fill("9000000006");
  await page.keyboard.press("Enter");
  await page.keyboard.type(PIN);
  await page.waitForURL(BASE + "/");
  await go("/slips");
  await shot("38-slips-home");
  await openRow("બુક 1");
  await shot("39-slip-book");
  await page.getByRole("link", { name: /ભરો/ }).click();
  await page.locator("input").first().fill("501");
  await page.getByRole("radio", { name: "રોકડ" }).click();
  await page.locator("input").nth(1).fill("રમેશભાઈ સાવલિયા");
  await page.locator("input").nth(2).fill("વીરડી");
  await page.getByRole("radio", { name: "ઘાસચારો" }).click();
  await shot("40-slip-add");
  await page.goBack();
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: /^પાવતી નં. 62:/ }).click();
  await page.waitForSelector("main img");
  await shot("41-slip");
  await go("/slips/cash");
  await shot("42-cash-mine");
  await go("/slips/cash/give");
  await page.getByRole("button", { name: /બધી/ }).click();
  await shot("43-cash-give");

  // A paid worker sees only their own salary, from "my details"
  await context.clearCookies();
  await page.evaluate(() => {
    localStorage.clear();
  });
  await go("/login");
  await page.locator("input").fill("9000000004");
  await page.keyboard.press("Enter");
  await page.keyboard.type(PIN);
  await page.waitForURL(BASE + "/");
  await go("/me");
  await page.getByRole("link", { name: "મારો પગાર" }).click();
  await shot("62-my-pay");

  // Payment photos and giving own-pocket money back
  const loginAs = async (phone) => {
    await context.clearCookies();
    await go("/login");
    await page.evaluate(() => localStorage.clear());
    await go("/login");
    await page.locator("input").fill(phone);
    await page.keyboard.press("Enter");
    await page.keyboard.type(PIN);
    await page.waitForURL(BASE + "/");
  };
  const attach = async (file, nth = 0) => {
    const before = await page.locator('img[src^="/api/files/"]').count();
    // Each picker has one input for a photo or PDF; on a touch screen a second one opens the camera.
    await page.locator('input[type="file"]:not([capture])').nth(nth).setInputFiles(path.join(__dirname, file));
    await page.locator('img[src^="/api/files/"]').nth(before).waitFor();
  };
  await loginAs("9000000003");
  await go("/expenses");
  await shot("65-expenses-payback-card", false);
  await go("/expenses/payback");
  await shot("66-payback");
  await openRow("જયેશ");
  await page.getByRole("radio", { name: "UPI" }).click();
  await attach("demo-upi.jpg");
  await shot("67-payback-give");
  const paidBack = await page.evaluate(
    async () => (await (await fetch("/api/payback")).json()).reimbursements.find((r) => r.status !== "cancelled" && r.expenseIds.length).expenseIds[0],
  );
  await go(`/expenses/${paidBack}`);
  await shot("68-expense-paid-back");
  await go("/expenses/new");
  await page.locator("form input").first().fill("1850");
  await page.getByRole("radio", { name: "UPI" }).click();
  await attach("demo-upi.jpg", 1);
  await page.getByText("પેમેન્ટનો સ્ક્રીનશોટ (હોય તો)").scrollIntoViewIfNeeded();
  await shot("69-expense-pay-photo");
  await go("/slips/new");
  await page.locator("form input").first().fill("5001");
  await page.getByRole("radio", { name: "ચેક" }).click();
  await attach("demo-cheque.jpg");
  await shot("70-slip-pay-photo");
  await loginAs("9000000006");
  await go("/expenses");
  await page.getByRole("link", { name: /મારા પાછા આવવાના પૈસા/ }).click();
  await page.waitForLoadState("networkidle");
  await shot("71-my-payback");

  // Land, the map, government aid claims, photos on cattle entries, WhatsApp messages
  const mapReady = async (p = page) => {
    await p.waitForSelector(".leaflet-tile-loaded");
    await p.waitForLoadState("networkidle");
    await p.waitForTimeout(900);
  };
  const api = (to) => page.evaluate(async (to) => (await fetch(`/api${to}`)).json(), to);
  await loginAs("9000000004");
  await go("/land");
  await mapReady();
  await shot("72-land");
  await openRow("ગૌશાળાની મુખ્ય જમીન");
  await shot("73-land-parcel");
  await page.getByRole("link", { name: "હદ સુધારો" }).click();
  await page.waitForSelector(".leaflet-marker-draggable");
  await mapReady();
  await shot("73b-land-boundary");
  await go("/land/new");
  await page.getByRole("radio", { name: "નંદીશાળા" }).click();
  await page.locator("label", { hasText: "જમીનનું નામ" }).locator("input").fill("પાછળનો વાડો");
  await page.locator("label", { hasText: "માપ" }).locator("input").first().fill("2.5");
  await page.getByRole("button", { name: "ઉપયોગ ઉમેરો" }).click();
  await page.getByPlaceholder("માપ").fill("1");
  await shot("74-land-add");
  await go("/cattle/aid");
  await shot("76-aid-claims");
  const awaited = (await api("/aid")).find((c) => c.status === "applied");
  await go(`/cattle/aid/${awaited.id}`);
  await page.getByRole("button", { name: "પૈસા આવ્યા" }).click();
  await shot("77-aid-claim-money-came");
  await go("/cattle/aid/new");
  await page.locator("p.text-4xl").waitFor();
  await shot("78-aid-claim-add");
  await go("/cattle/in");
  await page.getByRole("radio", { name: "બહારથી લાવ્યા" }).click();
  await attach("demo-cow.jpg");
  await shot("79-cattle-came-photo");
  const withPhoto = (await api("/cattle/entries?limit=40")).find((e) => e.attachmentIds.length);
  await go(`/cattle/entries/${withPhoto.id}`);
  await shot("80-cattle-entry-photo");
  await loginAs("9000000001");
  const places = await api("/places");
  await go(`/settings/places/${places[0].id}`);
  await mapReady();
  await shot("75-place-on-map");
  const month = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7);
  const thanked = (await api(`/donations?month=${month}&scope=all`)).find((d) => d.phone && d.donorName && d.status === "ok");
  await go(`/slips/d/${thanked.id}`);
  await shot("81-slip-thank-on-whatsapp");

  // Bills full screen inside the app: a PDF drawn page by page, and a photo of a paper slip
  const lastMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const spent = [...(await api(`/expenses?scope=all&month=${month}`)), ...(await api(`/expenses?scope=all&month=${lastMonth}`))];
  const pdfBill = spent.find((e) => e.vendor === "જય અંબે હાર્ડવેર" && e.attachmentIds.length);
  await go(`/expenses/${pdfBill.id}`);
  await page.getByRole("link", { name: "બિલ", exact: true }).first().click();
  await page.locator("canvas[data-drawn]").first().waitFor();
  await page.screenshot({ path: path.join(OUT, "82-bill-pdf-viewer.png") });
  console.log("saved", "82-bill-pdf-viewer");
  await page.goBack();
  const book7 = (await api("/slips/books")).find((b) => b.bookNo === "7");
  const slip = (await api(`/slips/books/${book7.id}`)).slips.find((d) => d.attachmentIds.length);
  await go(`/slips/d/${slip.id}`);
  await page.getByRole("link", { name: "પાવતીનો ફોટો" }).first().click();
  await page.getByTestId("file-viewer-image").waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "83-slip-photo-viewer.png") });
  console.log("saved", "83-slip-photo-viewer");

  // The same app on a computer screen: menu down the left, totals beside the list
  const desk = await browser.newContext({ viewport: { width: 1366, height: 800 }, deviceScaleFactor: SCALE, locale: "gu-IN" });
  const wide = await desk.newPage();
  wide.on("pageerror", (e) => problems.push(String(e)));
  await wide.goto(BASE + "/login");
  await wide.locator("input").fill("9000000001");
  await wide.keyboard.press("Enter");
  await wide.keyboard.type(PIN);
  await wide.waitForURL(BASE + "/");
  for (const [name, to] of [
    ["desktop-1-home", "/"],
    ["desktop-2-expenses", "/expenses"],
    ["desktop-3-cattle", "/cattle"],
    ["desktop-4-bank", "/money"],
    ["desktop-5-cattle-report", "/cattle/report"],
    ["desktop-6-expense-form", "/expenses/new"],
    ["desktop-7-land", "/land"],
    // Long lists are tables on a computer: headers that sort, numbered pages.
    ["desktop-8-people", "/people"],
    ["desktop-9-donations", "/slips/month"],
    ["desktop-10-org-chart", "/people/chart"],
  ]) {
    await wide.goto(BASE + to);
    if (to === "/land") await mapReady(wide);
    await wide.waitForLoadState("networkidle");
    await wide.evaluate(() => document.fonts.ready);
    await wide.waitForTimeout(350);
    await wide.screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log("saved", name);
  }

  await browser.close();
  if (problems.length) {
    console.log("\nBrowser errors:\n" + [...new Set(problems)].join("\n"));
    process.exitCode = 1;
  }
})();
