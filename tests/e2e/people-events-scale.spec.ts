import { expect, test } from "@playwright/test";
import { type Api, apiAs, daysAgo, login, watchErrors } from "./helpers";

// Long lists stay easy on a phone: members, a mandal's member picker, who looks after what, equipment,
// a role's rights, and programs (paged by the server). Every test makes its own rows, named with RUN,
// and looks for them by that name, so what other tests left in the shared database does not matter.

const RUN = String(Math.floor(Math.random() * 90000) + 10000);
const SHOW_MORE = /^વધુ બતાવો/;

async function placeId(api: Api, nameEn: string) {
  return ((await api.get("/places")).body as { id: string; nameEn: string }[]).find((p) => p.nameEn === nameEn)!.id;
}

async function newPerson(api: Api, name: string, extra: Record<string, unknown> = {}) {
  const res = await api.post("/people", { name, kind: "volunteer", ...extra });
  expect(res.status, name).toBe(201);
  return res.body.id as string;
}

test("members: the search narrows the list, a place filter, and 'show more' brings the rest", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  const nandi = await placeId(admin, "Nandishala");
  const tag = `યાદી${RUN}`;
  for (let i = 1; i <= 32; i++) await newPerson(admin, `${tag} સભ્ય ${i}`, i <= 2 ? { placeId: nandi } : {});

  await login(page, "admin");
  await page.goto("/people");
  const rows = page.locator("main li");
  await expect(rows.first()).toBeVisible();
  // The whole list shows a page at a time.
  await expect(rows).toHaveCount(30);
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(tag);
  await expect(page.getByText("{{count}} સભ્યો".replace("{{count}}", "32"))).toBeVisible();
  await expect(rows).toHaveCount(30);
  await page.getByRole("button", { name: SHOW_MORE }).click();
  await expect(rows).toHaveCount(32);
  await expect(page.getByRole("button", { name: SHOW_MORE })).toHaveCount(0);
  // Only those at Nandishala.
  await page.getByRole("radio", { name: "નંદીશાળા" }).click();
  await expect(rows).toHaveCount(2);
  // Words in any order, and a search that finds nobody says so.
  await page.getByRole("radio", { name: "બધા" }).click();
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(`31 ${tag}`);
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(`${tag} કોઈ નહીં`);
  await expect(page.getByText("આ નામ કે નંબરનો કોઈ સભ્ય મળ્યો નથી.")).toBeVisible();
  await page.getByRole("button", { name: "શોધ ખાલી કરો" }).click();
  await expect(rows).toHaveCount(30);
  expect(errors).toEqual([]);
});

test("mandal form: chosen members first, a search finds the others, and the choice is saved", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  const tag = `મંડળી${RUN}`;
  const lead = await newPerson(admin, `${tag} આગેવાન`);
  const member = await newPerson(admin, `${tag} જૂના`);
  const extra = await newPerson(admin, `${tag} નવા`);
  const made = await admin.post("/teams", { nameGu: `${tag} મંડળ`, nameEn: `Mandal ${RUN}`, leadPersonId: lead, memberIds: [lead, member] });
  expect(made.status).toBe(201);

  await login(page, "admin");
  await page.goto(`/teams/${made.body.id}/edit`);
  // Ticks of the picker, in order on the screen (the "active" tick at the end is not part of it).
  const ticks = page.locator("label:has(input[type=checkbox])").filter({ hasNotText: "ચાલુ" });
  await expect(ticks.first()).toBeVisible();
  const states = await ticks.locator("input").evaluateAll((list) => list.map((i) => (i as unknown as { checked: boolean }).checked));
  expect(states.slice(0, 2)).toEqual([true, true]);
  expect(states.indexOf(true, 2)).toBe(-1);
  await expect(page.getByRole("checkbox", { name: `${tag} જૂના` })).toBeChecked();

  await page.getByPlaceholder("નામ શોધો").fill(`${tag} નવા`);
  await expect(ticks).toHaveCount(1);
  await page.getByRole("checkbox", { name: new RegExp(`${tag} નવા`) }).check();
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page.locator("main")).toContainText(`${"સભ્યો"} (3)`);
  const team = ((await admin.get("/teams")).body as { id: string; memberIds: string[] }[]).find((x) => x.id === made.body.id)!;
  expect(team.memberIds.sort()).toEqual([lead, member, extra].sort());
  expect(errors).toEqual([]);
});

