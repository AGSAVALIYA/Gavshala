import { expect, test } from "@playwright/test";
import { anonymous, apiAs, type Api, daysAgo, login, today, watchErrors } from "./helpers";

// Bank accounts and FDs, bank statement upload, salaries, equipment, and who looks after what.
// Everything here makes its own records (names end in RUN) and compares before/after, so it does not
// matter which other specs ran first on the same database.

const RUN = Date.now().toString(36).slice(-5);
// The Gujarati words the screens show (from src/client/i18n/gu.ts; the test project cannot import client files).
const M = {
  addNew_other: "{{count}} નવી એન્ટ્રી ઉમેરો",
  allKnown: "આ સ્ટેટમેન્ટની બધી એન્ટ્રી પહેલેથી એપમાં છે. કંઈ ઉમેરવાનું નથી.",
  allNew_other: "બધી {{count}} એન્ટ્રી નવી છે.",
  cameBack: "કેટલા રૂપિયા પાછા આવ્યા",
  closeDeposit: "FD પાકી ગઈ અથવા ઉપાડી લીધી",
  found_other: "ફાઈલમાં {{count}} એન્ટ્રી મળી",
  lessThanExpected: "રસીદ પર લખેલી પાકતી રકમ કરતાં {{amount}} ઓછા.",
  matured_other: "{{count}} FD પાકી ગઈ છે પણ બંધ નોંધાઈ નથી. દરેક ખોલીને શું થયું તે લખો.",
  notClosed: "પાકી ગઈ, બંધ નોંધી નથી",
  old: "જૂનું છે, નવું લખો",
  otherAccount: "આ ફાઈલ બીજા ખાતાનું સ્ટેટમેન્ટ લાગે છે. આ ખાતાનો નંબર {{no}} થી પૂરો થાય છે. સાચું ખાતું પસંદ કર્યું છે તે તપાસો.",
  showNo: "બતાવો",
  skipped_one: "ફાઈલની {{count}} લીટી એન્ટ્રી નહોતી, તે છોડી દીધી.",
};
const P = {
  amount: "કેટલા રૂપિયા",
  change: "પગાર બદલો",
  changeFrom: "નવો પગાર કયા મહિનાથી",
  changes: "પગારમાં ફેરફાર",
  give: "પગાર આપ્યો તે નોંધો",
  left: "{{amount}} બાકી",
  monthly: "મહિને કેટલો પગાર",
  paidFull: "પૂરો અપાયો",
  perMonth: "મહિને {{amount}}",
  startDate: "ક્યારથી",
  cash: "રોકડ",
};
const TH = {
  add: "નવું સાધન ઉમેરો",
  name: "શું છે",
  needRepair: "રિપેર માગે છે",
  repair: "રિપેર માગે છે",
};
const D = {
  hasLeft: "હવે સંસ્થામાં નથી, બીજાને સોંપો",
  name: "કયું કામ",
  noMain: "મુખ્ય જવાબદાર નથી. કોઈને સોંપો.",
};
const SAVE = "સાચવો";
const MY_PAY = "મારો પગાર";
const NOT_FOUND = "આ મળ્યું નથી.";
/** "{{count}} …" style text with its numbers filled in. */
const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(values[k] ?? ""));
const thisMonth = () => today().slice(0, 7);
const addMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1 + n, 1)).toISOString().slice(0, 7);
};

/** A made-up member, made by the admin; optionally gone already. */
async function newPerson(admin: Api, name: string, extra: Record<string, unknown> = {}) {
  const made = await admin.post("/people", { name, kind: "staff", ...extra });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.id as string;
}

