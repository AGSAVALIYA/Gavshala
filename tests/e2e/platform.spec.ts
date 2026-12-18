import { type Page, expect, request, test } from "@playwright/test";
import { BASE } from "../../playwright.config";
import { type Api, PHONE, PIN, anonymous, apiAs, login, today, watchErrors } from "./helpers";

// The platform: first-run setup, logins and PINs, members, mandals, places, lists, roles and the history.
// Everything this file needs it creates itself (with numbers no other spec uses), so it can run
// before or after any other spec on the same database.

type Tree = { [key: string]: string | Tree };
// Loaded by a built path: the screens' files belong to the browser build, not to the tests' type check.
const i18nDir = "../../src/client/i18n/";
const { gu } = (await import(`${i18nDir}gu`)) as { gu: Tree };
const { en } = (await import(`${i18nDir}en`)) as { en: Tree };
const has = (tree: Tree, key: string) => {
  let at: string | Tree | undefined = tree;
  for (const part of key.split(".")) at = typeof at === "object" ? at[part] : undefined;
  if (typeof at === "string") return true;
  const parent = key.split(".").slice(0, -1).reduce<Tree | undefined>((t, p) => t?.[p] as Tree | undefined, tree);
  const last = key.split(".").at(-1)!;
  return typeof parent?.[`${last}_one`] === "string";
};

const STRONG = "482916";
const STRONG2 = "573028";
let serial = 0;
/** A mobile number nobody else uses: 7 + time + a counter. */
const newPhone = () => `7${String(Date.now()).slice(-7)}${String(serial++ % 100).padStart(2, "0")}`;

/** Adds a member (as admin) and, if asked, gives them a login with these role keys. */
async function member(admin: Api, name: string, opts: { roleKeys?: string[]; phone?: string; extra?: object } = {}) {
  const phone = opts.phone ?? newPhone();
  const made = await admin.post("/people", { name, phone, ...opts.extra });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  let userId: string | null = null;
  if (opts.roleKeys) {
    const roles = (await admin.get("/roles")).body as { id: string; key: string | null }[];
    const roleIds = opts.roleKeys.map((k) => roles.find((r) => r.key === k || r.id === k)!.id);
    const given = await admin.post(`/people/${made.body.id}/login`, { pin: STRONG, roleIds });
    expect(given.status, JSON.stringify(given.body)).toBe(201);
    userId = given.body.userId;
  }
  return { id: made.body.id as string, phone, userId: userId as string };
}

/** A logged-in API client for a phone and PIN (not one of the demo logins). */
async function apiLogin(phone: string, pin: string) {
  const ctx = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
  const res = await ctx.post("/api/auth/login", { data: { phone, pin } });
  const call = async (method: string, path: string, data?: unknown) => {
    const r = await ctx.fetch(`/api${path}`, { method, data });
    const text = await r.text();
    return { status: r.status(), body: text ? JSON.parse(text) : null };
  };
  return {
    login: { status: res.status(), body: await res.json().catch(() => null) },
    get: (path: string) => call("GET", path),
    post: (path: string, data: unknown = {}) => call("POST", path, data),
    patch: (path: string, data: unknown) => call("PATCH", path, data),
    put: (path: string, data: unknown) => call("PUT", path, data),
    dispose: () => ctx.dispose(),
  };
}

let admin: Api;
test.beforeAll(async () => {
  admin = await apiAs("admin");
});

