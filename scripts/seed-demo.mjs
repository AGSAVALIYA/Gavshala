// Fills the LOCAL app with made-up members, logins and mandals so every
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
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { "content-type": "application/json", origin: BASE, cookie },
      body: data === undefined ? undefined : JSON.stringify(data),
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

const [places, roles, teams, existing] = await Promise.all([
  api("GET", "/places"),
  api("GET", "/roles"),
  api("GET", "/teams"),
  api("GET", "/people"),
]);
if (existing.length > 1) {
  console.log("Demo data is already here. Nothing to do.");
  process.exit(0);
}

const virdi = places.find((p) => p.nameEn === "Virdi Gavshala")?.id ?? null;
const nandi = places.find((p) => p.nameEn === "Nandishala")?.id ?? null;
const role = (key) => roles.find((r) => r.key === key).id;
const me = await api("GET", "/auth/me");
await api("PATCH", `/people/${me.personId}`, { kind: "trustee", designation: "પ્રમુખ", placeId: virdi });

// key, name, honorific, phone (last two digits), kind, designation, place, boss, login role, mandals
const PEOPLE = [
  ["gita", "ગીતા જાની", "ben", "02", "trustee", "ટ્રસ્ટી", virdi, null, "trustee", []],
  ["kishor", "કિશોર ગોહિલ", "bhai", "03", "trustee", "ખજાનચી", virdi, null, "treasurer", []],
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