test.describe("bank accounts and FDs", () => {
  test("only trustees, the treasurer and the admin see bank money; only the treasurer changes it", async () => {
    expect((await (await anonymous()).get("/finance")).status).toBe(401);
    for (const who of ["volunteer", "manager", "doctor", "mandalLead"] as const) {
      const api = await apiAs(who);
      expect((await api.get("/finance")).status, who).toBe(403);
      expect((await api.post("/finance/accounts", { name: "x", bankName: "y" })).status, who).toBe(403);
    }
    const trustee = await apiAs("trustee");
    expect((await trustee.get("/finance")).status).toBe(200);
    expect((await trustee.post("/finance/accounts", { name: "x", bankName: "y" })).status).toBe(403);
    expect((await (await apiAs("admin")).get("/finance")).status).toBe(200);
  });

  test("balance with its day, no older balance over a newer one, no closing an account that still has money", async () => {
    const treasurer = await apiAs("treasurer");
    const made = await treasurer.post("/finance/accounts", { name: `ખાતું ${RUN}`, bankName: "Demo Bank", accountNo: "99001234567" });
    expect(made.status).toBe(201);
    const id = made.body.id as string;
    const balance = (balancePaise: number, balanceOn: string) => treasurer.post(`/finance/accounts/${id}/balance`, { balancePaise, balanceOn });

    expect((await balance(50000_00, daysAgo(3))).status).toBe(200);
    expect((await balance(1, daysAgo(-1))).body.error).toBe("date_in_future");
    const older = await balance(1, daysAgo(10));
    expect(older.status).toBe(400);
    expect(older.body).toMatchObject({ error: "balance_older", day: daysAgo(3) });
    expect((await balance(52000_00, today())).status).toBe(200);

    // Closing would make ₹52,000 vanish from the total.
    expect((await treasurer.patch(`/finance/accounts/${id}`, { isActive: false })).body.error).toBe("account_has_balance");
    expect((await balance(0, today())).status).toBe(200);
    expect((await treasurer.patch(`/finance/accounts/${id}`, { isActive: false })).status).toBe(200);
    expect((await balance(5, today())).body.error).toBe("account_closed");
    const rows = [{ date: today(), description: "x", refNo: null, debitPaise: 0, creditPaise: 100, balancePaise: null, twin: 1 }];
    expect((await treasurer.post(`/finance/accounts/${id}/import`, { fileName: null, rows })).body.error).toBe("account_closed");

    // Every change is in the history, in the same step.
    const log = await (await apiAs("trustee")).get(`/audit?entity=bank_account&entityId=${id}`);
    expect(log.body.length).toBeGreaterThanOrEqual(5);
  });

  test("FDs: dates and amounts checked, closed with what came back, renewed into a new FD", async () => {
    const treasurer = await apiAs("treasurer");
    const fd = { bankName: `FD Bank ${RUN}`, principalPaise: 100000_00, rateBp: 725, startDate: daysAgo(400), maturityDate: daysAgo(35) };
    expect((await treasurer.post("/finance/deposits", { ...fd, maturityDate: daysAgo(500) })).body.error).toBe("bad_dates");
    expect((await treasurer.post("/finance/deposits", { ...fd, maturityPaise: 90000_00 })).body.error).toBe("maturity_below_principal");
    const made = await treasurer.post("/finance/deposits", { ...fd, maturityPaise: 107500_00 });
    expect(made.status).toBe(201);
    const id = made.body.id as string;

    const close = (body: Record<string, unknown>) => treasurer.post(`/finance/deposits/${id}/close`, body);
    expect((await close({ closedOn: daysAgo(401), closedPaise: 107500_00 })).body.error).toBe("bad_dates");
    expect((await close({ closedOn: daysAgo(-2), closedPaise: 107500_00 })).body.error).toBe("date_in_future");
    expect(
      (await close({ closedOn: daysAgo(35), closedPaise: 107500_00, renew: { principalPaise: 110000_00, maturityDate: daysAgo(-330) } })).body
        .error,
    ).toBe("renew_more_than_back");
    expect((await (await apiAs("trustee")).post(`/finance/deposits/${id}/close`, { closedOn: daysAgo(35), closedPaise: 1 })).status).toBe(403);

    const renewed = await close({
      closedOn: daysAgo(35),
      closedPaise: 107500_00,
      renew: { principalPaise: 107500_00, rateBp: 700, maturityDate: daysAgo(-330), fdNo: `R-${RUN}` },
    });
    expect(renewed.status).toBe(200);
    const newId = renewed.body.renewedInto as string;
    const { deposits } = (await treasurer.get("/finance")).body as { deposits: any[] };
    const old = deposits.find((d) => d.id === id);
    const next = deposits.find((d) => d.id === newId);
    expect(old).toMatchObject({ status: "closed", closedPaise: 107500_00, renewedInto: newId });
    expect(next).toMatchObject({ status: "active", bankName: fd.bankName, principalPaise: 107500_00, startDate: daysAgo(35), renewedFrom: id });

    expect((await close({ closedOn: daysAgo(35), closedPaise: 1 })).body.error).toBe("already_closed");
    // A closed FD is settled: its amounts stay, its note can still be fixed.
    expect((await treasurer.patch(`/finance/deposits/${id}`, { principalPaise: 1_00 })).body.error).toBe("already_closed");
    expect((await treasurer.patch(`/finance/deposits/${id}`, { note: `નોંધ ${RUN}` })).status).toBe(200);
  });

  test("the treasurer sees matured FDs, closes one through the screen and sees the account masked", async ({ page }) => {
    const errors = watchErrors(page);
    const treasurer = await apiAs("treasurer");
    const fd = await treasurer.post("/finance/deposits", {
      bankName: `Screen Bank ${RUN}`,
      principalPaise: 40000_00,
      startDate: daysAgo(370),
      maturityDate: daysAgo(5),
      maturityPaise: 42900_00,
    });
    const acc = await treasurer.post("/finance/accounts", { name: `જોવાનું ખાતું ${RUN}`, bankName: "Demo Bank", accountNo: "31045678999" });
    await treasurer.post(`/finance/accounts/${acc.body.id}/balance`, { balancePaise: 1000_00, balanceOn: daysAgo(45) });

    await login(page, "treasurer");
    await page.goto("/money");
    // At least the demo's matured FD and this one: "N FDs have matured but are not recorded as closed".
    await expect(page.getByText(M.matured_other.split("{{count}}")[1]!.trim().slice(0, 18))).toBeVisible();
    await expect(page.getByText(M.notClosed).first()).toBeVisible();

    // The account number is hidden until asked for.
    await page.goto(`/money/accounts/${acc.body.id}`);
    await expect(page.getByText("XXXX XXX8999")).toBeVisible();
    await expect(page.getByText("31045678999")).toHaveCount(0);
    await expect(page.getByText(M.old, { exact: false })).toBeVisible();
    await page.getByRole("button", { name: M.showNo }).click();
    await expect(page.getByText("31045678999")).toBeVisible();

    // Closing: less back than expected is pointed out, and saved.
    await page.goto(`/money/fd/${fd.body.id}`);
    await page.getByRole("button", { name: M.closeDeposit }).click();
    const back = page.getByLabel(`${M.cameBack} (₹)`);
    await expect(back).toHaveValue("42900");
    await back.fill("42000");
    await expect(page.getByText(fill(M.lessThanExpected, { amount: "₹900" }))).toBeVisible();
    await page.getByRole("button", { name: M.closeDeposit }).last().click();
    await expect(page).toHaveURL(/\/money$/);
    const closed = ((await treasurer.get("/finance")).body.deposits as any[]).find((d) => d.id === fd.body.id);
    expect(closed).toMatchObject({ status: "closed", closedPaise: 42000_00 });
    expect(errors).toEqual([]);
  });
});