test.describe("logins and sessions", () => {
  test("setup runs only once", async () => {
    const api = await anonymous();
    expect((await api.get("/setup/status")).body).toEqual({ needsSetup: false });
    const again = await api.post("/setup", { token: "anything", name: "X", phone: "9876543210", pin: STRONG });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("already_set_up");
  });

  test("the session cookie is http-only, same-site and long-lived", async () => {
    const ctx = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
    const res = await ctx.post("/api/auth/login", { data: { phone: PHONE.volunteer, pin: PIN } });
    const cookie = res.headers()["set-cookie"] ?? "";
    expect(cookie).toMatch(/gs_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=7776000/);
    expect(res.headers()["cache-control"]).toBe("no-store");
    // Logging out ends the session on the server, not only on the phone.
    expect((await ctx.post("/api/auth/logout", { data: {} })).status()).toBe(200);
    expect((await ctx.get("/api/auth/me")).status()).toBe(401);
    await ctx.dispose();
  });

  test("a write from another website is refused (CSRF)", async () => {
    // Log in through a normal client, then reuse the cookie from a page on another site.
    const good = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
    await good.post("/api/auth/login", { data: { phone: PHONE.admin, pin: PIN } });
    const cookies = (await good.storageState()).cookies;
    const evil = await request.newContext({
      baseURL: BASE,
      extraHTTPHeaders: { origin: "https://evil.example" },
      storageState: { cookies, origins: [] },
    });
    const res = await evil.post("/api/people", { data: '{"name":"Planted"}', headers: { "content-type": "text/plain" } });
    expect(res.status()).toBe(403);
    // A form post is refused just the same.
    const form = await evil.post("/api/auth/logout", { form: { a: "1" } });
    expect(form.status()).toBe(403);
    await Promise.all([good.dispose(), evil.dispose()]);
  });

  test("wrong PINs count down, the fifth locks for 15 minutes, and a new PIN from the admin unlocks", async () => {
    const m = await member(admin, "તાળું પરીક્ષણ", { roleKeys: ["volunteer"] });
    for (let i = 1; i <= 4; i++) {
      const res = await apiLogin(m.phone, "111222");
      expect(res.login.status).toBe(401);
      expect(res.login.body).toEqual({ error: "wrong_login", triesLeft: 5 - i });
      await res.dispose();
    }
    const fifth = await apiLogin(m.phone, "111222");
    expect(fifth.login.status).toBe(429);
    expect(fifth.login.body).toEqual({ error: "login_locked", retryAfter: 900 });
    // Even the right PIN waits until the lock is over.
    const right = await apiLogin(m.phone, STRONG);
    expect(right.login.status).toBe(429);
    expect(right.login.body.retryAfter).toBeGreaterThan(890);
    // An unknown number says only "wrong", with no count that would show the number has a login.
    const unknown = await apiLogin(newPhone(), STRONG);
    expect(unknown.login.body).toEqual({ error: "wrong_login" });

    expect((await admin.post(`/users/${m.userId}/reset-pin`, { pin: STRONG2 })).status).toBe(200);
    const after = await apiLogin(m.phone, STRONG2);
    expect(after.login.status).toBe(200);
    expect((await after.get("/auth/me")).body.mustChangePin).toBe(true);
    await Promise.all([fifth.dispose(), right.dispose(), unknown.dispose(), after.dispose()]);
  });

  test("the first PIN must be changed; changing it signs out other phones", async () => {
    const m = await member(admin, "પિન પરીક્ષણ", { roleKeys: ["volunteer"] });
    const phoneA = await apiLogin(m.phone, STRONG);
    const phoneB = await apiLogin(m.phone, STRONG);
    expect((await phoneA.get("/auth/me")).body.mustChangePin).toBe(true);
    expect((await phoneA.post("/auth/change-pin", { currentPin: STRONG, newPin: "111111" })).body.error).toBe("weak_pin");
    expect((await phoneA.post("/auth/change-pin", { currentPin: STRONG, newPin: STRONG })).body.error).toBe("same_pin");
    const wrong = await phoneA.post("/auth/change-pin", { currentPin: "000999", newPin: STRONG2 });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({ error: "wrong_current_pin", triesLeft: 4 });
    expect((await phoneA.post("/auth/change-pin", { currentPin: STRONG, newPin: STRONG2 })).status).toBe(200);
    expect((await phoneA.get("/auth/me")).body.mustChangePin).toBe(false);
    // The chosen language is kept on the account, and the change is in the history.
    expect((await phoneA.post("/auth/lang", { lang: "en" })).status).toBe(200);
    expect((await phoneA.get("/auth/me")).body.lang).toBe("en");
    expect((await admin.get(`/audit?entity=user&entityId=${m.userId}&limit=1`)).body[0].after).toEqual({ lang: "en" });
    expect((await phoneB.get("/auth/me")).status).toBe(401);
    // The wrong try above was forgotten once the PIN was changed.
    const fresh = await apiLogin(m.phone, STRONG2);
    expect(fresh.login.status).toBe(200);
    await Promise.all([phoneA.dispose(), phoneB.dispose(), fresh.dispose()]);
  });

  test("switching a login off, or a member who stops serving, ends their open session at once", async () => {
    const m = await member(admin, "બંધ લોગિન પરીક્ષણ", { roleKeys: ["volunteer"] });
    const phone = await apiLogin(m.phone, STRONG);
    expect((await phone.get("/people")).status).toBe(200);

    expect((await admin.patch(`/users/${m.userId}`, { isActive: false })).status).toBe(200);
    expect((await phone.get("/people")).status).toBe(401);
    const off = await apiLogin(m.phone, STRONG);
    expect(off.login.status).toBe(403);
    expect(off.login.body.error).toBe("login_off");
    // A wrong PIN still says only "wrong": a stranger does not learn the login is off.
    expect((await apiLogin(m.phone, "999888")).login.body.error).toBe("wrong_login");

    expect((await admin.patch(`/users/${m.userId}`, { isActive: true })).status).toBe(200);
    const back = await apiLogin(m.phone, STRONG);
    expect(back.login.status).toBe(200);
    expect((await admin.patch(`/people/${m.id}`, { isActive: false })).status).toBe(200);
    expect((await back.get("/people")).status).toBe(401);
    expect((await apiLogin(m.phone, STRONG)).login.body.error).toBe("login_off");
    // No new login for someone who is not serving.
    const other = await member(admin, "સેવામાં નથી");
    await admin.patch(`/people/${other.id}`, { isActive: false });
    const refused = await admin.post(`/people/${other.id}/login`, { pin: STRONG, roleIds: [(await admin.get("/roles")).body[0].id] });
    expect(refused.body.error).toBe("person_not_serving");
    await Promise.all([phone.dispose(), off.dispose(), back.dispose()]);
  });
});

