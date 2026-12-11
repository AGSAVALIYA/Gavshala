// Fills the LOCAL app with made-up members, logins, mandals, a cattle count and expenses so every
// screen has something to show. Run `npm run dev` first, then `npm run seed`.
//
// All names and phone numbers here are invented. This script refuses to run
// against anything but your own computer, so demo data can never reach the
// real Gavshala database.
import { readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  console.error("Demo data is only for a local copy of the app. Stopping.");
  process.exit(1);
}

export const DEMO_PIN = "246810";
const FIRST_PIN = "135790";
const ADMIN = { name: "મહેશ પટેલ", phone: "9000000001" };

const devVars = Object.fromEntries(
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

if ((await api("GET", "/expenses?scope=all")).length) {
  console.log("Expenses are already here.");
} else {
  await seedExpenses();
}

if ((await api("GET", "/slips/books")).length) {
  console.log("Receipt books are already here.");
} else {
  await seedSlips();
}

if ((await api("GET", "/duties")).length) {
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
  const slipPhoto = readFileSync(new URL("./demo-slip.jpg", import.meta.url));
  const photo = async (as) => [(await as("POST", "/files", new Blob([slipPhoto], { type: "image/jpeg" }))).id];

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
  const fill = async (as, bookId, fromNo, count, givenAgo, spoiledAt = []) => {
    for (let i = 0; i < count; i++) {
      const slipNo = fromNo + i;
      if (spoiledAt.includes(slipNo)) {
        await as("POST", "/donations/spoiled", { bookId, slipNo, reason: "પાવતી ફાટી ગઈ" });
        continue;
      }
      const mode = pick(MODES);
      const purpose = pick(PURPOSES);
      if (i === count - 1) {
        // The newest slip matches the made-up photo in demo-slip.jpg.
        await as("POST", "/donations", {
          bookId,
          slipNo,
          date: day(0),
          amountPaise: 1001_00,
          donorName: "રમણીકભાઈ પટેલ",
          village: "પરવડી",
          mode: "cash",
          purposeId: "donation_purpose:general",
          attachmentIds: await photo(as),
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
        mode,
        reference: mode === "upi" ? `UPI${400000 + rand(99999)}` : mode === "cheque" ? `00${1000 + rand(900)}` : null,
        purposeId: purpose && `donation_purpose:${purpose}`,
        attachmentIds: [],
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

  // Last year's book: full, returned and closed.
  const old = await book("12", 1101, 1120, lastCycle);
  await api("POST", `/slips/books/${old}/give`, { personId: who("રેખા સોલંકી"), date: day(300) });
  await fill(rekha, old, 1101, 20, 290);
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

/** Who looks after what at each place, with someone to ask when they are away. */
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
  const bill = readFileSync(new URL("./demo-bill.jpg", import.meta.url));
  const withBill = async (as) => [(await as("POST", "/files", new Blob([bill], { type: "image/jpeg" }))).id];

  // who, days ago, rupees, category, where, paid from, paid to, note, then: who checks it (or rejects it)
  const rows = [
    [manager, 25, 12400, "building", { placeId: virdi }, "upi", "જય અંબે હાર્ડવેર", "શેડના પતરા બદલ્યા", trustee],
    [manager, 20, 42000, "fodder", { placeId: virdi }, "bank", "શ્રી રામ ઘાસ ભંડાર", null, trustee],
    [doctor, 16, 3200, "medical", { placeId: virdi }, "own", "કિસાન મેડિકલ", "રસી", treasurer],
    [manager, 14, 1100, "water", { placeId: nandi }, "cash", null, "ટેન્કર", treasurer],
    [manager, 12, 6480, "electricity", { placeId: virdi }, "bank", "PGVCL", null, treasurer],
    [sanjay, 9, 1500, "food", {}, "cash", null, null, { reject: treasurer, reason: "આ ખર્ચ બે વાર નોંધાયો છે" }],
    [manager, 8, 9000, "wages", { placeId: virdi }, "cash", null, "સફાઈ, 6 દિવસ", treasurer],
    [jayesh, 6, 2500, "sound", { teamId: teams[0]?.id }, "own", "ઓમ સાઉન્ડ", "માઈક રિપેર", treasurer],
    [jayesh, 6, 1200, "travel", { teamId: teams[0]?.id }, "own", null, "ધૂન માટે ગાડી ભાડું", null],
    [manager, 5, 7250, "feed", { placeId: nandi }, "cash", "પટેલ ખાણ-દાણ", null, null],
    [rekha, 4, 800, "travel", { teamId: teams[1]?.id }, "own", null, null, null],
    [doctor, 3, 1850, "medical", { placeId: virdi }, "own", "કિસાન મેડિકલ", null, null, true],
    [manager, 2, 18500, "fodder", { placeId: virdi }, "cash", "શ્રી રામ ઘાસ ભંડાર", null, null, true],
    [sanjay, 1, 900, "vehicle", { placeId: virdi }, "own", null, "ટ્રેક્ટરનું ડીઝલ", null],
    [doctor, 0, 640, "medical", { placeId: nandi }, "own", null, "પાટા અને મલમ", null],
  ];
  for (const [as, ago, rupees, category, where, paidFrom, vendor, note, then, hasBill] of rows) {
    const { id } = await as("POST", "/expenses", {
      date: day(ago),
      amountPaise: rupees * 100,
      categoryId: `expense_category:${category}`,
      ...where,
      paidFrom,
      vendor,
      note,
      attachmentIds: hasBill ? await withBill(as) : [],
    });
    if (then?.reject) await then.reject("POST", `/expenses/${id}/reject`, { reason: then.reason });
    else if (then) await then("POST", `/expenses/${id}/check`);
  }
  console.log("  + expenses: 15 entries, some checked, one rejected, one waiting for a trustee");
}

/** About six weeks of a cattle register: an opening count, then daily life. */
async function seedCattle() {
  const day = (ago) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86400_000).toISOString().slice(0, 10);
  const login = async (phone) => {
    const as = client();
    await as("POST", "/auth/login", { phone, pin: DEMO_PIN });
    return as;
  };
  const manager = await login("9000000004");
  const doctor = await login("9000000005");
  const entry = (as, ago, placeId, type, direction, count, reason, note = null) =>
    as("POST", "/cattle/entries", {
      date: day(ago),
      placeId,
      typeId: `cattle_type:${type}`,
      direction,
      count,
      reasonId: `cattle_${direction}:${reason}`,
      note,
    });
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
  for (const [place, type, count] of opening) await entry(manager, 45, place, type, "in", count, "opening");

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
  await entry(manager, 3, virdi, "cow", "in", 4, "brought");
  await entry(doctor, 2, nandi, "bullock", "out", 1, "death");
  await entry(doctor, 1, virdi, "calf", "in", 1, "birth");

  // A slip of the finger, cancelled and entered again the right way.
  const { id } = await entry(manager, 0, virdi, "cow", "in", 10, "brought");
  await manager("POST", `/cattle/entries/${id}/cancel`, { reason: "ભૂલથી 10 લખાયું, 1 જ ગાય આવી હતી" });
  await entry(manager, 0, virdi, "cow", "in", 1, "brought");
  await entry(doctor, 0, virdi, "calf", "in", 1, "birth");
  console.log("  + cattle count: opening numbers and six weeks of entries");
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
