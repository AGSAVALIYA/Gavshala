import { expect, test } from "@playwright/test";
import { apiAs, login, watchErrors } from "./helpers";

// Settings → Lists: a short menu of lists, one page per list with search, paging and the switched-off ones folded away.

test("lists: a menu of lists, each on its own page, with search, show-more and switched-off items folded away", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  const tag = Date.now().toString(36);
  // Enough kinds of equipment to need a second page.
  const made: string[] = [];
  for (let i = 1; i <= 32; i++) {
    const r = await admin.post("/lists", { list: "asset_kind", nameGu: `ઈ2ઈ સાધન ${tag} ${i}`, nameEn: `E2E kind ${tag} ${i}` });
    expect(r.status).toBe(201);
    made.push(r.body.id);
  }

  // Other tests add to these lists too, so the numbers come from the API.
  const all = (await admin.get("/lists")).body as { list: string; isActive: boolean }[];
  const inUse = (list: string) => all.filter((i) => i.list === list && i.isActive).length;
  const costKinds = inUse("expense_category");
  const thingKinds = inUse("asset_kind");
  expect(thingKinds).toBeGreaterThan(30);

  await login(page, "admin");
  await page.goto("/settings/lists");
  const main = page.locator("main");
  for (const name of ["પશુના પ્રકાર", "પશુ આવવાના કારણ", "પશુ જવાના કારણ", "ખર્ચના પ્રકાર", "દાન શેના માટે", "સાધનના પ્રકાર", "જમીનના ઉપયોગ"]) {
    await expect(main.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  }
  // The menu shows no items itself: nothing from inside the lists.
  await expect(main.getByText("લાઈટ બિલ", { exact: true })).toHaveCount(0);

  // One list on its own page; a search narrows it, and finds nothing for nonsense.
  await main.getByRole("link", { name: /ખર્ચના પ્રકાર/ }).click();
  await expect(page).toHaveURL(/\/settings\/lists\/expense_category$/);
  const rows = main.locator("ul").first().locator("> li");
  await expect(rows).toHaveCount(costKinds);
  const search = page.getByRole("searchbox", { name: "આ યાદીમાં શોધો" });
  await search.fill("લાઈટ");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("લાઈટ બિલ");
  await search.fill("zzqq");
  await expect(main.getByText("આ શોધ સાથે કંઈ મળ્યું નહીં", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "શોધ ખાલી કરો" }).click();
  await expect(rows).toHaveCount(costKinds);

  // Adding from the list's page comes back to it, with the new one in it.
  await page.getByRole("link", { name: "નવું ઉમેરો" }).click();
  await expect(page).toHaveURL(/\/settings\/lists\/expense_category\/new$/);
  await page.getByLabel("ગુજરાતી નામ").fill(`ઘાસની ગાંસડી ${tag}`);
  await page.getByLabel("અંગ્રેજી નામ").fill(`Hay bales ${tag}`);
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page).toHaveURL(/\/settings\/lists\/expense_category$/);
  await expect(rows).toHaveCount(costKinds + 1);

  // Switched off, it leaves the list and waits in the folded "switched off" part.
  await main.getByRole("link", { name: new RegExp(`ઘાસની ગાંસડી ${tag}`) }).click();
  await page.getByLabel("ચાલુ").uncheck();
  await page.getByRole("button", { name: "સાચવો" }).click();
  await expect(page).toHaveURL(/\/settings\/lists\/expense_category$/);
  const folded = main.locator("details");
  await expect(folded).toContainText("બંધ કરેલાં");
  await expect(folded.getByRole("link", { name: new RegExp(`ઘાસની ગાંસડી ${tag}`) })).toBeHidden();
  await folded.locator("summary").click();
  await expect(folded.getByRole("link", { name: new RegExp(`ઘાસની ગાંસડી ${tag}`) })).toBeVisible();

  // A long list shows 30 at a time.
  await page.goto("/settings/lists/asset_kind");
  await expect(rows).toHaveCount(30);
  await page.getByRole("button", { name: /વધુ બતાવો/ }).click();
  await expect(rows).toHaveCount(Math.min(thingKinds, 60));

  // Addresses from before still work.
  await page.goto("/settings/lists/new?list=land_use");
  await expect(page).toHaveURL(/\/settings\/lists\/land_use\/new$/);
  await page.goto(`/settings/lists/${encodeURIComponent("cattle_type:cow")}`);
  await expect(page).toHaveURL(/\/settings\/lists\/cattle_type\/cattle_type%3Acow$/);
  await expect(page.getByLabel("ગુજરાતી નામ")).toHaveValue("ગાય");

  for (const id of made) await admin.patch(`/lists/${encodeURIComponent(id)}`, { isActive: false });
  await admin.dispose();
  expect(errors).toEqual([]);
});