test.describe("who may do what", () => {
  test("every route needs a login", async () => {
    const api = await anonymous();
    const reads = [
      "/auth/me", "/people", "/people/x", "/places", "/teams", "/roles", "/duties", "/audit", "/lists", "/settings",
      "/cattle/summary", "/cattle/entries", "/cattle/entries/x", "/files/x", "/expenses", "/expenses/x", "/payback", "/payback/x",
      "/slips/books", "/slips/books/x", "/donations", "/donations/x", "/cash", "/events", "/events/x/account", "/events/x/pledges",
      "/finance", "/finance/accounts/x/txns", "/assets", "/salary", "/land", "/aid", "/aid/expected",
    ];
    for (const path of reads) expect((await api.get(path)).status, path).toBe(401);
    const writes: [string, string][] = [
      ["POST", "/people"], ["PATCH", "/people/x"], ["POST", "/people/x/login"], ["PATCH", "/users/x"], ["POST", "/users/x/reset-pin"],
      ["POST", "/places"], ["PATCH", "/places/x"], ["POST", "/teams"], ["PATCH", "/teams/x"], ["PUT", "/teams/x/members"],
      ["POST", "/roles"], ["PUT", "/roles/x"], ["POST", "/duties"], ["PATCH", "/duties/x"], ["POST", "/lists"], ["PATCH", "/lists/x"],
      ["PUT", "/settings"], ["POST", "/auth/logout"], ["POST", "/auth/change-pin"], ["POST", "/auth/lang"], ["PATCH", "/auth/profile"],
      ["POST", "/files"], ["POST", "/expenses"], ["POST", "/cattle/entries"], ["POST", "/donations"], ["POST", "/events"],
      ["POST", "/finance/accounts"], ["POST", "/assets"], ["POST", "/salary/payments"], ["POST", "/land"], ["POST", "/aid"],
    ];
    for (const [method, path] of writes) {
      const res = method === "POST" ? await api.post(path, {}) : method === "PATCH" ? await api.patch(path, {}) : await api.put(path, {});
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  test("a volunteer is refused everything that needs a right", async () => {
    const vol = await apiAs("volunteer");
    const someone = (await admin.get("/people")).body[0].id;
    const adminMe = (await admin.get("/auth/me")).body;
    const refused: [string, string, unknown?][] = [
      ["POST", "/people", { name: "X" }],
      ["PATCH", `/people/${someone}`, { name: "X" }],
      ["POST", `/people/${someone}/login`, { pin: STRONG, roleIds: ["x"] }],
      ["PATCH", `/users/${adminMe.userId}`, { isActive: false }],
      ["POST", `/users/${adminMe.userId}/reset-pin`, { pin: STRONG }],
      ["POST", "/places", { nameGu: "X", nameEn: "X" }],
      ["POST", "/teams", { nameGu: "X", nameEn: "X" }],
      ["POST", "/roles", { nameGu: "X", nameEn: "X", permissions: [] }],
      ["POST", "/lists", { list: "cattle_type", nameGu: "X", nameEn: "X" }],
      ["PUT", "/settings", { aidRatePaise: 1 }],
      ["GET", "/audit"],
      ["GET", "/finance"],
      ["POST", "/duties", { name: "X" }],
    ];
    for (const [method, path, data] of refused) {
      const res =
        method === "GET" ? await vol.get(path) : method === "POST" ? await vol.post(path, data) : method === "PATCH" ? await vol.patch(path, data) : await vol.put(path, data);
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    // Their own things they may change.
    expect((await vol.patch("/auth/profile", { honorific: "bhai" })).status).toBe(200);
    // Salaries: only their own.
    const pay = (await vol.get("/salary")).body;
    const me = (await vol.get("/auth/me")).body;
    expect(pay.staff.every((s: { personId: string }) => s.personId === me.personId)).toBe(true);
  });

  test("nobody can give a right they do not hold, nor change their own login", async () => {
    const adminMe = (await admin.get("/auth/me")).body;
    // The admin cannot switch off, demote, reset or stop their own login.
    expect((await admin.patch(`/users/${adminMe.userId}`, { isActive: false })).body.error).toBe("cannot_change_own_login");
    expect((await admin.post(`/users/${adminMe.userId}/reset-pin`, { pin: STRONG })).body.error).toBe("cannot_change_own_login");
    expect((await admin.patch(`/people/${adminMe.personId}`, { isActive: false })).body.error).toBe("cannot_change_own_login");
    // The admin role always keeps "everything".
    const roles = (await admin.get("/roles")).body as { id: string; key: string; nameGu: string; nameEn: string; permissions: string[] }[];
    const adminRole = roles.find((r) => r.key === "admin")!;
    await admin.put(`/roles/${adminRole.id}`, { nameGu: adminRole.nameGu, nameEn: adminRole.nameEn, permissions: [] });
    expect((await admin.get("/roles")).body.find((r: { id: string }) => r.id === adminRole.id).permissions).toEqual(["*"]);

    // A "login keeper" may give logins and edit roles, but holds nothing about money.
    const keeperRole = await admin.post("/roles", {
      nameGu: `લોગિન સંભાળનાર ${serial}`,
      nameEn: `Login keeper ${serial++}`,
      permissions: ["people.manage", "users.manage", "roles.manage", "expenses.add", "slips.fill"],
    });
    expect(keeperRole.status).toBe(201);
    const keeper = await member(admin, "લોગિન સંભાળનાર", { roleKeys: [keeperRole.body.id] });
    const k = await apiLogin(keeper.phone, STRONG);
    expect((await k.post("/auth/change-pin", { currentPin: STRONG, newPin: STRONG2 })).status).toBe(200);

    const target = await member(admin, "નવો સ્વયંસેવક");
    // Giving the admin or treasurer role would hand out rights the keeper does not have.
    const given = await k.post(`/people/${target.id}/login`, { pin: STRONG, roleIds: [adminRole.id] });
    expect(given.status).toBe(403);
    expect(given.body.error).toBe("not_your_permission");
    const treasurer = roles.find((r) => r.key === "treasurer")!;
    expect((await k.post(`/people/${target.id}/login`, { pin: STRONG, roleIds: [treasurer.id] })).body.error).toBe("not_your_permission");
    // Nor can they touch a login with more rights than theirs: no reset PIN, no switching off.
    expect((await k.post(`/users/${adminMe.userId}/reset-pin`, { pin: STRONG })).body.error).toBe("not_your_permission");
    expect((await k.patch(`/users/${adminMe.userId}`, { isActive: false })).body.error).toBe("not_your_permission");
    expect((await k.patch(`/people/${adminMe.personId}`, { phone: newPhone() })).body.error).toBe("not_your_permission");
    // Nor add a right to a role, not even their own.
    const own = await k.put(`/roles/${keeperRole.body.id}`, {
      nameGu: "x",
      nameEn: "x",
      permissions: ["people.manage", "users.manage", "roles.manage", "expenses.add", "slips.fill", "finance.manage"],
    });
    expect(own.body.error).toBe("not_your_permission");
    expect((await k.post("/roles", { nameGu: "પૈસા", nameEn: "Money", permissions: ["finance.view"] })).body.error).toBe("not_your_permission");
    // What they do hold, they may hand out.
    const volunteer = roles.find((r) => r.key === "volunteer")!;
    expect((await k.post(`/people/${target.id}/login`, { pin: STRONG, roleIds: [volunteer.id] })).status).toBe(201);
    await k.dispose();
  });

  test("someone who manages members but not logins cannot change a login's number or stop it", async () => {
    const manager = await apiAs("manager");
    const m = await member(admin, "લોગિનવાળા સભ્ય", { roleKeys: ["volunteer"] });
    expect((await manager.patch(`/people/${m.id}`, { phone: newPhone() })).body.error).toBe("login_needs_admin");
    expect((await manager.patch(`/people/${m.id}`, { isActive: false })).body.error).toBe("login_needs_admin");
    // Other details are fine.
    expect((await manager.patch(`/people/${m.id}`, { designation: "ગાયોની સેવા" })).status).toBe(200);
  });
});

test.describe("members, mandals, places, lists, roles", () => {
  test("member rules: number format and uniqueness, works-under circles, place", async () => {
    expect((await admin.post("/people", { name: "ખોટો નંબર", phone: "12345" })).body.error).toBe("invalid_phone");
    const phone = newPhone();
    const a = await member(admin, "અ સભ્ય", { phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` });
    expect((await admin.get(`/people/${a.id}`)).body.phone).toBe(phone);
    const dup = await admin.post("/people", { name: "બીજો", phone: `0${phone}` });
    expect(dup.status).toBe(409);
    expect(dup.body).toEqual({ error: "phone_taken", name: "અ સભ્ય" });

    const b = await member(admin, "બ સભ્ય", { extra: { reportsTo: a.id } });
    const c = await member(admin, "ક સભ્ય", { extra: { reportsTo: b.id } });
    // A under B under A, and the longer way round through C.
    expect((await admin.patch(`/people/${a.id}`, { reportsTo: b.id })).body.error).toBe("reports_loop");
    expect((await admin.patch(`/people/${a.id}`, { reportsTo: c.id })).body.error).toBe("reports_loop");
    expect((await admin.patch(`/people/${a.id}`, { reportsTo: a.id })).body.error).toBe("reports_loop");
    expect((await admin.patch(`/people/${a.id}`, { reportsTo: "nobody" })).status).toBe(400);
    expect((await admin.patch(`/people/${a.id}`, { placeId: "nowhere" })).status).toBe(400);
    expect((await admin.patch(`/people/${a.id}`, { honorific: "ben", designation: "સેવક" })).status).toBe(200);
    const after = (await admin.get(`/people/${a.id}`)).body;
    expect(after.honorific).toBe("ben");
    expect(after.reportsTo).toBeNull();
  });

  test("a hidden number stays hidden everywhere from those who may not see it", async () => {
    const hidden = await member(admin, "છુપો નંબર", { extra: { hidePhone: true } });
    const vol = await apiAs("volunteer");
    const fromList = (await vol.get("/people")).body.find((p: { id: string }) => p.id === hidden.id);
    expect(fromList).toMatchObject({ phone: null, phoneHidden: true });
    expect((await vol.get(`/people/${hidden.id}`)).body).toMatchObject({ phone: null, phoneHidden: true });
    expect(JSON.stringify((await vol.get("/people")).body)).not.toContain(hidden.phone);
    // Trustees may see hidden numbers.
    const trustee = await apiAs("trustee");
    expect((await trustee.get(`/people/${hidden.id}`)).body.phone).toBe(hidden.phone);
    // Someone who reads the history but may not see hidden numbers gets it masked there too.
    const reader = await admin.post("/roles", { nameGu: `ઇતિહાસ ${serial}`, nameEn: `History reader ${serial++}`, permissions: ["audit.view"] });
    const r = await member(admin, "ઇતિહાસ વાંચનાર", { roleKeys: [reader.body.id] });
    const rApi = await apiLogin(r.phone, STRONG);
    const log = await rApi.get(`/audit?entity=person&entityId=${hidden.id}`);
    expect(log.status).toBe(200);
    expect(log.body.length).toBeGreaterThan(0);
    expect(JSON.stringify(log.body)).not.toContain(hidden.phone);
    expect((await trustee.get(`/audit?entity=person&entityId=${hidden.id}`)).body[0].after.phone).toBe(hidden.phone);
    await rApi.dispose();
  });

  test("mandals: the lead is always a member, members are saved with the mandal", async () => {
    const lead = await member(admin, "મંડળ આગેવાન");
    const other = await member(admin, "મંડળ સભ્ય");
    const made = await admin.post("/teams", { nameGu: `ધૂન મંડળ ${serial}`, nameEn: `Dhun Mandal ${serial++}`, leadPersonId: lead.id, memberIds: [other.id] });
    expect(made.status).toBe(201);
    const team = () => admin.get("/teams").then((r) => r.body.find((t: { id: string }) => t.id === made.body.id));
    expect((await team()).memberIds.sort()).toEqual([lead.id, other.id].sort());
    expect((await admin.put(`/teams/${made.body.id}/members`, { personIds: [other.id] })).body.error).toBe("lead_must_be_member");
    expect((await admin.patch(`/teams/${made.body.id}`, { leadPersonId: "nobody" })).status).toBe(400);
    expect((await admin.post("/teams", { nameGu: "x", nameEn: "x", memberIds: ["nobody"] })).status).toBe(400);
    // A new lead joins the members; the old one stays unless taken out.
    const third = await member(admin, "નવા આગેવાન");
    expect((await admin.patch(`/teams/${made.body.id}`, { leadPersonId: third.id })).status).toBe(200);
    expect((await team()).memberIds).toContain(third.id);
    expect((await admin.patch(`/teams/${made.body.id}`, { memberIds: [third.id] })).status).toBe(200);
    expect((await team()).memberIds).toEqual([third.id]);
    expect((await admin.patch(`/teams/${made.body.id}`, { isActive: false })).status).toBe(200);
    expect((await team()).isActive).toBe(false);
  });

  test("places: a place with animals, or the last place, cannot be switched off", async () => {
    const made = await admin.post("/places", { nameGu: `નવું સ્થળ ${serial}`, nameEn: `New place ${serial++}` });
    expect(made.status).toBe(201);
    const lists = (await admin.get("/lists")).body as { id: string; list: string; key: string | null; isActive: boolean }[];
    const type = lists.find((i) => i.list === "cattle_type" && i.isActive)!;
    const reason = lists.find((i) => i.list === "cattle_in" && i.key === "opening")!;
    const entry = await admin.post("/cattle/entries", { date: today(), placeId: made.body.id, typeId: type.id, direction: "in", count: 3, reasonId: reason.id });
    expect(entry.status).toBe(201);
    const off = await admin.patch(`/places/${made.body.id}`, { isActive: false });
    expect(off.body).toEqual({ error: "place_has_cattle", count: 3 });
    // Once the animals are gone (the entry cancelled), it can be switched off.
    expect((await admin.post(`/cattle/entries/${entry.body.id}/cancel`, { reason: "પરીક્ષણ" })).status).toBe(200);
    expect((await admin.patch(`/places/${made.body.id}`, { isActive: false, nameEn: "Old place" })).status).toBe(200);
    const place = (await admin.get("/places")).body.find((p: { id: string }) => p.id === made.body.id);
    expect(place).toMatchObject({ isActive: false, nameEn: "Old place" });
  });

  test("lists: add, rename, no two alike, built-in items stay on, aid only for cattle types; settings", async () => {
    const name = `પરીક્ષણ ખર્ચ ${serial++}`;
    const made = await admin.post("/lists", { list: "expense_category", nameGu: name, nameEn: `Test cost ${serial}`, aid: true });
    expect(made.status).toBe(201);
    expect((await admin.post("/lists", { list: "expense_category", nameGu: name, nameEn: "Other" })).body.error).toBe("name_taken");
    expect((await admin.patch(`/lists/${made.body.id}`, { nameEn: `Renamed ${serial}`, isActive: false, aid: true })).status).toBe(200);
    const item = (await admin.get("/lists")).body.find((i: { id: string }) => i.id === made.body.id);
    expect(item).toMatchObject({ nameEn: `Renamed ${serial}`, isActive: false, aid: false });
    const builtIn = (await admin.get("/lists")).body.find((i: { key: string | null }) => i.key);
    expect((await admin.patch(`/lists/${builtIn.id}`, { isActive: false })).body.error).toBe("built_in_item");

    const before = (await admin.get("/settings")).body;
    expect((await admin.put("/settings", { aidRatePaise: -5 })).body.error).toBe("invalid_input");
    expect((await admin.put("/settings", { aidRatePaise: "abc" })).body.error).toBe("invalid_input");
    expect((await admin.put("/settings", { aidMaxAnimals: before.aidMaxAnimals + 1 })).status).toBe(200);
    expect((await admin.get("/settings")).body.aidMaxAnimals).toBe(before.aidMaxAnimals + 1);
    await admin.put("/settings", { aidMaxAnimals: before.aidMaxAnimals });
  });

  test("history: pages follow on without gaps, filters by kind, and every entry has words in both languages", async () => {
    const first = (await admin.get("/audit?limit=7")).body as { id: string; at: number }[];
    const last = first.at(-1)!;
    const second = (await admin.get(`/audit?limit=7&before=${last.at}&beforeId=${last.id}`)).body as { id: string; at: number }[];
    const both = (await admin.get("/audit?limit=14")).body as { id: string }[];
    expect([...first, ...second].map((e) => e.id)).toEqual(both.map((e) => e.id));
    const people = (await admin.get("/audit?entity=person,team&limit=50")).body as { entity: string }[];
    expect(people.length).toBeGreaterThan(0);
    expect(people.every((e) => e.entity === "person" || e.entity === "team")).toBe(true);
    // Bank and salary history stays with those who may see them.
    const reader = await apiAs("manager");
    expect((await reader.get("/audit")).status).toBe(403);

    // Every action, kind and changed field ever written has a name on screen, in Gujarati and English.
    const missing = new Set<string>();
    let cursor = "";
    for (let page = 0; page < 40; page++) {
      const rows = (await admin.get(`/audit?limit=200${cursor}`)).body as {
        id: string; at: number; action: string; entity: string; before: object | null; after: object | null;
      }[];
      for (const e of rows) {
        const keys = [`history.actions.${e.action}`, `history.entities.${e.entity}`];
        for (const field of Object.keys({ ...e.before, ...e.after })) {
          if (!["transferId", "inId", "attachmentIds", "payPhotoIds", "key", "id"].includes(field)) keys.push(`history.fields.${field}`);
        }
        for (const k of keys) if (!has(gu, k) || !has(en, k)) missing.add(k);
      }
      if (rows.length < 200) break;
      cursor = `&before=${rows.at(-1)!.at}&beforeId=${rows.at(-1)!.id}`;
    }
    expect([...missing]).toEqual([]);
  });
});

// ---- On the screen

async function typePin(page: Page, pin: string) {
  await page.keyboard.type(pin);
}

async function noSideways(page: Page, where: string) {
  const over = Number(await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"));
  expect(over, `${where} is wider than the screen`).toBeLessThanOrEqual(0);
}

test.describe("screens", () => {
  test("login: a wrong PIN says how many tries are left, then the lock; the setup screen is closed", async ({ page }) => {
    const errors = watchErrors(page);
    const m = await member(admin, "સ્ક્રીન તાળું", { roleKeys: ["volunteer"] });
    await page.goto("/login");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/login");
    await page.locator("input").fill(m.phone);
    await page.keyboard.press("Enter");
    await typePin(page, "135790");
    await expect(page.getByRole("alert")).toContainText("હજી 4 વાર");
    for (let i = 0; i < 3; i++) {
      await typePin(page, "135790");
      await expect(page.getByRole("alert")).toContainText(`${3 - i}`);
    }
    await typePin(page, "135790");
    await expect(page.getByRole("alert")).toContainText("15 મિનિટ");

    await page.goto("/setup");
    await expect(page.locator("main")).toContainText("એપની ગોઠવણી થઈ ગઈ છે");
    await page.getByRole("link", { name: "લોગિન કરવા જાઓ" }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(errors).toEqual([]);
  });

  test("first login asks for a new PIN, then home; log out; a session ended elsewhere goes back to login", async ({ page }) => {
    const errors = watchErrors(page);
    const m = await member(admin, "નવા સ્વયંસેવક", { roleKeys: ["volunteer"] });
    await page.goto("/login");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/login");
    await page.locator("input").fill(m.phone);
    await page.keyboard.press("Enter");
    await typePin(page, STRONG);
    await expect(page.getByText("પહેલા તમારો પોતાનો પિન બનાવો")).toBeVisible();
    // The person can leave without making a PIN (someone else's phone, say).
    await expect(page.getByRole("button", { name: "બહાર નીકળો" })).toBeVisible();
    await typePin(page, STRONG);
    await expect(page.getByRole("heading", { name: "નવો પિન બનાવો" })).toBeVisible();
    await typePin(page, "123456");
    await expect(page.getByRole("alert")).toContainText("સહેલો");
    await typePin(page, STRONG2);
    await expect(page.getByRole("heading", { name: "નવો પિન ફરીથી નાખો" })).toBeVisible();
    await typePin(page, STRONG2);
    await expect(page.locator("main")).toContainText("નવા સ્વયંસેવક");
    // A volunteer sees no settings tile.
    await expect(page.getByRole("link", { name: "સેટિંગ" })).toHaveCount(0);

    await page.goto("/me");
    await page.getByRole("button", { name: "બહાર નીકળો" }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Log in again (the number is remembered), then the admin switches the login off.
    await expect(page.getByRole("heading", { name: "તમારો 6 આંકડાનો પિન નાખો" })).toBeVisible();
    await typePin(page, STRONG2);
    await page.waitForURL(`${BASE}/`);
    await admin.patch(`/users/${m.userId}`, { isActive: false });
    // The next thing the app asks the server for brings the login screen (the home screen may already have asked).
    await page.getByRole("link", { name: "સભ્યો" }).first().click({ timeout: 3000 }).catch(() => undefined);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator("main")).toContainText("લોગિન પૂરું થયું");
    expect(errors).toEqual([]);
  });

  test("admin adds a member, gives a login, and sees what cannot be done to their own login", async ({ page }) => {
    const errors = watchErrors(page);
    await login(page, "admin");
    await page.goto("/people");
    await page.getByRole("link", { name: "નવો સભ્ય ઉમેરો" }).click();
    const phone = newPhone();
    const name = `કિરણ ${serial++}`;
    await page.getByLabel("નામ", { exact: true }).fill(name);
    await page.getByRole("radio", { name: "બેન" }).click();
    await page.getByLabel("મોબાઈલ નંબર").fill(phone);
    await page.getByRole("button", { name: "સાચવો" }).click();
    await expect(page.locator("main")).toContainText(`${name}બેન`);
    await expect(page.locator("main")).toContainText(`${phone.slice(0, 5)} ${phone.slice(5)}`);
    // The same number again is refused, with the name of who has it.
    await page.goto("/people/new");
    await page.getByLabel("નામ", { exact: true }).fill("બીજું નામ");
    await page.getByLabel("મોબાઈલ નંબર").fill(phone);
    await page.getByRole("button", { name: "સાચવો" }).click();
    await expect(page.getByRole("alert")).toContainText(name);

    // Give the new member a login.
    const person = ((await admin.get("/people")).body as { id: string; phone: string }[]).find((p) => p.phone === phone)!;
    await page.goto(`/people/${person.id}`);
    await page.getByLabel("પહેલો પિન (6 આંકડા)").fill(STRONG);
    await page.getByRole("button", { name: "લોગિન આપો" }).click();
    await expect(page.getByText("હજી સુધી નહીં")).toBeVisible();
    // An admin holds every right, so every role is offered.
    await expect(page.getByRole("checkbox", { name: "એડમિન" })).toBeEnabled();

    // On their own page, the admin is told to use "My details", and no buttons that the server would refuse.
    const me = (await admin.get("/auth/me")).body;
    await page.goto(`/people/${me.personId}`);
    await expect(page.locator("main")).toContainText("આ તમારું પોતાનું લોગિન છે");
    await expect(page.getByRole("button", { name: "લોગિન બંધ કરો" })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("works-under list leaves out anyone already under the member; mandal form saves lead and members", async ({ page }) => {
    const errors = watchErrors(page);
    const top = await member(admin, `ઉપરી ${serial++}`);
    const under = await member(admin, `નીચેના ${serial++}`, { extra: { reportsTo: top.id } });
    await login(page, "manager");
    await page.goto(`/people/${top.id}/edit`);
    await expect(page.getByLabel("કોના હાથ નીચે")).toBeVisible();
    const options = await page.getByLabel("કોના હાથ નીચે").locator("option").allTextContents();
    expect(options.some((o) => o.includes("નીચેના"))).toBe(false);
    expect(options.length).toBeGreaterThan(5);

    await page.goto("/teams/new");
    await page.getByLabel("ગુજરાતી નામ").fill(`પરીક્ષણ મંડળ ${serial}`);
    await page.getByLabel("અંગ્રેજી નામ").fill(`Test mandal ${serial}`);
    await page.getByLabel("આગેવાન પસંદ કરો").selectOption(top.id);
    await page.getByPlaceholder("નામ શોધો").fill("નીચેના");
    await page.getByRole("checkbox", { name: /નીચેના/ }).check();
    await page.getByRole("button", { name: "સાચવો" }).click();
    await expect(page.locator("main")).toContainText("સભ્યો (2)");
    await expect(page.locator("main")).toContainText("આગેવાન");
    void under;
    expect(errors).toEqual([]);
  });

  test("history shows plain words in both languages, with filters and paging", async ({ page }) => {
    const errors = watchErrors(page);
    await login(page, "admin");
    // Opened straight from a link, "back" goes home instead of leaving the app.
    await page.goto("/history");
    await expect(page.locator("main li").first()).toBeVisible();
    const raw = /\b(undefined|null|NaN|\[object Object\]|[a-z]+_[a-z_]+|[a-z]+(Id|Paise|On)\b)/;
    for (const lang of ["gu", "en"] as const) {
      await page.evaluate((l) => localStorage.setItem("gs_lang", l), lang);
      await page.reload();
      await expect(page.locator("main li").first()).toBeVisible();
      const more = page.getByRole("button", { name: lang === "gu" ? "વધુ જૂના બતાવો" : "Show older" });
      if (await more.isVisible()) {
        const before = await page.locator("main li").count();
        await more.click();
        await expect.poll(() => page.locator("main li").count()).toBeGreaterThan(before);
      }
      const text = await page.locator("main").innerText();
      expect(text.match(raw)?.[0] ?? null).toBeNull();
      await page.getByRole("radio", { name: lang === "gu" ? "સભ્યો" : "Members" }).click();
      await expect(page).toHaveURL(/entity=person/);
      const filtered = await page.locator("main").innerText();
      expect(filtered.match(raw)?.[0] ?? null).toBeNull();
    }
    await page.evaluate(() => localStorage.setItem("gs_lang", "gu"));
    await page.goto("/history");
    await page.getByRole("button", { name: "પાછા" }).first().click();
    await expect(page).toHaveURL(`${BASE}/`);
    expect(errors).toEqual([]);
  });

  test("nothing is wider than a 360 px phone or a 1366 px computer, in Gujarati and English", async ({ page }) => {
    const errors = watchErrors(page);
    await login(page, "admin");
    const me = (await admin.get("/auth/me")).body;
    const team = (await admin.get("/teams")).body[0];
    const phoneScreens = ["/", "/me", "/people", `/people/${me.personId}`, `/people/${me.personId}/edit`, "/teams", `/teams/${team.id}/edit`, "/settings", "/settings/roles", "/settings/lists", "/history", "/change-pin"];
    const computerScreens = ["/", "/people", `/people/${me.personId}`, "/teams", "/settings/roles", "/history"];
    for (const [width, height, screens] of [[360, 740, phoneScreens], [1366, 768, computerScreens]] as const) {
      await page.setViewportSize({ width, height });
      for (const lang of ["gu", "en"]) {
        await page.evaluate((l) => localStorage.setItem("gs_lang", l), lang);
        for (const path of screens) {
          await page.goto(path);
          // Wait for the screen's own content, not just the frame.
          await expect(page.locator("main").getByText(/^(લાવી રહ્યા છીએ|Loading)…$/)).toHaveCount(0);
          await expect(page.locator("main > *").first()).toBeVisible();
          await noSideways(page, `${path} at ${width}px in ${lang}`);
        }
      }
    }
    // The left menu on a computer lists only what this person may open.
    await page.evaluate(() => localStorage.setItem("gs_lang", "gu"));
    await login(page, "doctor");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");
    const menu = page.getByRole("navigation");
    await expect(menu.getByRole("link", { name: "સેટિંગ" })).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "સભ્યો" })).toBeVisible();
    // Keyboard focus is visible.
    await page.keyboard.press("Tab");
    const outline = await page.evaluate("getComputedStyle(document.activeElement).outlineStyle");
    expect(outline).not.toBe("none");
    expect(errors).toEqual([]);
  });
});
