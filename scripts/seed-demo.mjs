// Fills the LOCAL app with made-up members, logins, mandals, a cattle count and expenses so every
// screen has something to show. Run `npm run dev` first, then `npm run seed`.
//
// All names and phone numbers here are invented. This script refuses to run
// against anything but your own computer, so demo data can never reach the
// real Gavshala database.
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
// The only place on the internet it may fill is the public demo, whose name starts with gau-setu-demo.
const host = new URL(BASE).hostname;
const isDemoSite = host.startsWith("gau-setu-demo.") && host.endsWith(".workers.dev");
if (!["localhost", "127.0.0.1"].includes(host) && !isDemoSite) {
  console.error("Demo data is only for a local copy of the app or the public demo. Stopping.");
  process.exit(1);
}

export const DEMO_PIN = "246810";
const FIRST_PIN = "135790";
const ADMIN = { name: "મહેશ પટેલ", phone: "9000000001" };

// The public demo's setup code comes from the environment (SETUP_TOKEN); a local copy reads .dev.vars.
const devVars = process.env.SETUP_TOKEN ? { SETUP_TOKEN: process.env.SETUP_TOKEN } : Object.fromEntries(
  readFileSync(new URL("../.dev.vars", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);

/** A tiny API client that keeps its own login cookie. */
function client() {
  let cookie = "";
  return async (method, path, data) => {
    const file = data instanceof Blob ? data : null;
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { "content-type": file ? file.type : "application/json", origin: BASE, cookie },
      body: data === undefined ? undefined : (file ?? JSON.stringify(data)),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(body)}`);
    return body;
  };
}

const api = client();

const { needsSetup } = await api("GET", "/setup/status");
if (needsSetup) {
  await api("POST", "/setup", { token: devVars.SETUP_TOKEN, ...ADMIN, pin: DEMO_PIN });
  await api("PATCH", "/auth/profile", { honorific: "bhai" });
} else {
  try {
    await api("POST", "/auth/login", { phone: ADMIN.phone, pin: DEMO_PIN });
  } catch {
    console.error(
      "This local database was set up with a different admin.\n" +
        "Stop the dev server, run `npm run db:reset:local`, start it again, then `npm run seed`.",
    );
    process.exit(1);
  }
}

const places = await api("GET", "/places");
const virdi = places.find((p) => p.nameEn === "Virdi Gavshala")?.id ?? null;
const nandi = places.find((p) => p.nameEn === "Nandishala")?.id ?? null;

if ((await api("GET", "/people")).length > 1) {
  console.log("Members are already here.");
} else {
  await seedMembers();
}
if ((await api("GET", "/cattle/entries?limit=1")).length) {
  console.log("Cattle count is already here.");
} else {
  await seedCattle();
}

if ((await api("GET", "/land")).length) {
  console.log("Land and map positions are already here.");
} else {
  await seedLand();
}
await seedBoundaries();

if ((await api("GET", "/aid")).length) {
  console.log("Aid claims are already here.");
} else {
  await seedAid();
}

if ((await api("GET", "/expenses?scope=all")).length) {
  console.log("Expenses are already here.");
} else {
  await seedExpenses();
}

if ((await api("GET", "/payback")).reimbursements.length) {
  console.log("Pay-backs are already here.");
} else {
  await seedPayback();
}

if ((await api("GET", "/slips/books")).length) {
  console.log("Receipt books are already here.");
} else {
  await seedSlips();
}

if ((await api("GET", "/events")).length) {
  console.log("Programs and events are already here.");
} else {
  await seedEvents();
}

if ((await api("GET", "/finance")).accounts.length) {
  console.log("Bank accounts and FDs are already here.");
} else {
  await seedMoney();
}

if ((await api("GET", "/salary")).staff.length) {
  console.log("Salaries are already here.");
} else {
  await seedSalaries();
}

if ((await api("GET", "/assets")).length) {
  console.log("Equipment is already here.");
} else {
  await seedThings();
}

if ((await api("GET", "/duties")).some((d) => !d.eventId)) {
  console.log("Responsibilities are already here.");
} else {
  await seedDuties();
}

async function seedMembers() {
  const [roles, teams] = await Promise.all([api("GET", "/roles"), api("GET", "/teams")]);
  const role = (key) => roles.find((r) => r.key === key).id;
  const me = await api("GET", "/auth/me");
  await api("PATCH", `/people/${me.personId}`, { kind: "trustee", designation: "પ્રમુખ", placeId: virdi });

  // key, name, honorific, phone (last two digits), kind, designation, place, boss, login role, mandals
  const PEOPLE = [
    ["gita", "ગીતા જાની", "ben", "02", "trustee", "ટ્રસ્ટી", virdi, "admin", "trustee", []],
    ["kishor", "કિશોર ગોહિલ", "bhai", "03", "trustee", "ખજાનચી", virdi, "admin", "treasurer", []],
    ["bharat", "ભરત ડાભી", "bhai", "04", "staff", "મેનેજર", virdi, "admin", "manager", []],
    ["hitesh", "ડૉ. હિતેશ ભટ્ટ", "bhai", "05", "doctor", "પશુ ડૉક્ટર", virdi, "bharat", "doctor", []],
    ["jayesh", "જયેશ વાઘેલા", "bhai", "06", "volunteer", null, virdi, "admin", "team_lead", [0]],
    ["rekha", "રેખા સોલંકી", "ben", "07", "volunteer", null, virdi, "admin", "team_lead", [1]],
    ["vipul", "વિપુલ ચૌહાણ", "bhai", "08", "volunteer", null, nandi, "admin", "team_lead", [2]],
    ["sanjay", "સંજય પરમાર", "bhai", "09", "volunteer", null, virdi, "jayesh", "volunteer", [0, 1]],
    ["kajal", "કાજલ મકવાણા", "ben", "10", "volunteer", null, virdi, "rekha", null, [1]],
    ["dinesh", "દિનેશ રાઠોડ", "bhai", "11", "volunteer", null, nandi, "jayesh", null, [0, 2]],
    ["manisha", "મનીષા કાકડિયા", "ben", "12", "volunteer", null, virdi, "rekha", null, [1, 2]],
    ["nayna", "નયના ત્રિવેદી", "ben", "15", "volunteer", null, virdi, "jayesh", null, [0]],
    ["raju", "રાજુ ભરવાડ", "bhai", "13", "staff", "ગોવાળ", virdi, "bharat", null, []],
    ["lalji", "લાલજી ભરવાડ", "bhai", null, "staff", "ગોવાળ", nandi, "bharat", null, []],
    ["pravin", "પ્રવીણ ઝાલા", "bhai", "14", "volunteer", null, virdi, null, null, []],
  ];
  const HIDDEN = ["kajal"];
  const LEFT = ["pravin"];
  const LEADS = ["jayesh", "rekha", "vipul"];

  const ids = { admin: me.personId };
  const members = teams.map(() => []);
  for (const [key, name, honorific, tail, kind, designation, placeId, boss, loginRole, mandals] of PEOPLE) {
    const phone = tail ? `90000000${tail}` : null;
    const { id } = await api("POST", "/people", {
      name,
      honorific,
      phone,
      hidePhone: HIDDEN.includes(key),
      kind,
      designation,
      placeId,
      reportsTo: boss ? ids[boss] : null,
    });
    ids[key] = id;
    for (const m of mandals) members[m]?.push(id);

    if (loginRole) {
      await api("POST", `/people/${id}/login`, { pin: FIRST_PIN, roleIds: [role(loginRole)] });
      // Do what the person would do on first login, so the demo PIN works straight away.
      const asPerson = client();
      await asPerson("POST", "/auth/login", { phone, pin: FIRST_PIN });
      await asPerson("POST", "/auth/change-pin", { currentPin: FIRST_PIN, newPin: DEMO_PIN });
      await asPerson("POST", "/auth/logout");
    }
    console.log(`  + ${name}`);
  }

  for (const [i, team] of teams.entries()) {
    if (!LEADS[i]) continue;
    await api("PATCH", `/teams/${team.id}`, { leadPersonId: ids[LEADS[i]] });
    await api("PUT", `/teams/${team.id}/members`, { personIds: members[i] });
  }
  for (const key of LEFT) await api("PATCH", `/people/${ids[key]}`, { isActive: false });
}

/** Receipt books with volunteers, slips filled over some weeks, and cash handed over. */
async function seedSlips() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const dayAgo = day;
  const today = day(0);
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  const cycle = `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
  const lastCycle = `${year - 1}-${String(year % 100).padStart(2, "0")}`;
  const login = async (phone) => {
    const as = client();
    await as("POST", "/auth/login", { phone, pin: DEMO_PIN });
    return as;
  };
  const people = await api("GET", "/people");
  const who = (name) => people.find((p) => p.name === name).id;
  // Photos of paper slips (made up, marked DEMO). Each slip with a photo is filled with the details written on it.
  const PAPER = {
    62: ["demo-slip.jpg", "રમણીકભાઈ પટેલ", "પરવડી", 1001],
    138: ["demo-slip-138.jpg", "કાંતાબેન શાહ", "ગારિયાધાર", 501],
    217: ["demo-slip-217.jpg", "નટુભાઈ કાકડિયા", "રૂપાવટી", 251],
    306: ["demo-slip-306.jpg", "ભાવનાબેન જોશી", "વીરડી", 101],
    1120: ["demo-slip-1120.jpg", "ગોરધનભાઈ ધામેલિયા", "લુવારા", 1100],
    601: ["demo-slip-601.jpg", "હસમુખભાઈ વાઘાણી", "વીરડી", 2100],
    602: ["demo-slip-602.jpg", "જયાબેન ચોવટિયા", "પરવડી", 501],
    603: ["demo-slip-603.jpg", "રસિકભાઈ બાબરીયા", "ગારિયાધાર", 1001],
    604: ["demo-slip-604.jpg", "મધુબેન સોજીત્રા", "નાની વાવડી", 151],
    605: ["demo-slip-605.jpg", "પ્રવીણભાઈ ઢોલા", "સુરનગર", 2501],
  };
  const photo = async (as, file) => [
    (await as("POST", "/files", new Blob([readFileSync(new URL(`./${file}`, import.meta.url))], { type: "image/jpeg" }))).id,
  ];
  // Made-up pictures of a UPI payment and a cheque, for slips where the money did not come as cash.
  const payPictures = {
    upi: readFileSync(new URL("./demo-upi.jpg", import.meta.url)),
    cheque: readFileSync(new URL("./demo-cheque.jpg", import.meta.url)),
  };
  let payCount = 0;
  const payPhoto = async (as, mode) =>
    payPictures[mode] && payCount++ % 2 === 0
      ? [(await as("POST", "/files", new Blob([payPictures[mode]], { type: "image/jpeg" }))).id]
      : [];

  // The same "random" numbers every time, so the demo looks the same on every computer.
  let seed = 7;
  const rand = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const pick = (list) => list[rand(list.length)];
  const DONORS = ["રમણીકભાઈ પટેલ", "કાંતાબેન શાહ", "ધીરુભાઈ વઘાસિયા", "મંજુલાબેન ગોહિલ", "નટુભાઈ કાકડિયા", "હંસાબેન ડાભી", "વલ્લભભાઈ સાવલિયા", "ભાવનાબેન જોશી", "અરવિંદભાઈ લાઠિયા", "જશુબેન પરમાર", "ગોરધનભાઈ ધામેલિયા", "પુષ્પાબેન રાઠોડ", "મનસુખભાઈ ગજેરા", "શારદાબેન ભટ્ટ", null];
  const VILLAGES = ["વીરડી", "ગારિયાધાર", "પરવડી", "રૂપાવટી", "મોટા ચારોડિયા", "લુવારા", "સુરનગર", "નાની વાવડી", "ભાવનગર", "સુરત", null];
  const AMOUNTS = [51, 101, 101, 151, 201, 251, 251, 501, 501, 1001, 1100, 2100, 2501, 5001];
  const MODES = ["cash", "cash", "cash", "cash", "cash", "cash", "cash", "upi", "upi", "cheque"];
  const PURPOSES = ["general", "general", "general", "fodder", "fodder", "medical", "tithi", "building", null];

  const book = async (bookNo, fromNo, toNo, inCycle = cycle) =>
    (await api("POST", "/slips/books", { bookNo, fromNo, toNo, cycle: inCycle })).id;
  /** Fills slips from the start of the book, spread over the days since it was given. */
  const fill = async (as, bookId, fromNo, count, givenAgo, spoiledAt = [], inCycle = cycle) => {
    // A slip must be dated in its book's year (April to March).
    const first = `${inCycle.slice(0, 4)}-04-01`;
    const last = `${Number(inCycle.slice(0, 4)) + 1}-03-31`;
    const day = (ago) => {
      const d = dayAgo(ago);
      return d < first ? first : d > last ? last : d;
    };
    for (let i = 0; i < count; i++) {
      const slipNo = fromNo + i;
      if (spoiledAt.includes(slipNo)) {
        await as("POST", "/donations/spoiled", { bookId, slipNo, reason: "પાવતી ફાટી ગઈ" });
        continue;
      }
      const mode = pick(MODES);
      const purpose = pick(PURPOSES);
      const paper = PAPER[slipNo];
      if (paper) {
        // A slip with a photo of the paper: the details match what is written on it.
        const [file, donorName, village, rupees] = paper;
        await as("POST", "/donations", {
          bookId,
          slipNo,
          date: i === count - 1 ? day(0) : day(Math.round(givenAgo * (1 - i / count))),
          amountPaise: rupees * 100,
          donorName,
          village,
          phone: slipNo === 62 ? "9000010001" : null,
          mode: "cash",
          purposeId: "donation_purpose:general",
          attachmentIds: await photo(as, file),
        });
        continue;
      }
      await as("POST", "/donations", {
        bookId,
        slipNo,
        date: day(Math.round(givenAgo * (1 - i / count))),
        amountPaise: pick(AMOUNTS) * 100,
        donorName: pick(DONORS),
        village: pick(VILLAGES),
        // Every fourth donor left a number. These are made up, like the demo logins.
        phone: slipNo % 4 === 0 ? `90000${10000 + slipNo}` : null,
        mode,
        reference: mode === "upi" ? `UPI${400000 + rand(99999)}` : mode === "cheque" ? `00${1000 + rand(900)}` : null,
        purposeId: purpose && `donation_purpose:${purpose}`,
        attachmentIds: [],
        payPhotoIds: await payPhoto(as, mode),
      });
    }
  };

  const [treasurer, trustee, jayesh, rekha, vipul, sanjay] = await Promise.all(
    ["03", "02", "06", "07", "08", "09"].map((tail) => login(`90000000${tail}`)),
  );
  // book, slips, with whom, given days ago, how many are filled, spoiled numbers
  const BOOKS = [
    ["1", 1, 100, ["જયેશ વાઘેલા", jayesh], 40, 62, [17]],
    ["2", 101, 200, ["રેખા સોલંકી", rekha], 35, 38, [126]],
    ["3", 201, 300, ["વિપુલ ચૌહાણ", vipul], 20, 17, []],
    ["4", 301, 400, ["સંજય પરમાર", sanjay], 10, 6, []],
  ];
  for (const [bookNo, fromNo, toNo, [name, as], givenAgo, count, spoiled] of BOOKS) {
    const id = await book(bookNo, fromNo, toNo);
    await api("POST", `/slips/books/${id}/give`, { personId: who(name), date: day(givenAgo) });
    await fill(as, id, fromNo, count, givenAgo, spoiled);
    console.log(`  + book ${bookNo}: ${count} slips with ${name}`);
  }
  await book("5", 401, 500);

  // A second book the trustee took to a gathering: every slip so far has a photo of the paper, and one came as a cheque.
  // (Book 6 is the festival's donation counter; see seedEvents.)
  const gathering = await book("7", 601, 700);
  await api("POST", `/slips/books/${gathering}/give`, { personId: who("ગીતા જાની"), date: day(5) });
  await fill(trustee, gathering, 601, 5, 5);
  await trustee("POST", "/donations", {
    bookId: gathering,
    slipNo: 606,
    date: day(0),
    amountPaise: 5001_00,
    donorName: "શ્રી રાધે કૃષ્ણ મિત્ર મંડળ",
    village: "ગારિયાધાર",
    mode: "cheque",
    reference: "001234",
    purposeId: "donation_purpose:fodder",
    attachmentIds: [],
    payPhotoIds: [(await trustee("POST", "/files", new Blob([payPictures.cheque], { type: "image/jpeg" }))).id],
  });
  console.log("  + book 7: 6 slips with ગીતા જાની, each with a photo of the paper or the cheque");

  // Last year's book: full, returned and closed.
  const old = await book("12", 1101, 1120, lastCycle);
  await api("POST", `/slips/books/${old}/give`, { personId: who("રેખા સોલંકી"), date: day(300) });
  await fill(rekha, old, 1101, 20, 290, [], lastCycle);
  await api("POST", `/slips/books/${old}/return`);
  await api("POST", `/slips/books/${old}/archive`);

  // Donations that came straight to the bank, without a paper slip.
  for (const [ago, rupees, donorName, village, mode, reference, pan] of [
    [18, 25000, "શ્રી હરિ ટ્રેડર્સ", "સુરત", "bank", "NEFT N3462210988", "AAAFS1234K"],
    [7, 11000, "કિરીટભાઈ માંગુકિયા", "અમદાવાદ", "upi", "UPI629910", null],
    [2, 5100, "દક્ષાબેન વેકરિયા", "ભાવનગર", "bank", "IMPS 634100211", null],
  ]) {
    await treasurer("POST", "/donations", {
      date: day(ago),
      amountPaise: rupees * 100,
      donorName,
      village,
      mode,
      reference,
      pan,
      purposeId: "donation_purpose:general",
    });
  }

  // Cash handed over: some confirmed by the treasurer, some still waiting.
  const give = async (as, ago, rupees, to, note = null) =>
    (await as("POST", "/cash/handovers", { date: day(ago), amountPaise: rupees * 100, to, note })).id;
  for (const id of [await give(jayesh, 25, 12000, "treasurer"), await give(jayesh, 9, 8000, "treasurer"), await give(rekha, 15, 6500, "treasurer")]) {
    await treasurer("POST", `/cash/handovers/${id}/confirm`);
  }
  await give(jayesh, 0, 3000, "treasurer");
  await give(vipul, 1, 2500, "bank", "બેંક ઓફ બરોડા, ગારિયાધાર");
  await trustee("POST", "/auth/logout");
  console.log("  + receipt books: 6 books, direct donations, cash handed over");
}

/** A big event with its duties, money and announcements, and a few dhun programs. */
async function seedEvents() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const login = async (phone) => {
    const as = client();
    await as("POST", "/auth/login", { phone, pin: DEMO_PIN });
    return as;
  };
  const [people, teams] = await Promise.all([api("GET", "/people"), api("GET", "/teams")]);
  const who = (name) => people.find((p) => p.name === name)?.id ?? null;
  const [trustee, treasurer, manager, jayesh, rekha] = await Promise.all(
    ["02", "03", "04", "06", "07"].map((tail) => login(`90000000${tail}`)),
  );
  const duty = (as, eventId, name, main, backup, helpers, note = null) =>
    as("POST", "/duties", {
      eventId,
      name,
      mainPersonId: who(main),
      backupPersonId: who(backup),
      helperIds: helpers.map(who).filter(Boolean),
      note,
    });
  const expense = (as, eventId, ago, rupees, category, paidFrom, vendor, note = null) =>
    as("POST", "/expenses", {
      eventId,
      date: day(ago),
      amountPaise: rupees * 100,
      categoryId: `expense_category:${category}`,
      placeId: virdi,
      paidFrom,
      vendor,
      note,
    });

  // 1. The big event, three weeks ago. Its account is still open.
  const { id: fest } = await manager("POST", "/events", {
    name: "ગૌ ભક્તિ મહોત્સવ",
    fromDate: day(24),
    toDate: day(22),
    venue: "વીરડી ગૌશાળા",
    leadPersonId: who("ભરત ડાભી"),
    note: "ડેમો કાર્યક્રમ: કથા, ગૌ પૂજન અને મહાપ્રસાદ",
  });
  for (const [name, main, backup, helpers, note] of [
    ["રસોડું અને મહાપ્રસાદ", "રેખા સોલંકી", "મનીષા કાકડિયા", ["કાજલ મકવાણા", "નયના ત્રિવેદી"], "ત્રણેય દિવસ બપોરે"],
    ["મંડપ અને બેઠક", "જયેશ વાઘેલા", "દિનેશ રાઠોડ", ["સંજય પરમાર"], null],
    ["સ્ટેજ, સાઉન્ડ અને લાઈટ", "વિપુલ ચૌહાણ", "સંજય પરમાર", [], null],
    ["દાન કાઉન્ટર", "ગીતા જાની", "કિશોર ગોહિલ", [], "પાવતી બુક 6"],
    ["પાર્કિંગ", "દિનેશ રાઠોડ", null, ["રાજુ ભરવાડ"], null],
    ["પાણી અને સફાઈ", "રાજુ ભરવાડ", "લાલજી ભરવાડ", [], null],
    ["મહેમાનોનું સ્વાગત", "મહેશ પટેલ", "ગીતા જાની", ["નયના ત્રિવેદી"], null],
    ["ગૌ પૂજન અને પશુની સંભાળ", "ડૉ. હિતેશ ભટ્ટ", "ભરત ડાભી", [], null],
  ]) {
    await duty(manager, fest, name, main, backup, helpers, note);
  }
  for (const [as, ago, rupees, category, paidFrom, vendor, note] of [
    [manager, 27, 45000, "other", "bank", "શક્તિ મંડપ સર્વિસ", "મંડપ, ખુરશી, ગાદલા"],
    [manager, 25, 38500, "food", "cash", "જલારામ કિરાણા", "અનાજ, તેલ, મસાલા"],
    [rekha, 24, 6200, "food", "own", null, "શાકભાજી અને દૂધ"],
    [jayesh, 24, 15000, "sound", "upi", "ઓમ સાઉન્ડ", "ત્રણ દિવસ"],
    [manager, 23, 9000, "wages", "cash", null, "રસોઈયા અને સફાઈ"],
    [jayesh, 23, 3400, "travel", "own", null, "કથાકારની ગાડી"],
    [manager, 22, 4800, "other", "cash", null, "ફૂલ, હાર અને પૂજાપો"],
  ]) {
    await expense(as, fest, ago, rupees, category, paidFrom, vendor, note);
  }

  // Money in: a receipt book kept at the donation counter, and two donations straight to the bank.
  const today = day(0);
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  const cycle = `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
  const { id: book } = await treasurer("POST", "/slips/books", { bookNo: "6", fromNo: 501, toNo: 600, cycle, eventId: fest });
  await treasurer("POST", `/slips/books/${book}/give`, { personId: who("ગીતા જાની"), date: day(25) });
  const COUNTER = [
    [1100, "cash", "રમણીકભાઈ પટેલ", "પરવડી"], [501, "cash", "કાંતાબેન શાહ", "ગારિયાધાર"], [2100, "upi", "ધીરુભાઈ વઘાસિયા", "સુરત"],
    [251, "cash", null, "વીરડી"], [5001, "cash", "નટુભાઈ કાકડિયા", "રૂપાવટી"], [1001, "cash", "હંસાબેન ડાભી", "વીરડી"],
    [11000, "cheque", "વલ્લભભાઈ સાવલિયા", "સુરત"], [501, "cash", "ભાવનાબેન જોશી", "ભાવનગર"], [151, "cash", null, null],
    [2501, "upi", "અરવિંદભાઈ લાઠિયા", "લુવારા"], [1100, "cash", "જશુબેન પરમાર", "વીરડી"], [5100, "cash", "ગોરધનભાઈ ધામેલિયા", "મોટા ચારોડિયા"],
    [501, "cash", "પુષ્પાબેન રાઠોડ", "સુરનગર"], [21000, "upi", "મનસુખભાઈ ગજેરા", "સુરત"], [1001, "cash", "શારદાબેન ભટ્ટ", "ગારિયાધાર"],
    [251, "cash", null, "નાની વાવડી"], [3100, "cash", "કિરીટભાઈ માંગુકિયા", "અમદાવાદ"], [751, "cash", "દક્ષાબેન વેકરિયા", "ભાવનગર"],
  ];
  for (const [i, [rupees, mode, donorName, village]] of COUNTER.entries()) {
    await trustee("POST", "/donations", {
      bookId: book,
      slipNo: 501 + i,
      // In the first days of April the festival was still in last year; its slips stay in this year's book.
      date: [day(24 - Math.floor((i * 3) / COUNTER.length)), `${year}-04-01`].sort()[1],
      amountPaise: rupees * 100,
      mode,
      reference: mode === "upi" ? `UPI${710000 + i * 37}` : mode === "cheque" ? "004512" : null,
      donorName,
      village,
      purposeId: "donation_purpose:general",
    });
  }
  for (const [ago, rupees, donorName, village, reference] of [
    [23, 51000, "શ્રી હરિ ટ્રેડર્સ", "સુરત", "NEFT N3399120045"],
    [20, 25000, "જયંતીભાઈ નાકરાણી", "મુંબઈ", "IMPS 631877002"],
  ]) {
    await treasurer("POST", "/donations", {
      eventId: fest,
      date: day(ago),
      amountPaise: rupees * 100,
      mode: "bank",
      reference,
      donorName,
      village,
      purposeId: "donation_purpose:general",
    });
  }
  const { id: counterCash } = await trustee("POST", "/cash/handovers", { date: day(21), amountPaise: 20000_00, to: "bank", note: "મહોત્સવની રોકડ" });
  await treasurer("POST", `/cash/handovers/${counterCash}/confirm`);

  // Announced on stage, and things given instead of money.
  for (const pledge of [
    { kind: "money", donorName: "વલ્લભભાઈ સાવલિયા", village: "સુરત", amountPaise: 51000_00, receivedPaise: 51000_00, note: "શેડ માટે" },
    { kind: "money", donorName: "મનસુખભાઈ ગજેરા", village: "સુરત", amountPaise: 25000_00, receivedPaise: 21000_00 },
    { kind: "money", donorName: "જયંતીભાઈ નાકરાણી", village: "મુંબઈ", amountPaise: 100000_00, receivedPaise: 25000_00, note: "બાકીના માર્ચ સુધીમાં" },
    { kind: "money", donorName: "પરેશભાઈ ઈટાલિયા", village: "અમદાવાદ", amountPaise: 11000_00 },
    { kind: "item", donorName: "ગોરધનભાઈ ધામેલિયા", village: "મોટા ચારોડિયા", item: "ઘઉં", quantity: "20 મણ", amountPaise: 9000_00 },
    { kind: "item", donorName: "નટુભાઈ કાકડિયા", village: "રૂપાવટી", item: "લીલો ઘાસચારો", quantity: "2 ટ્રેક્ટર", amountPaise: 14000_00 },
    { kind: "item", donorName: "હંસાબેન ડાભી", village: "વીરડી", item: "તેલના ડબ્બા", quantity: "5" },
  ]) {
    await manager("POST", `/events/${fest}/pledges`, pledge);
  }

  // 2. A dhun program that is over: a little money in, a little out.
  const { id: dhun } = await jayesh("POST", "/events", {
    name: "પરવડીમાં ધૂન",
    teamId: teams[0]?.id ?? null,
    fromDate: day(12),
    toDate: day(12),
    venue: "પરવડી",
    host: "ધીરુભાઈ વઘાસિયા",
    leadPersonId: who("જયેશ વાઘેલા"),
  });
  await jayesh("POST", "/donations", { eventId: dhun, date: day(12), amountPaise: 5100_00, mode: "cash", donorName: "ધીરુભાઈ વઘાસિયા", village: "પરવડી", purposeId: "donation_purpose:dhun" });
  await jayesh("POST", "/expenses", { eventId: dhun, date: day(12), amountPaise: 900_00, categoryId: "expense_category:travel", teamId: teams[0]?.id ?? null, paidFrom: "own", note: "ગાડી ભાડું" });
  await treasurer("POST", `/events/${dhun}/close`);

  // 3. Coming up: a dhun next week and a festival next month, with work already given out.
  await rekha("POST", "/events", {
    name: "રૂપાવટીમાં ધૂન",
    teamId: teams[1]?.id ?? null,
    fromDate: day(-8),
    toDate: day(-8),
    venue: "રૂપાવટી",
    host: "કાંતાબેન શાહ",
    leadPersonId: who("રેખા સોલંકી"),
  });
  const { id: pujan } = await manager("POST", "/events", {
    name: "મકરસંક્રાંતિ ગૌ પૂજન",
    fromDate: day(-34),
    toDate: day(-34),
    venue: "વીરડી ગૌશાળા",
    leadPersonId: who("ભરત ડાભી"),
  });
  await duty(manager, pujan, "ઘાસચારો અને લાડુ વહેંચણી", "સંજય પરમાર", "રાજુ ભરવાડ", ["દિનેશ રાઠોડ"]);
  await duty(manager, pujan, "દાન કાઉન્ટર", "કિશોર ગોહિલ", null, ["કાજલ મકવાણા"]);
  await duty(manager, pujan, "પાર્કિંગ", null, null, []);
  console.log("  + events: a big event with duties, money and announcements, and three more programs");
}

/** Who looks after what at each place, with someone to ask when they are away. */
/** Three bank accounts (one with an old balance) and four FDs: one about to mature, one already closed. */
async function seedMoney() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  // name, bank, branch, made-up account number, kind, balance in rupees, how many days old the balance is
  const ACCOUNTS = [
    ["મુખ્ય ખાતું", "સ્ટેટ બેંક ઓફ ઇન્ડિયા", "ગારિયાધાર", "31045678214", "savings", 482350, 2],
    ["ઘાસચારા ખાતું", "ભાવનગર ડિસ્ટ્રિક્ટ કો-ઓપ. બેંક", "વિરડી", "004512003417", "savings", 126400, 41],
    ["કાર્યક્રમ ખાતું", "બેંક ઓફ બરોડા", "ગારિયાધાર", "27890200001563", "current", 38900, 6],
  ];
  for (const [name, bankName, branch, accountNo, kind, balance, ago] of ACCOUNTS) {
    const { id } = await api("POST", "/finance/accounts", { name, bankName, branch, accountNo, kind });
    await api("POST", `/finance/accounts/${id}/balance`, { balancePaise: balance * 100, balanceOn: day(ago) });
    console.log(`  + ${name}`);
  }
  await seedStatement(day);
  // bank, made-up FD number, rupees, interest %, started days ago, matures in days, rupees at maturity, note
  const DEPOSITS = [
    ["સ્ટેટ બેંક ઓફ ઇન્ડિયા", "40218800157", 500000, 7.1, 350, 15, 536470, "ગૌશાળાના કાયમી ફંડની"],
    ["બેંક ઓફ બરોડા", "27890300004419", 300000, 6.85, 90, 275, 321100, null],
    ["ભાવનગર ડિસ્ટ્રિક્ટ કો-ઓપ. બેંક", "FD/2026/0318", 250000, 7.5, 200, 530, 289400, "નંદીશાળાના શેડ માટે"],
    // Matured a few days ago and not yet recorded as closed, so the money screen asks about it.
    ["બેંક ઓફ બરોડા", "27890300003871", 100000, 6.5, 370, -4, 106660, null],
  ];
  for (const [bankName, fdNo, rupees, rate, started, left, atEnd, note] of DEPOSITS) {
    await api("POST", "/finance/deposits", {
      bankName,
      fdNo,
      principalPaise: rupees * 100,
      rateBp: Math.round(rate * 100),
      startDate: day(started),
      maturityDate: day(-left),
      maturityPaise: atEnd * 100,
      note,
    });
    console.log(`  + FD ${fdNo}`);
  }
  const old = await api("POST", "/finance/deposits", {
    bankName: "સ્ટેટ બેંક ઓફ ઇન્ડિયા",
    fdNo: "40218800093",
    principalPaise: 200000_00,
    rateBp: 650,
    startDate: day(500),
    maturityDate: day(135),
    maturityPaise: 213340_00,
  });
  await api("POST", `/finance/deposits/${old.id}/close`, { closedOn: day(133), closedPaise: 213340_00 });
  console.log("  + closed FD");
  // An FD the bank renewed when it matured: the old one is closed and the new one starts that day.
  const renewed = await api("POST", "/finance/deposits", {
    bankName: "ભાવનગર ડિસ્ટ્રિક્ટ કો-ઓપ. બેંક",
    fdNo: "FD/2025/0112",
    principalPaise: 150000_00,
    rateBp: 725,
    startDate: day(430),
    maturityDate: day(65),
    maturityPaise: 160920_00,
  });
  await api("POST", `/finance/deposits/${renewed.id}/close`, {
    closedOn: day(65),
    closedPaise: 160920_00,
    renew: { fdNo: "FD/2026/0207", principalPaise: 160920_00, rateBp: 700, maturityDate: day(-300), maturityPaise: 172180_00 },
  });
  console.log("  + renewed FD");
}

/** Monthly pay for the four paid workers, three months of payments, and this month partly given. */
async function seedSalaries() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const people = await api("GET", "/people");
  const who = (name) => people.find((p) => p.name === name).id;
  const today = day(0);
  const monthOf = (back) => {
    const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - back);
    return d.toISOString().slice(0, 7);
  };
  // A payment day inside the given month, never after today.
  const on = (month, dayOfMonth) => {
    const wanted = `${month}-${String(dayOfMonth).padStart(2, "0")}`;
    return wanted > today ? today : wanted;
  };
  // name, rupees a month, how they are paid, note
  const STAFF = [
    ["ભરત ડાભી", 18000, "bank", null],
    ["ડૉ. હિતેશ ભટ્ટ", 12000, "bank", "અઠવાડિયે ત્રણ દિવસ આવે છે"],
    ["રાજુ ભરવાડ", 11000, "cash", "રહેવાનું ગૌશાળામાં"],
    ["લાલજી ભરવાડ", 10000, "cash", null],
  ];
  for (const [name, rupees, mode, note] of STAFF) {
    const personId = who(name);
    await api("PUT", `/salary/staff/${personId}`, { monthlyPaise: rupees * 100, startDate: `${monthOf(3)}-01`, note });
    // The three months before this one were paid in full, early in the following month.
    for (const back of [3, 2, 1]) {
      await api("POST", "/salary/payments", {
        personId,
        month: monthOf(back),
        kind: "salary",
        amountPaise: rupees * 100,
        paidOn: on(monthOf(back - 1), 3),
        mode,
      });
    }
    console.log(`  + ${name}`);
  }
  const month = monthOf(0);
  const give = (name, kind, rupees, mode, dayOfMonth, note = null) =>
    api("POST", "/salary/payments", { personId: who(name), month, kind, amountPaise: rupees * 100, paidOn: on(month, dayOfMonth), mode, note });
  // This month: the manager is paid, one cowherd took an advance, the other got part, the doctor is waiting.
  await give("ભરત ડાભી", "salary", 18000, "bank", 5);
  await give("રાજુ ભરવાડ", "advance", 3000, "cash", 2, "દીકરીની ફી માટે");
  await give("લાલજી ભરવાડ", "salary", 6000, "cash", 6);
  const wrong = await give("લાલજી ભરવાડ", "salary", 600, "cash", 6);
  await api("POST", `/salary/payments/${wrong.id}/cancel`, { reason: "ભૂલથી 6000 ને બદલે 600 લખાયા હતા" });
  // The cowherd got a raise from this month; the months before keep the old pay.
  await api("PUT", `/salary/staff/${who("રાજુ ભરવાડ")}`, {
    monthlyPaise: 12000_00,
    startDate: `${monthOf(3)}-01`,
    fromMonth: month,
    note: "રહેવાનું ગૌશાળામાં",
  });
  // Diwali bonus, given with last month's pay.
  for (const [name, rupees] of [["રાજુ ભરવાડ", 2100], ["લાલજી ભરવાડ", 2100]]) {
    await api("POST", "/salary/payments", {
      personId: who(name),
      month: monthOf(1),
      kind: "bonus",
      amountPaise: rupees * 100,
      paidOn: on(monthOf(1), 8),
      mode: "cash",
      note: "દિવાળી બોનસ",
    });
  }
}

/** Six weeks of statement lines for the main account, ending at the balance typed in above. */
async function seedStatement(day) {
  const { accounts } = await api("GET", "/finance");
  const main = accounts.find((a) => a.name === "મુખ્ય ખાતું");
  // days ago, what the bank prints, reference, rupees out, rupees in
  const LINES = [
    [44, "BY TRANSFER-UPI/CR/630155201874/RAMNIKBHAI P/SBIN/DONATION", "UPI630155201874", 0, 5001],
    [43, "CASH DEPOSIT-SELF-GARIYADHAR", null, 0, 20000],
    [41, "TO TRANSFER-NEFT/SHREE KRISHNA GHASCHARA/GREEN FODDER", "NEFT4410078123", 64000, 0],
    [40, "BY TRANSFER-UPI/CR/630498117302/KANTABEN S/BARB/TITHI", "UPI630498117302", 0, 1100],
    [38, "CHEQUE DEPOSIT-MICR CLG-PATEL TRADERS", "CHQ 118204", 0, 25000],
    [36, "TO TRANSFER-PGVCL BILL PAYMENT-04511002893", "BBPS77120945", 8460, 0],
    [34, "BY TRANSFER-UPI/CR/631077542210/JAGDISH V/HDFC/GAUSEVA", "UPI631077542210", 0, 2100],
    [34, "BY TRANSFER-UPI/CR/631077549981/JAGDISH V/HDFC/GAUSEVA", "UPI631077549981", 0, 2100],
    [33, "TO TRANSFER-NEFT/BHARATBHAI DABHI/SALARY", "NEFT4418830017", 18000, 0],
    [33, "TO TRANSFER-NEFT/DR HITESH BHATT/SALARY", "NEFT4418830018", 12000, 0],
    [30, "CASH DEPOSIT-SELF-GARIYADHAR", null, 0, 12000],
    [28, "TO TRANSFER-NEFT/UMIYA MEDICAL STORES/VET MEDICINE", "NEFT4425561190", 14350, 0],
    [26, "BY TRANSFER-NEFT/CR/GUJ GAUSEVA AAYOG/SAHAY SEP", "NEFT4427003451", 0, 165600],
    [24, "CASH WITHDRAWAL-SELF-CHQ 554120", "CHQ 554120", 40000, 0],
    [22, "TO TRANSFER-NEFT/SHREE KRISHNA GHASCHARA/DRY FODDER", "NEFT4431198802", 96500, 0],
    [20, "CASH DEPOSIT-SELF-GARIYADHAR", null, 0, 20000],
    [19, "BY TRANSFER-UPI/CR/632240016675/MAHOTSAV DAAN/SBIN", "UPI632240016675", 0, 11000],
    [19, "BY TRANSFER-UPI/CR/632240019921/HARESHBHAI K/ICIC/DONATION", "UPI632240019921", 0, 5100],
    [16, "TO TRANSFER-NEFT/JAY AMBE MANDAP SERVICE/MAHOTSAV", "NEFT4436650072", 38000, 0],
    [14, "INTEREST CREDIT", null, 0, 3412],
    [12, "TO TRANSFER-NEFT/RAMDEV TRACTOR GARAGE/REPAIR", "NEFT4440027615", 7800, 0],
    [9, "BY TRANSFER-UPI/CR/633415570093/DILIPBHAI M/SBIN/GHASCHARO", "UPI633415570093", 0, 2500],
    [8, "TO TRANSFER-NEFT/BHARATBHAI DABHI/SALARY", "NEFT4444410920", 18000, 0],
    [6, "CASH DEPOSIT-SELF-GARIYADHAR", null, 0, 6500],
    [5, "SMS CHARGES Q3 INCL GST", null, 17.7, 0],
    [3, "BY TRANSFER-UPI/CR/634102288417/VIRDI YUVAK MANDAL/BARB", "UPI634102288417", 0, 11111],
    [2, "TO TRANSFER-NEFT/SHREE KRISHNA GHASCHARA/GREEN FODDER", "NEFT4449978134", 52000, 0],
  ];
  // Work back from the closing balance so the last line matches what was typed in.
  const paise = (rupees) => Math.round(rupees * 100);
  let balance = main.balancePaise - LINES.reduce((s, [, , , out, into]) => s + paise(into) - paise(out), 0);
  const seen = new Map();
  const rows = LINES.map(([ago, description, refNo, out, into]) => {
    balance += paise(into) - paise(out);
    const row = { date: day(ago), description, refNo, debitPaise: paise(out), creditPaise: paise(into), balancePaise: balance };
    const key = JSON.stringify(row);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return { ...row, twin: seen.get(key) };
  });
  const out = await api("POST", `/finance/accounts/${main.id}/import`, { fileName: "statement-demo.csv", rows });
  console.log(`  + statement: ${out.added} lines`);
}

/** What the two places, the mandals and the trust own, with who keeps each thing. */
async function seedThings() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const [people, teams] = await Promise.all([api("GET", "/people"), api("GET", "/teams")]);
  const who = (name) => people.find((p) => p.name === name)?.id ?? null;
  const [t1, t2, t3] = teams.map((t) => t.id);
  const P = (placeId) => ({ placeId });
  const T = (teamId) => ({ teamId });
  // name, kind, owner, kept by, how many, condition, cost in rupees, bought days ago, note
  const THINGS = [
    ["ટ્રેક્ટર", "vehicle", P(virdi), "રાજુ ભરવાડ", 1, "good", 620000, 1100, "GJ-04 નંબરનું, વીમો દર જૂનમાં"],
    ["ટ્રોલી", "vehicle", P(virdi), "રાજુ ભરવાડ", 1, "good", 95000, 1100, null],
    ["ચાફ કટર મશીન", "machine", P(virdi), "રાજુ ભરવાડ", 1, "good", 48000, 640, null],
    ["પાણીની મોટર", "machine", P(virdi), "સંજય પરમાર", 2, "repair", 36000, 420, "એક મોટર બળી ગઈ છે"],
    ["દૂધના કેન", "other", P(virdi), "રાજુ ભરવાડ", 12, "good", null, null, null],
    ["દવાખાનાની કીટ", "other", P(virdi), "ડૉ. હિતેશ ભટ્ટ", 1, "good", 18500, 200, null],
    ["હાથથી ચાલતું ચાફ કટર", "machine", P(nandi), "લાલજી ભરવાડ", 1, "good", 9000, 900, null],
    ["પાણીની ટાંકી (5000 લિટર)", "other", P(nandi), "લાલજી ભરવાડ", 1, "good", 32000, 500, null],
    ["હાથલારી", "other", P(nandi), "લાલજી ભરવાડ", 3, "repair", 13500, 760, "બે લારીના પૈડાં બદલવાના છે"],
    ["હાર્મોનિયમ", "sound", T(t1), "જયેશ વાઘેલા", 1, "good", 14000, 800, null],
    ["ઢોલક", "sound", T(t1), "જયેશ વાઘેલા", 2, "good", 5200, 800, null],
    ["મંજીરા (જોડી)", "sound", T(t1), "નયના ત્રિવેદી", 10, "good", 2500, 800, null],
    ["સાઉન્ડ સિસ્ટમ (એમ્પ્લીફાયર અને 2 સ્પીકર)", "sound", T(t1), "સંજય પરમાર", 1, "good", 42000, 380, null],
    ["માઈક", "sound", T(t1), "સંજય પરમાર", 4, "good", 6000, 380, null],
    ["હાર્મોનિયમ", "sound", T(t2), "રેખા સોલંકી", 1, "repair", 12500, 950, "એક સૂર બરાબર નથી વાગતો"],
    ["ઢોલક", "sound", T(t2), "કાજલ મકવાણા", 1, "good", 2600, 950, null],
    ["મંજીરા (જોડી)", "sound", T(t2), "મનીષા કાકડિયા", 8, "good", 2000, 950, null],
    ["માઈક અને નાનું સ્પીકર", "sound", T(t2), "રેખા સોલંકી", 1, "good", 9500, 300, null],
    ["હાર્મોનિયમ", "sound", T(t3), "વિપુલ ચૌહાણ", 1, "good", 13000, 600, null],
    ["તબલા (જોડી)", "sound", T(t3), "દિનેશ રાઠોડ", 1, "good", 7500, 600, null],
    ["મંજીરા (જોડી)", "sound", T(t3), "વિપુલ ચૌહાણ", 6, "good", 1500, 600, null],
    ["જનરેટર", "machine", {}, "ભરત ડાભી", 1, "good", 78000, 700, null],
    ["રસોડાના મોટા તપેલા", "kitchen", {}, "ગીતા જાની", 8, "good", 26000, 1300, null],
    ["થાળી અને વાટકા (સેટ)", "kitchen", {}, "ગીતા જાની", 500, "good", 45000, 1300, null],
    ["ખુરશી", "furniture", {}, "ભરત ડાભી", 150, "good", 60000, 520, null],
    ["મંડપનો સામાન", "furniture", {}, "ભરત ડાભી", 1, "good", 85000, 520, "પાઈપ, કાપડ અને દોરડાં"],
    ["જૂનું જનરેટર", "machine", {}, null, 1, "unusable", null, null, "ભંગારમાં આપવાનું છે"],
  ];
  for (const [name, kind, owner, keeper, quantity, condition, cost, bought, note] of THINGS) {
    await api("POST", "/assets", {
      name,
      kindId: `asset_kind:${kind}`,
      ...owner,
      withPersonId: who(keeper),
      quantity,
      condition,
      costPaise: cost ? cost * 100 : null,
      boughtOn: bought ? day(bought) : null,
      note,
    });
    console.log(`  + ${name}`);
  }
}

async function seedDuties() {
  const people = await api("GET", "/people");
  const who = (name) => people.find((p) => p.name === name)?.id ?? null;
  // work, place, main person, backup, note
  const DUTIES = [
    ["ચારો અને ખાણ", virdi, "રાજુ ભરવાડ", "ભરત ડાભી", "રોજ સવારે અને સાંજે"],
    ["પાણી અને સફાઈ", virdi, "રાજુ ભરવાડ", "સંજય પરમાર", null],
    ["દવાખાનું અને બીમાર પશુ", virdi, "ડૉ. હિતેશ ભટ્ટ", "ભરત ડાભી", null],
    ["લાઈટ અને મોટર", virdi, "સંજય પરમાર", null, null],
    ["દાન પાવતી બુક", virdi, "કિશોર ગોહિલ", "ગીતા જાની", null],
    ["ચારો અને પાણી", nandi, "લાલજી ભરવાડ", "વિપુલ ચૌહાણ", null],
    ["દવા અને રસી", nandi, "ડૉ. હિતેશ ભટ્ટ", "લાલજી ભરવાડ", null],
    ["વાડ અને દરવાજા", nandi, null, null, "ચોમાસા પહેલાં રીપેર કરવાનું છે"],
    ["હિસાબ અને બેંક", null, "કિશોર ગોહિલ", "મહેશ પટેલ", null],
    ["સરકારી સહાયના કાગળ", null, "ભરત ડાભી", "કિશોર ગોહિલ", "દર મહિને પશુની ગણતરી મોકલવી"],
    ["મહેમાન અને કાર્યક્રમ", null, "ગીતા જાની", "રેખા સોલંકી", null],
  ];
  for (const [name, placeId, main, backup, note] of DUTIES) {
    await api("POST", "/duties", { name, placeId, mainPersonId: who(main), backupPersonId: who(backup), note });
    console.log(`  + ${name}`);
  }
}

/** A few weeks of expenses by different people, some checked, one rejected. */
async function seedExpenses() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const login = async (phone) => {
    const as = client();
    await as("POST", "/auth/login", { phone, pin: DEMO_PIN });
    return as;
  };
  const [trustee, treasurer, manager, doctor, jayesh, rekha, sanjay] = await Promise.all(
    ["02", "03", "04", "05", "06", "07", "09"].map((tail) => login(`90000000${tail}`)),
  );
  const teams = await api("GET", "/teams");
  // Made-up bills and payment proofs (all marked DEMO): photos as a phone takes them, and PDFs as shops and banks send them.
  const TYPES = { jpg: "image/jpeg", pdf: "application/pdf" };
  const file = (name) => async (as) => [
    (await as("POST", "/files", new Blob([readFileSync(new URL(`./${name}`, import.meta.url))], { type: TYPES[name.split(".").pop()] }))).id,
  ];

  // who, days ago, rupees, category, where, paid from, paid to, note, then: who checks it (or rejects it),
  // and last: the bill, and the proof of payment, where there is one.
  const rows = [
    [manager, 25, 12400, "building", { placeId: virdi }, "upi", "જય અંબે હાર્ડવેર", "શેડના પતરા બદલ્યા", trustee, "demo-bill-hardware.pdf", "demo-upi-hardware.jpg"],
    [manager, 20, 42000, "fodder", { placeId: virdi }, "bank", "શ્રી રામ ઘાસ ભંડાર", null, trustee, "demo-bill-fodder.pdf", "demo-bank-receipt.pdf"],
    [doctor, 16, 3200, "medical", { placeId: virdi }, "own", "કિસાન મેડિકલ", "રસી", treasurer, "demo-bill-medical.pdf"],
    [manager, 14, 1100, "water", { placeId: nandi }, "cash", null, "ટેન્કર", treasurer, "demo-bill-tanker.jpg"],
    [manager, 12, 6480, "electricity", { placeId: virdi }, "bank", "વીજ કંપની", null, treasurer, "demo-bill-light.pdf"],
    [sanjay, 9, 1500, "food", {}, "cash", null, null, { reject: treasurer, reason: "આ ખર્ચ બે વાર નોંધાયો છે" }],
    [manager, 8, 9000, "wages", { placeId: virdi }, "cash", null, "સફાઈ, 6 દિવસ", treasurer],
    [jayesh, 6, 2500, "sound", { teamId: teams[0]?.id }, "own", "ઓમ સાઉન્ડ", "માઈક રિપેર", treasurer, "demo-bill-sound.jpg"],
    [jayesh, 6, 1200, "travel", { teamId: teams[0]?.id }, "own", null, "ધૂન માટે ગાડી ભાડું", null],
    [manager, 5, 7250, "feed", { placeId: nandi }, "cash", "પટેલ ખાણ-દાણ", null, null, "demo-bill-feed.jpg"],
    [rekha, 4, 800, "travel", { teamId: teams[1]?.id }, "own", null, null, treasurer],
    [doctor, 3, 1850, "medical", { placeId: virdi }, "own", "કિસાન મેડિકલ", null, null, "demo-bill-medicine.jpg"],
    [manager, 2, 18500, "fodder", { placeId: virdi }, "cash", "શ્રી રામ ઘાસ ભંડાર", null, null, "demo-bill.jpg"],
    [sanjay, 1, 900, "vehicle", { placeId: virdi }, "own", null, "ટ્રેક્ટરનું ડીઝલ", null, "demo-bill-diesel.jpg"],
    [doctor, 0, 640, "medical", { placeId: nandi }, "own", null, "પાટા અને મલમ", null],
  ];
  for (const [as, ago, rupees, category, where, paidFrom, vendor, note, then, bill, proof] of rows) {
    const { id } = await as("POST", "/expenses", {
      date: day(ago),
      amountPaise: rupees * 100,
      categoryId: `expense_category:${category}`,
      ...where,
      paidFrom,
      vendor,
      note,
      attachmentIds: bill ? await file(bill)(as) : [],
      payPhotoIds: proof ? await file(proof)(as) : [],
    });
    if (then?.reject) await then.reject("POST", `/expenses/${id}/reject`, { reason: then.reason });
    else if (then) await then("POST", `/expenses/${id}/check`);
  }
  console.log("  + expenses: 15 entries, most with a bill (photo or PDF), some checked, one rejected, one waiting for a trustee");
}

/** Own-pocket money: the doctor already got his back; two volunteers are still owed theirs. */
async function seedPayback() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const treasurer = client();
  await treasurer("POST", "/auth/login", { phone: "9000000003", pin: DEMO_PIN });
  const doctor = (await api("GET", "/people")).find((p) => p.name === "ડૉ. હિતેશ ભટ્ટ");
  const owed = doctor ? (await treasurer("GET", `/payback/${doctor.id}`)).filter((e) => e.status === "checked") : [];
  if (!owed.length) return console.log("  (no checked own-pocket expense to pay back)");
  const shot = readFileSync(new URL("./demo-upi.jpg", import.meta.url));
  const { id: fileId } = await treasurer("POST", "/files", new Blob([shot], { type: "image/jpeg" }));
  await treasurer("POST", "/payback", {
    personId: doctor.id,
    expenseIds: owed.map((e) => e.id),
    date: day(14),
    mode: "upi",
    note: "રસીના પૈસા",
    attachmentIds: [fileId],
  });
  console.log("  + pay-backs: the doctor's own-pocket money given back by UPI with a screenshot, two volunteers still owed");
}

/**
 * A cattle register: an opening count, then six weeks of daily life. The opening count is on the 1st of the
 * month before last, so the demo aid claim for that month has a whole month of animals behind it.
 */
async function seedCattle() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const [year, month] = day(0).split("-").map(Number);
  const openingDay = new Date(Date.UTC(year, month - 3, 1)).toISOString().slice(0, 10);
  const openingAgo = Math.round((Date.parse(day(0)) - Date.parse(openingDay)) / 86400_000);
  const login = async (phone) => {
    const as = client();
    await as("POST", "/auth/login", { phone, pin: DEMO_PIN });
    return as;
  };
  const manager = await login("9000000004");
  const doctor = await login("9000000005");
  const entry = (as, ago, placeId, type, direction, count, reason, note = null, attachmentIds = []) =>
    as("POST", "/cattle/entries", {
      date: day(ago),
      placeId,
      typeId: `cattle_type:${type}`,
      direction,
      count,
      reasonId: `cattle_${direction}:${reason}`,
      note,
      attachmentIds,
    });
  const cow = readFileSync(new URL("./demo-cow.jpg", import.meta.url));
  const photo = async (as) => [(await as("POST", "/files", new Blob([cow], { type: "image/jpeg" }))).id];
  const move = (ago, from, to, type, count, note = null) =>
    manager("POST", "/cattle/moves", {
      date: day(ago),
      fromPlaceId: from,
      toPlaceId: to,
      typeId: `cattle_type:${type}`,
      count,
      note,
    });

  const opening = [
    [virdi, "cow", 182],
    [virdi, "calf", 46],
    [virdi, "bull", 9],
    [virdi, "bullock", 14],
    [virdi, "buffalo", 12],
    [virdi, "buffalo_calf", 5],
    [nandi, "bull", 38],
    [nandi, "bullock", 22],
    [nandi, "calf", 6],
  ];
  for (const [place, type, count] of opening) await entry(manager, openingAgo, place, type, "in", count, "opening");

  await entry(doctor, 40, virdi, "calf", "in", 1, "birth");
  await entry(manager, 36, virdi, "cow", "in", 3, "brought", "હાઈવે પરથી બચાવેલી");
  await entry(doctor, 33, virdi, "cow", "out", 1, "death", "ઘરડી, બીમાર હતી");
  await move(30, virdi, nandi, "bull", 4);
  await entry(doctor, 27, virdi, "calf", "in", 2, "birth");
  await entry(manager, 22, virdi, "cow", "in", 2, "donated", "ગામના દાતા તરફથી");
  await entry(doctor, 19, virdi, "calf", "out", 1, "death");
  await entry(manager, 15, nandi, "bull", "in", 2, "brought");
  await entry(doctor, 12, virdi, "calf", "in", 1, "birth");
  await entry(doctor, 12, virdi, "buffalo_calf", "in", 1, "birth");
  await entry(manager, 9, nandi, "bullock", "out", 2, "given", "ખેડૂતને ખેતી માટે");
  await move(6, virdi, nandi, "calf", 3, "મોટા થયેલા વાછરડા");
  await entry(manager, 3, virdi, "cow", "in", 4, "brought", "રસ્તે રખડતી હતી", await photo(manager));
  await entry(doctor, 2, nandi, "bullock", "out", 1, "death");
  await entry(doctor, 1, virdi, "calf", "in", 1, "birth");

  // A slip of the finger, cancelled and entered again the right way.
  const { id } = await entry(manager, 0, virdi, "cow", "in", 10, "brought");
  await manager("POST", `/cattle/entries/${id}/cancel`, { reason: "ભૂલથી 10 લખાયું, 1 જ ગાય આવી હતી" });
  await entry(manager, 0, virdi, "cow", "in", 1, "brought");
  await entry(doctor, 0, virdi, "calf", "in", 1, "birth");
  console.log("  + cattle count: opening numbers and six weeks of entries, one with a picture");
}

/**
 * Where the two places are, and the land each one has.
 * The map pins are rough spots near Virdi for the demo only; the real spot is set
 * on site from the place's own screen ("use the spot where I am now").
 */
async function seedLand() {
  if (virdi) await api("PATCH", `/places/${virdi}`, { lat: 21.512, lng: 71.618 });
  if (nandi) await api("PATCH", `/places/${nandi}`, { lat: 21.5205, lng: 71.6265 });
  const manager = client();
  await manager("POST", "/auth/login", { phone: "9000000004", pin: DEMO_PIN });
  const paper = readFileSync(new URL("./demo-paper.jpg", import.meta.url));
  const { id: paperId } = await manager("POST", "/files", new Blob([paper], { type: "image/jpeg" }));
  // Sizes are in hundredths: 1400 is 14 vigha.
  const use = (kind, areaValue, areaUnit = "vigha", note = null) => ({ useId: `land_use:${kind}`, areaValue, areaUnit, note });
  const parcels = [
    {
      placeId: virdi,
      name: "ગૌશાળાની મુખ્ય જમીન",
      surveyNo: "142/1",
      areaValue: 1400,
      ownership: "owned",
      uses: [
        use("fodder", 700, "vigha", "રજકો અને જુવાર"),
        use("shed", 300, "vigha", "4 શેડ"),
        use("godown", 2000, "guntha", "ઘાસ અને ખાણ-દાણ"),
        use("building", 1200, "guntha"),
        use("water", 1000, "guntha", "કૂવો અને 2 અવેડા"),
        use("temple", 800, "guntha"),
      ],
      attachmentIds: [paperId],
    },
    {
      placeId: virdi,
      name: "નદી કાંઠાનું ખેતર",
      surveyNo: "87",
      areaValue: 900,
      ownership: "donated",
      fromWhom: "એક દાતા પરિવાર (ડેમો)",
      uses: [use("fodder", 600), use("grazing", 300)],
    },
    {
      placeId: nandi,
      name: "નંદીશાળાની જમીન",
      surveyNo: "203/2",
      areaValue: 600,
      ownership: "owned",
      uses: [use("grazing", 300), use("shed", 200, "vigha", "2 શેડ"), use("water", 800, "guntha", "બોર")],
    },
    {
      placeId: nandi,
      name: "ભાડાનું ગોચર",
      surveyNo: "211",
      areaValue: 500,
      areaUnit: "acre",
      ownership: "leased",
      fromWhom: "ગ્રામ પંચાયત (ડેમો)",
      note: "દર વર્ષે ભાડું ભરવાનું",
      uses: [use("grazing", 500, "acre")],
    },
  ];
  for (const p of parcels) if (p.placeId) await manager("POST", "/land", { village: "વીરડી", areaUnit: "vigha", ...p });
  console.log("  + land: 4 pieces across the two places with their uses and one paper; rough demo map pins for both places");
}

/**
 * Made-up boundaries for the four demo pieces of land, so the map has shapes to show. Like the pins,
 * they are rough shapes near Virdi for the demo only, not the real fields: the real ones are walked
 * or drawn on the land's own screen. Corners are metres east and north of the place's pin. Three are
 * drawn close to the size on their papers; the river field is drawn about a quarter bigger, so the
 * screen's "the drawing does not match the papers" note can be seen. Only land without a boundary
 * is given one, so running the seed again changes nothing.
 */
async function seedBoundaries() {
  const pins = Object.fromEntries((await api("GET", "/places")).map((p) => [p.id, p]));
  const shapes = {
    "ગૌશાળાની મુખ્ય જમીન": [0, 0, [[-80, -70], [75, -75], [85, 60], [-10, 85], [-85, 55]]],
    "નદી કાંઠાનું ખેતર": [-300, 250, [[-76, -51], [76, -69], [88, 51], [-69, 63]]],
    "નંદીશાળાની જમીન": [0, 0, [[-52, -47], [52, -42], [47, 47], [-47, 52]]],
    "ભાડાનું ગોચર": [250, 180, [[-93, -52], [83, -62], [98, 31], [21, 72], [-88, 57]]],
  };
  const manager = client();
  await manager("POST", "/auth/login", { phone: "9000000004", pin: DEMO_PIN });
  let drawn = 0;
  for (const land of await manager("GET", "/land")) {
    const pin = pins[land.placeId];
    const shape = shapes[land.name];
    if (land.boundary || !shape || pin?.lat == null || pin?.lng == null) continue;
    const [east, north, corners] = shape;
    // About 111,320 metres to a degree of latitude; a degree of longitude is shorter by cos(latitude).
    const perLat = 111_320;
    const perLng = perLat * Math.cos((pin.lat * Math.PI) / 180);
    const boundary = corners.map(([x, y]) => [
      Math.round((pin.lat + (north + y) / perLat) * 1e6) / 1e6,
      Math.round((pin.lng + (east + x) / perLng) * 1e6) / 1e6,
    ]);
    await manager("PATCH", `/land/${land.id}`, { boundary });
    drawn++;
  }
  if (drawn) console.log(`  + land boundaries: ${drawn} rough made-up shapes near the demo pins`);
}

/** Two aid claims worked out from the register: the older one paid, the newer one awaited. */
async function seedAid() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const monthOf = (back) => {
    const [y, m] = day(0).split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1 - back, 1));
    const last = new Date(Date.UTC(y, m - back, 0));
    return { fromDate: first.toISOString().slice(0, 10), toDate: last.toISOString().slice(0, 10) };
  };
  const treasurer = client();
  await treasurer("POST", "/auth/login", { phone: "9000000003", pin: DEMO_PIN });
  const year = day(0).slice(0, 4);
  // The claim for the month before last was made early last month, and its money has come.
  const older = monthOf(2);
  const appliedOlder = monthOf(1).fromDate.slice(0, 8) + "06";
  const first = await treasurer("POST", "/aid", { ...older, appliedOn: appliedOlder, applicationNo: `DEMO/${year}/1187` });
  if (first.expectedPaise > 0) {
    await treasurer("POST", `/aid/${first.id}/receive`, { receivedPaise: first.expectedPaise, receivedOn: day(Math.min(9, Number(day(0).slice(8)) - 1)) });
  }
  // Last month's claim is made and the money is awaited.
  await treasurer("POST", "/aid", {
    ...monthOf(1),
    appliedOn: day(Math.min(5, Number(day(0).slice(8)) - 1)),
    applicationNo: `DEMO/${year}/1342`,
    note: "રજિસ્ટરની નકલ સાથે આપી",
  });
  console.log("  + government aid: one claim paid, one awaited");
}

console.log(`
Demo data is ready. Open ${BASE} and log in with PIN ${DEMO_PIN}:

  90000 00001  મહેશ પટેલ      Admin (sees everything)
  90000 00002  ગીતા જાની      Trustee
  90000 00003  કિશોર ગોહિલ    Treasurer
  90000 00004  ભરત ડાભી       Manager
  90000 00005  ડૉ. હિતેશ ભટ્ટ   Doctor
  90000 00006  જયેશ વાઘેલા    Mandal lead
  90000 00009  સંજય પરમાર     Volunteer
`);