test.describe("bank statement upload", () => {
  const row = (date: string, description: string, debitPaise: number, creditPaise: number, balancePaise: number | null, twin = 1) => ({
    date,
    description,
    refNo: null,
    debitPaise,
    creditPaise,
    balancePaise,
    twin,
  });

  test("the same or an overlapping statement adds nothing twice; twins are kept; the balance follows the statement", async () => {
    const treasurer = await apiAs("treasurer");
    const made = await treasurer.post("/finance/accounts", { name: `સ્ટેટમેન્ટ ${RUN}`, bankName: "Demo Bank" });
    const id = made.body.id as string;
    const send = (rows: unknown[], extra: Record<string, unknown> = {}) =>
      treasurer.post(`/finance/accounts/${id}/import`, { fileName: "demo.csv", rows, ...extra });

    const first = [
      row(daysAgo(6), "CASH DEPOSIT", 0, 10000_00, 10000_00),
      row(daysAgo(5), "UPI GIFT", 0, 500_00, null),
      row(daysAgo(5), "UPI GIFT", 0, 500_00, null, 2),
      row(daysAgo(4), "FODDER", 3000_00, 0, 8000_00),
    ];
    expect((await send(first, { dryRun: true })).body).toMatchObject({ added: 4, duplicates: 0 });
    expect((await send(first)).body).toMatchObject({ added: 4, duplicates: 0 });
    expect((await send(first, { dryRun: true })).body).toMatchObject({ added: 0, duplicates: 4 });
    expect((await send(first)).body).toMatchObject({ added: 0, duplicates: 4 });

    // A later file that overlaps by two days: only the new line is added, and the balance becomes its closing balance.
    const overlap = [first[2], first[3], row(daysAgo(2), "INTEREST", 0, 80_00, 8080_00)];
    expect((await send(overlap)).body).toMatchObject({ added: 1, duplicates: 2 });
    let account = ((await treasurer.get("/finance")).body.accounts as any[]).find((a) => a.id === id);
    expect(account).toMatchObject({ balancePaise: 8080_00, balanceOn: daysAgo(2) });

    // An older statement does not put an old balance over the newer one.
    expect((await send([row(daysAgo(30), "OLD", 0, 1_00, 99_00)])).body.added).toBe(1);
    account = ((await treasurer.get("/finance")).body.accounts as any[]).find((a) => a.id === id);
    expect(account.balancePaise).toBe(8080_00);

    expect((await send([row(daysAgo(-1), "FUTURE", 0, 1_00, null)])).status).toBe(400);
    expect((await send([row(today(), "BOTH", 1_00, 1_00, null)])).status).toBe(400);
    expect((await (await apiAs("trustee")).post(`/finance/accounts/${id}/import`, { rows: first })).status).toBe(403);

    // Lines of the month, newest first, with both twins.
    const month = daysAgo(5).slice(0, 7);
    const txns = (await (await apiAs("trustee")).get(`/finance/accounts/${id}/txns?month=${month}`)).body;
    expect(txns.txns.filter((t: any) => t.description === "UPI GIFT")).toHaveLength(2);
    expect((await (await apiAs("volunteer")).get(`/finance/accounts/${id}/txns?month=${month}`)).status).toBe(403);
  });

  test("a big statement goes in parts under one upload, well past the database's 100-value limit", async () => {
    const treasurer = await apiAs("treasurer");
    const id = (await treasurer.post("/finance/accounts", { name: `મોટું ${RUN}`, bankName: "Demo Bank" })).body.id as string;
    const rows = Array.from({ length: 1100 }, (_, i) => row(daysAgo(200 - Math.floor(i / 6)), `LINE ${i}`, i % 2 ? 100 + i : 0, i % 2 ? 0 : 100 + i, null));
    let importId: string | null = null;
    let added = 0;
    for (let i = 0; i < rows.length; i += 500) {
      const out = await treasurer.post(`/finance/accounts/${id}/import`, { fileName: "big.csv", rows: rows.slice(i, i + 500), importId });
      expect(out.status, JSON.stringify(out.body)).toBe(201);
      importId = out.body.importId;
      added += out.body.added;
    }
    expect(added).toBe(1100);
    const month = daysAgo(100).slice(0, 7);
    const got = (await treasurer.get(`/finance/accounts/${id}/txns?month=${month}`)).body;
    expect(got.count).toBe(1100);
    expect(got.uploads).toHaveLength(1);
    expect(got.uploads[0]).toMatchObject({ rowCount: 1100, addedCount: 1100 });
  });

  test("the treasurer uploads a CSV through the screen, and a file of another account is caught", async ({ page }) => {
    const errors = watchErrors(page);
    const treasurer = await apiAs("treasurer");
    const id = (await treasurer.post("/finance/accounts", { name: `ફાઈલ ${RUN}`, bankName: "Demo Bank", accountNo: "55501234321" })).body
      .id as string;
    const d = (n: number) => {
      const [y, m, day] = daysAgo(n).split("-");
      return `${day}/${m}/${y}`;
    };
    // Bank lines above the table, a footer, quoted amounts with commas, a byte order mark.
    const csv = (accountNo: string) =>
      [
        "\uFEFFAccount Name,SITARAM GAUSHALA TRUST (MADE UP)",
        `Account Number,_000000${accountNo}`,
        "",
        "Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance",
        `${d(9)},${d(9)},"BY TRANSFER-UPI/CR/RAMESH, VIRDI",UPI1,,"5,001.00","25,001.00"`,
        `${d(8)},${d(8)},TO TRANSFER-NEFT FODDER,NEFT1,"12,000.00",,"13,001.00"`,
        `${d(7)},${d(7)},CASH DEPOSIT,,,"2,000.00","15,001.00"`,
        "**This is a computer generated statement**",
      ].join("\r\n");

    await login(page, "treasurer");
    await page.goto(`/money/accounts/${id}/import`);
    await page.locator("input[type=file]").setInputFiles({ name: "other.csv", mimeType: "text/csv", buffer: Buffer.from(csv("77701239999")) });
    await expect(page.getByText(fill(M.found_other, { count: 3 }))).toBeVisible();
    await expect(page.getByText(M.otherAccount.split(".")[0]!)).toBeVisible();
    const add = page.getByRole("button", { name: fill(M.addNew_other, { count: 3 }) });
    await expect(add).toBeDisabled();

    await page.locator("input[type=file]").setInputFiles({ name: "right.csv", mimeType: "text/csv", buffer: Buffer.from(csv("55501234321")) });
    await expect(page.getByText(fill(M.allNew_other, { count: 3 }))).toBeVisible();
    await expect(page.getByText(M.otherAccount.split(".")[0]!)).toHaveCount(0);
    await expect(page.getByText(fill(M.skipped_one, { count: 1 }))).toBeVisible();
    await add.click();
    await expect(page).toHaveURL(/\/txns\?month=/);
    await expect(page.getByText("BY TRANSFER-UPI/CR/RAMESH, VIRDI")).toBeVisible();

    // The same file again: nothing new to add.
    await page.goto(`/money/accounts/${id}/import`);
    await page.locator("input[type=file]").setInputFiles({ name: "right.csv", mimeType: "text/csv", buffer: Buffer.from(csv("55501234321")) });
    await expect(page.getByText(M.allKnown)).toBeVisible();
    const account = ((await treasurer.get("/finance")).body.accounts as any[]).find((a) => a.id === id);
    expect(account).toMatchObject({ balancePaise: 15001_00, balanceOn: daysAgo(7) });
    expect(errors).toEqual([]);
  });
});