test("who looks after what: a fold per place says what is missing, and a search finds work by a person's name", async ({ page }) => {
  const errors = watchErrors(page);
  const [admin, manager] = await Promise.all([apiAs("admin"), apiAs("manager")]);
  const nandi = await placeId(admin, "Nandishala");
  const keeper = await newPerson(admin, `ગોપાલ${RUN}`, { placeId: nandi });
  expect((await manager.post("/duties", { name: `ગમાણ ${RUN}`, placeId: nandi, mainPersonId: keeper })).status).toBe(201);
  expect((await manager.post("/duties", { name: `કૂવો ${RUN}`, placeId: nandi })).status).toBe(201);

  await login(page, "admin");
  await page.goto("/duties");
  const nandiFold = page.locator("details", { has: page.locator("summary", { hasText: "નંદીશાળા" }) });
  // The admin works at Virdi: Nandishala starts folded, saying how many and that some need someone.
  await expect(nandiFold.locator("summary")).toContainText(/કામ કોઈને સોંપવા/);
  await expect(page.getByText(`ગમાણ ${RUN}`)).toBeHidden();
  await nandiFold.locator("summary").click();
  await expect(page.getByText(`ગમાણ ${RUN}`)).toBeVisible();
  await nandiFold.locator("summary").click();

  // A person's name finds their work, and only that.
  await page.getByRole("searchbox", { name: "કામ અથવા નામ શોધો" }).fill(`ગોપાલ${RUN}`);
  await expect(page.getByText(`ગમાણ ${RUN}`)).toBeVisible();
  await expect(page.getByText(`કૂવો ${RUN}`)).toHaveCount(0);
  await expect(page.getByText("ચારો અને ખાણ")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "કામ અથવા નામ શોધો" }).fill(`કૂવો ${RUN}`);
  await expect(page.locator("main li", { hasText: `કૂવો ${RUN}` }).getByText("હજી કોઈને સોંપ્યું નથી")).toBeVisible();
  await page.getByRole("searchbox", { name: "કામ અથવા નામ શોધો" }).fill(`કોઈ નહીં ${RUN}`);
  await expect(page.getByText("આ શોધ સાથે કંઈ મળ્યું નહીં. બીજો શબ્દ લખી જુઓ.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("equipment: a fold per owner with what needs repair, a search, the repair filter, and 'show more'", async ({ page }) => {
  const errors = watchErrors(page);
  const [admin, manager] = await Promise.all([apiAs("admin"), apiAs("manager")]);
  const tag = `સાધન${RUN}`;
  const team = await admin.post("/teams", { nameGu: `${tag} મંડળ`, nameEn: `Things ${RUN}`, memberIds: [] });
  expect(team.status).toBe(201);
  for (let i = 1; i <= 31; i++) {
    expect((await manager.post("/assets", { name: `${tag} થાળી ${i}`, teamId: team.body.id })).status).toBe(201);
  }
  expect((await manager.post("/assets", { name: `${tag} ઢોલ`, teamId: team.body.id, condition: "repair" })).status).toBe(201);

  await login(page, "manager");
  await page.goto("/things");
  const fold = page.locator("details", { has: page.locator("summary", { hasText: `${tag} મંડળ` }) });
  await expect(fold.locator("summary")).toContainText("32");
  await expect(fold.locator("summary")).toContainText("{{count}} રિપેર માગે છે".replace("{{count}}", "1"));
  // Folded: the manager does not lead this mandal.
  await expect(page.getByText(`${tag} ઢોલ`)).toBeHidden();

  await page.getByRole("searchbox", { name: "સાધન અથવા કોની પાસે છે તે શોધો" }).fill(`${tag} થાળી`);
  await expect(fold.locator("li")).toHaveCount(30);
  await fold.getByRole("button", { name: SHOW_MORE }).click();
  await expect(fold.locator("li")).toHaveCount(31);
  await expect(page.getByText(`${tag} ઢોલ`)).toHaveCount(0);

  await page.getByRole("button", { name: "શોધ ખાલી કરો" }).click();
  await page.getByRole("radio", { name: "રિપેર માગે છે" }).click();
  await expect(page.getByText(`${tag} ઢોલ`)).toBeVisible();
  await expect(page.getByText(`${tag} થાળી 1`, { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a role's rights come in folding groups that say how many are on", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  await login(page, "admin");
  await page.goto("/settings/roles/new");
  await page.getByLabel("ગુજરાતી નામ").fill(`ભૂમિકા ${RUN}`);
  await page.getByLabel("અંગ્રેજી નામ").fill(`Role ${RUN}`);
  const expenses = page.locator("summary", { hasText: "ખર્ચ" });
  const onOf = (count: number) => "{{total}} માંથી {{count}} ચાલુ".replace("{{total}}", "5").replace("{{count}}", String(count));
  await expect(expenses).toContainText(onOf(0));
  await expect(page.getByRole("checkbox", { name: "પોતાનો ખર્ચ નોંધવો" })).toBeHidden();
  await expenses.click();
  await page.getByRole("checkbox", { name: "પોતાનો ખર્ચ નોંધવો" }).check();
  await expect(expenses).toContainText(onOf(1));
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page).toHaveURL(/\/settings\/roles$/);
  const role = ((await admin.get("/roles")).body as { nameEn: string; permissions: string[] }[]).find((r) => r.nameEn === `Role ${RUN}`);
  expect(role?.permissions).toEqual(["expenses.add"]);
  expect(errors).toEqual([]);
});

test("events list: pages from the server, a search there, and years of programs grouped by year", async ({ page }) => {
  const errors = watchErrors(page);
  const [manager, volunteer] = await Promise.all([apiAs("manager"), apiAs("volunteer")]);
  const tag = `વર્ષો${RUN}`;
  const ids: string[] = [];
  for (let i = 0; i < 55; i++) {
    // About one a month going back more than four years.
    const day = daysAgo(400 + i * 30);
    const made = await manager.post("/events", { name: `${tag} ધૂન ${i}`, teamId: null, fromDate: day, toDate: day, venue: "ઢસા" });
    expect(made.status).toBe(201);
    ids.push(made.body.id);
  }

  // The API: without paging words, the old full list; with them, a page and where the next starts.
  expect(Array.isArray((await volunteer.get("/events")).body)).toBe(true);
  const q = encodeURIComponent(tag);
  const first = await volunteer.get(`/events?q=${q}&limit=20`);
  expect(first.status).toBe(200);
  expect(first.body.items).toHaveLength(20);
  expect(first.body.next).toBe(20);
  // Newest first.
  expect(first.body.items[0].id).toBe(ids[0]);
  const last = await volunteer.get(`/events?q=${q}&limit=20&offset=40`);
  expect(last.body.items).toHaveLength(15);
  expect(last.body.next).toBeNull();
  const seen = new Set([...first.body.items, ...(await volunteer.get(`/events?q=${q}&limit=20&offset=20`)).body.items, ...last.body.items].map((e: { id: string }) => e.id));
  expect(seen.size).toBe(55);
  // Every word must match; % is a plain letter, not "anything".
  expect((await volunteer.get(`/events?q=${encodeURIComponent(`${tag} ધૂન 54`)}`)).body.items.map((e: { id: string }) => e.id)).toEqual([ids[54]]);
  expect((await volunteer.get(`/events?q=${encodeURIComponent("%")}`)).body.items).toEqual([]);
  // One event alone, and a missing one.
  expect((await volunteer.get(`/events/${ids[3]}`)).body).toMatchObject({ id: ids[3], name: `${tag} ધૂન 3`, inPaise: 0, canManage: false });
  expect((await volunteer.get("/events/no-such-event")).status).toBe(404);

  await login(page, "volunteer");
  await page.goto("/events");
  await page.getByRole("searchbox", { name: "કાર્યક્રમ, ગામ કે યજમાન શોધો" }).fill(tag);
  const rows = page.locator("main li");
  // The search goes to the server a moment after typing stops; the newest programs are not these.
  await expect(rows.first()).toContainText(tag);
  await expect(rows).toHaveCount(50);
  const year = daysAgo(400 + 54 * 30).slice(0, 4);
  await page.getByRole("button", { name: "વધુ બતાવો" }).click();
  await expect(rows).toHaveCount(55);
  await expect(page.getByRole("heading", { name: "પૂરા થયેલા, {{year}}".replace("{{year}}", year) })).toBeVisible();
  await expect(page.getByRole("button", { name: SHOW_MORE })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "કાર્યક્રમ, ગામ કે યજમાન શોધો" }).fill(`${tag} ધૂન 54`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`${tag} ધૂન 54`);
  await rows.first().click();
  await expect(page.getByText(`${tag} ધૂન 54`)).toBeVisible();
  expect(errors).toEqual([]);
});

test("event page: duties fold under one line unless the viewer has one; the helper picker has a search", async ({ page }) => {
  const errors = watchErrors(page);
  const [admin, manager, volunteer] = await Promise.all([apiAs("admin"), apiAs("manager"), apiAs("volunteer")]);
  const sanjay = (await volunteer.get("/auth/me")).body.personId as string;
  const name = `કામ વહેંચણી ${RUN}`;
  const event = await manager.post("/events", { name, teamId: null, fromDate: daysAgo(0), toDate: daysAgo(0) });
  expect(event.status).toBe(201);
  const id = event.body.id as string;
  for (const work of ["રસોડું", "મંડપ", "પાર્કિંગ", "પાણી"]) {
    expect((await manager.post("/duties", { eventId: id, name: `${work} ${RUN}`, mainPersonId: work === "પાણી" ? null : sanjay })).status).toBe(201);
  }
  expect((await manager.post("/duties", { eventId: id, name: `લાઈટ ${RUN}`, helperIds: [] })).status).toBe(201);
  const helper = await newPerson(admin, `મદદગાર${RUN}`);

  // Someone with no work there: the five duties stay folded, and the line says two are not given to anyone.
  await login(page, "rekha");
  await page.goto(`/events/${id}`);
  const duties = page.locator("summary", { hasText: "કામની વહેંચણી" });
  await expect(duties).toContainText("5");
  await expect(duties).toContainText("{{count}} કોઈને સોંપ્યા નથી".replace("{{count}}", "2"));
  await expect(page.getByText(`મંડપ ${RUN}`)).toBeHidden();
  await duties.click();
  await expect(page.getByText(`મંડપ ${RUN}`)).toBeVisible();

  // The volunteer has work there: open, and the line names it.
  await login(page, "volunteer");
  await page.goto(`/events/${id}`);
  await expect(page.locator("summary", { hasText: "કામની વહેંચણી" })).toContainText(`રસોડું ${RUN}`);
  await expect(page.getByText(`મંડપ ${RUN}`, { exact: true })).toBeVisible();

  // Adding a duty: the helpers list is searched by name.
  await login(page, "manager");
  await page.goto(`/duties/new?event=${id}`);
  await page.getByLabel("કયું કામ").fill(`સ્વાગત ${RUN}`);
  await page.getByRole("searchbox", { name: "નામ અથવા નંબર શોધો" }).fill(`મદદગાર${RUN}`);
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await page.getByRole("checkbox", { name: `મદદગાર${RUN}` }).check();
  await page.getByRole("button", { name: "સાચવો" }).click();
  await page.waitForURL(new RegExp(`/events/${id}$`));
  const made = ((await manager.get("/duties")).body as { name: string; helperIds: string[] }[]).find((d) => d.name === `સ્વાગત ${RUN}`);
  expect(made?.helperIds).toEqual([helper]);
  expect(errors).toEqual([]);
});