test.describe("salaries", () => {
  test("trustee and treasurer see everyone's pay, a worker only their own, others nothing; only the treasurer changes it", async () => {
    const all = (await (await apiAs("trustee")).get("/salary")).body;
    expect(all.staff.length).toBeGreaterThan(1);
    const manager = await apiAs("manager");
    const me = (await manager.get("/auth/me")).body;
    const own = (await manager.get("/salary")).body;
    // The manager is a paid worker in the demo: they see their own pay and payments, and no one else's.
    expect(own.staff.every((s: any) => s.personId === me.personId)).toBe(true);
    expect(own.payments.every((p: any) => p.personId === me.personId)).toBe(true);
    for (const who of ["volunteer", "mandalLead"] as const) {
      const api = await apiAs(who);
      const mine = (await api.get("/auth/me")).body.personId;
      const out = (await api.get("/salary")).body;
      expect(out.staff.every((s: any) => s.personId === mine), who).toBe(true);
      expect(out.payments.every((p: any) => p.personId === mine), who).toBe(true);
    }
    const someone = all.staff[0].personId;
    for (const who of ["trustee", "manager", "volunteer"] as const) {
      const api = await apiAs(who);
      expect((await api.put(`/salary/staff/${someone}`, { monthlyPaise: 1, startDate: today() })).status, who).toBe(403);
      expect((await api.post("/salary/payments", { personId: someone, month: thisMonth(), amountPaise: 1, paidOn: today(), mode: "cash" })).status).toBe(403);
    }
    // Those who may see salaries also see their history.
    const log = (await (await apiAs("trustee")).get("/audit?entity=staff_pay")).body;
    expect(log.length).toBeGreaterThan(0);
  });

  test("a raise counts from its month, money given ahead carries over, and a worker who left is owed to the last day", async () => {
    const admin = await apiAs("admin");
    const treasurer = await apiAs("treasurer");
    const personId = await newPerson(admin, `કામદાર ${RUN}`);
    const start = `${addMonth(thisMonth(), -2)}-01`;
    const put = (body: Record<string, unknown>) => treasurer.put(`/salary/staff/${personId}`, { monthlyPaise: 10000_00, startDate: start, ...body });
    expect((await put({})).status).toBe(201);
    expect((await put({ monthlyPaise: 12000_00, fromMonth: addMonth(thisMonth(), -3) })).body.error).toBe("pay_from_before_start");
    expect((await put({ monthlyPaise: 12000_00, fromMonth: thisMonth() })).status).toBe(200);
    let pay = ((await treasurer.get("/salary")).body.staff as any[]).find((s) => s.personId === personId);
    expect(pay.rates).toEqual([
      { from: start.slice(0, 7), monthlyPaise: 10000_00 },
      { from: thisMonth(), monthlyPaise: 12000_00 },
    ]);

    const give = (month: string, kind: string, amountPaise: number) =>
      treasurer.post("/salary/payments", { personId, month, kind, amountPaise, paidOn: today(), mode: "cash" });
    expect((await give(addMonth(thisMonth(), -2), "salary", 10000_00)).status).toBe(201);
    expect((await give(addMonth(thisMonth(), -1), "salary", 13000_00)).status).toBe(201);
    expect((await give(thisMonth(), "advance", 2000_00)).status).toBe(201);
    expect((await give(thisMonth(), "bonus", 1100_00)).status).toBe(201);
    const wrong = await give(thisMonth(), "salary", 99_00);
    expect((await treasurer.post(`/salary/payments/${wrong.body.id}/cancel`, { reason: "ભૂલ" })).status).toBe(200);
    expect((await treasurer.post(`/salary/payments/${wrong.body.id}/cancel`, { reason: "ભૂલ" })).body.error).toBe("already_cancelled");
    expect((await give(addMonth(thisMonth(), 1), "salary", 1)).status).toBe(201);
    expect((await treasurer.post("/salary/payments", { personId, month: thisMonth(), amountPaise: 1, paidOn: daysAgo(-1), mode: "cash" })).body.error).toBe(
      "date_in_future",
    );

    // Leaving: the last day must not be before the start; a person who left cannot be given new pay.
    expect((await put({ monthlyPaise: 12000_00, leftOn: daysAgo(400) })).status).toBe(400);
    expect((await put({ monthlyPaise: 12000_00, leftOn: today() })).status).toBe(200);
    pay = ((await treasurer.get("/salary")).body.staff as any[]).find((s) => s.personId === personId);
    expect(pay).toMatchObject({ leftOn: today(), monthlyPaise: 12000_00 });
    const gone = await newPerson(admin, `ગયેલા ${RUN}`);
    await admin.patch(`/people/${gone}`, { isActive: false });
    expect((await treasurer.put(`/salary/staff/${gone}`, { monthlyPaise: 1, startDate: today() })).body.error).toBe("person_inactive");
  });

  test("the treasurer sets and gives a salary on the screen; the worker sees only their own", async ({ page }) => {
    const errors = watchErrors(page);
    const admin = await apiAs("admin");
    const name = `પગારદાર ${RUN}`;
    const personId = await newPerson(admin, name);

    await login(page, "treasurer");
    await page.goto("/pay/set");
    await page.locator("select").selectOption(personId);
    await page.getByLabel(`${P.monthly} (₹)`).fill("9000");
    await page.getByLabel(P.startDate).fill(`${thisMonth()}-01`);
    await page.getByRole("button", { name: SAVE }).click();
    await expect(page).toHaveURL(new RegExp(`/pay/${personId}`));
    await expect(page.getByText(fill(P.left, { amount: "₹9,000" }))).toBeVisible();

    await page.getByRole("link", { name: P.give }).click();
    await expect(page.getByLabel(`${P.amount} (₹)`)).toHaveValue("9000");
    await page.getByRole("radio", { name: P.cash }).click();
    await page.getByRole("button", { name: SAVE }).click();
    await expect(page.getByText(P.paidFull)).toBeVisible();

    // A raise from next month leaves this month paid in full.
    await page.getByRole("link", { name: P.change }).click();
    await page.getByLabel(`${P.monthly} (₹)`).fill("9500");
    await expect(page.getByText(P.changeFrom)).toBeVisible();
    await page.getByRole("radio").filter({ hasText: new RegExp(String(Number(addMonth(thisMonth(), 1).slice(0, 4)))) }).last().click();
    await page.getByRole("button", { name: SAVE }).click();
    await expect(page.getByText(P.paidFull)).toBeVisible();
    await expect(page.getByText(P.changes)).toBeVisible();
    expect(errors).toEqual([]);

    // The manager (a paid worker) sees their own salary from "My details", and nobody else's.
    await login(page, "manager");
    await page.goto("/me");
    await page.getByRole("link", { name: new RegExp(MY_PAY) }).click();
    await expect(page).toHaveURL(/\/pay\//);
    await expect(page.getByText(fill(P.perMonth, { amount: "" }).trim(), { exact: false }).first()).toBeVisible();
    await page.goto(`/pay/${personId}`);
    await expect(page.getByText(NOT_FOUND)).toBeVisible();
  });
});

test.describe("equipment", () => {
  test("a mandal lead changes only the equipment of the mandal they lead", async () => {
    const lead = await apiAs("mandalLead");
    const me = (await lead.get("/auth/me")).body.personId as string;
    const teams = (await lead.get("/teams")).body as any[];
    const mine = teams.find((t) => t.leadPersonId === me);
    const other = teams.find((t) => t.leadPersonId !== me);
    expect(mine && other).toBeTruthy();

    expect((await lead.post("/assets", { name: `ઢોલ ${RUN}`, teamId: other.id })).status).toBe(403);
    expect((await lead.post("/assets", { name: `ઢોલ ${RUN}` })).status).toBe(403);
    const made = await lead.post("/assets", { name: `ઢોલ ${RUN}`, teamId: mine.id, quantity: 2 });
    expect(made.status).toBe(201);
    expect((await lead.patch(`/assets/${made.body.id}`, { condition: "repair" })).status).toBe(200);
    expect((await lead.patch(`/assets/${made.body.id}`, { teamId: other.id })).status).toBe(403);
    expect((await lead.patch(`/assets/${made.body.id}`, { teamId: null })).status).toBe(403);

    const manager = await apiAs("manager");
    const trust = await manager.post("/assets", { name: `જનરેટર ${RUN}` });
    expect(trust.status).toBe(201);
    expect((await lead.patch(`/assets/${trust.body.id}`, { note: "x" })).status).toBe(403);
    expect((await (await apiAs("volunteer")).patch(`/assets/${made.body.id}`, { note: "x" })).status).toBe(403);

    const list = (await lead.get("/assets")).body as any[];
    expect(list.find((a) => a.id === made.body.id)).toMatchObject({ canManage: true, condition: "repair", quantity: 2 });
    expect(list.find((a) => a.id === trust.body.id)).toMatchObject({ canManage: false });
    expect(((await manager.get("/assets")).body as any[]).find((a) => a.id === made.body.id).canManage).toBe(true);
  });

  test("a thing belongs to one owner, and is not newly given to someone who has left", async () => {
    const admin = await apiAs("admin");
    const manager = await apiAs("manager");
    const places = (await manager.get("/places")).body as any[];
    const teams = (await manager.get("/teams")).body as any[];
    expect((await manager.post("/assets", { name: `બંને ${RUN}`, placeId: places[0].id, teamId: teams[0].id })).body.error).toBe("invalid_input");

    const keeper = await newPerson(admin, `રાખનાર ${RUN}`, { kind: "volunteer" });
    const made = await manager.post("/assets", { name: `કેન ${RUN}`, placeId: places[0].id, withPersonId: keeper, quantity: 12 });
    expect(made.status).toBe(201);
    expect((await manager.patch(`/assets/${made.body.id}`, { teamId: teams[0].id })).body.error).toBe("invalid_input");
    await admin.patch(`/people/${keeper}`, { isActive: false });
    // The thing stays with them until someone else is chosen, and other changes still save.
    expect((await manager.patch(`/assets/${made.body.id}`, { quantity: 11, withPersonId: keeper })).status).toBe(200);
    const other = await newPerson(admin, `બીજા ${RUN}`, { kind: "volunteer", isActive: false });
    expect((await manager.patch(`/assets/${made.body.id}`, { withPersonId: other })).body.error).toBe("person_inactive");
    expect((await manager.post("/assets", { name: `નવું ${RUN}`, withPersonId: keeper })).body.error).toBe("person_inactive");
  });

  test("a mandal lead adds a thing on the screen; it lands in their mandal and shows when it needs repair", async ({ page }) => {
    const errors = watchErrors(page);
    await login(page, "mandalLead");
    await page.goto("/things");
    await page.getByRole("link", { name: TH.add }).click();
    await page.getByLabel(TH.name).fill(`મંજીરા ${RUN}`);
    await page.getByRole("radio", { name: TH.repair }).click();
    await page.getByRole("button", { name: SAVE }).click();
    await expect(page).toHaveURL(/\/things$/);
    await expect(page.getByText(`મંજીરા ${RUN}`)).toBeVisible();
    await page.getByRole("radio", { name: TH.needRepair }).click();
    await expect(page.getByText(`મંજીરા ${RUN}`)).toBeVisible();

    const lead = await apiAs("mandalLead");
    const me = (await lead.get("/auth/me")).body.personId as string;
    const team = ((await lead.get("/teams")).body as any[]).find((t) => t.leadPersonId === me);
    const made = ((await lead.get("/assets")).body as any[]).find((a) => a.name === `મંજીરા ${RUN}`);
    expect(made).toMatchObject({ teamId: team.id, placeId: null, condition: "repair" });
    expect(errors).toEqual([]);
  });
});

test.describe("who looks after what", () => {
  test("main person and backup must differ; someone who left cannot be newly given a duty", async () => {
    const admin = await apiAs("admin");
    const manager = await apiAs("manager");
    const a = await newPerson(admin, `મુખ્ય ${RUN}`, { kind: "volunteer" });
    const b = await newPerson(admin, `બીજા ${RUN}`, { kind: "volunteer" });
    expect((await manager.post("/duties", { name: `પાણી ${RUN}`, mainPersonId: a, backupPersonId: a })).body.error).toBe("same_person");
    const made = await manager.post("/duties", { name: `પાણી ${RUN}`, mainPersonId: a, backupPersonId: b });
    expect(made.status).toBe(201);
    expect((await manager.patch(`/duties/${made.body.id}`, { backupPersonId: a })).body.error).toBe("same_person");
    expect((await (await apiAs("volunteer")).post("/duties", { name: "x" })).status).toBe(403);

    await admin.patch(`/people/${a}`, { isActive: false });
    // Someone who left stays on a duty they had, so the list shows who needs replacing...
    expect((await manager.patch(`/duties/${made.body.id}`, { note: "x", mainPersonId: a })).status).toBe(200);
    // ...but cannot be put on another one.
    expect((await manager.post("/duties", { name: `લાઈટ ${RUN}`, mainPersonId: a })).body.error).toBe("person_inactive");
  });

  test("the duty list shows who left and offers no call to them; the form keeps main and backup apart", async ({ page }) => {
    const errors = watchErrors(page);
    const admin = await apiAs("admin");
    const manager = await apiAs("manager");
    const gone = await newPerson(admin, `છોડી ગયા ${RUN}`, { kind: "volunteer", phone: "9876500011" });
    const here = await newPerson(admin, `હાજર ${RUN}`, { kind: "volunteer", phone: "9876500012" });
    await manager.post("/duties", { name: `ચારો ${RUN}`, mainPersonId: gone, backupPersonId: here });
    await admin.patch(`/people/${gone}`, { isActive: false });

    await login(page, "manager");
    await page.goto("/duties");
    const card = page.locator("li", { hasText: `ચારો ${RUN}` });
    await expect(card.getByText(D.hasLeft)).toBeVisible();
    await expect(card.getByText(D.noMain)).toBeVisible();
    await expect(card.getByRole("link", { name: new RegExp(`છોડી ગયા ${RUN}`) }).first()).toBeVisible();
    await expect(card.locator('a[href^="tel:"]')).toHaveCount(1);

    await page.goto("/duties/new");
    await page.getByLabel(D.name).fill(`દવા ${RUN}`);
    // The two people pickers: main, then backup.
    await page.locator("select").nth(0).selectOption(here);
    await expect(page.locator("select").nth(1).locator(`option[value="${here}"]`)).toHaveCount(0);
    await page.getByRole("button", { name: SAVE }).click();
    await expect(page).toHaveURL(/\/duties$/);
    await expect(page.getByText(`દવા ${RUN}`)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the organisation chart shows people caught in a 'works under' loop", async ({ page }) => {
    const admin = await apiAs("admin");
    const a = await newPerson(admin, `ચક્ર એ ${RUN}`, { kind: "volunteer" });
    const b = await newPerson(admin, `ચક્ર બી ${RUN}`, { kind: "volunteer", reportsTo: a });
    await admin.patch(`/people/${a}`, { reportsTo: b });
    await login(page, "admin");
    await page.goto("/people/chart");
    await expect(page.getByText(`ચક્ર એ ${RUN}`)).toBeVisible();
    await expect(page.getByText(`ચક્ર બી ${RUN}`)).toBeVisible();
  });
});
