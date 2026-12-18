import { type Page, expect, test } from "@playwright/test";
import { type Api, apiAs, login, watchErrors } from "./helpers";

// Finding your way around: the phone menu (☰ in the header) and the organisation chart that unfolds
// branch by branch. The chart tests make their own people, named with RUN, so other tests' people do not matter.

const RUN = String(Math.floor(Math.random() * 90000) + 10000);

const menuButton = (page: Page) => page.getByRole("button", { name: "મેનુ ખોલો" });
const menu = (page: Page) => page.getByRole("dialog", { name: "મેનુ" });

/** True when the keyboard is inside the menu, or nowhere on the page (never on the page behind it). */
const focusInMenu = async (page: Page) =>
  (await page.evaluate(`(() => {
    const at = document.activeElement;
    const dialog = document.querySelector("dialog[open]");
    return !at || at === document.body || !!(dialog && dialog.contains(at));
  })()`)) as boolean;

test("phone menu: opens from the header, lists the parts this person may use, and goes there", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "volunteer");
  await page.goto("/cattle");
  await expect(page.getByTestId("cattle-total")).toBeVisible();
  await expect(menu(page)).toBeHidden();
  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  // The keyboard starts on "close", and Tab (or Shift+Tab) never reaches the page behind.
  await expect(menu(page).getByRole("button", { name: "મેનુ બંધ કરો" })).toBeFocused();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press(i < 20 ? "Tab" : "Shift+Tab");
    expect(await focusInMenu(page)).toBe(true);
  }

  // A volunteer's parts, with the open one marked; nothing for money or settings.
  for (const name of ["મુખ્ય પાનું", "સભ્યો", "ધૂન મંડળ", "પશુ ગણતરી", "કાર્યક્રમ", "જમીન અને નકશો"]) {
    await expect(menu(page).getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(menu(page).getByRole("link", { name: "પશુ ગણતરી", exact: true })).toHaveAttribute("aria-current", "page");
  for (const name of ["સેટિંગ", "બેંક અને FD", "પગાર"]) {
    await expect(menu(page).getByRole("link", { name, exact: true })).toHaveCount(0);
  }
  // Their own name, opening "my details", and the way out.
  await expect(menu(page).getByRole("link", { name: /સંજય પરમારભાઈ/ })).toHaveAttribute("href", "/me");
  await expect(menu(page).getByRole("button", { name: "બહાર નીકળો" })).toBeVisible();

  // Going somewhere puts the menu away.
  await menu(page).getByRole("link", { name: "કાર્યક્રમ", exact: true }).click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(menu(page)).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Inner screens keep their back arrow beside the menu.
  await page.goto("/cattle/report");
  await expect(page.getByRole("button", { name: "પાછા" })).toBeVisible();
  await expect(menuButton(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("phone menu: Escape and a tap on the page beside it close it", async ({ page }) => {
  await login(page, "admin");
  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  // An admin sees settings and the bank too.
  await expect(menu(page).getByRole("link", { name: "સેટિંગ", exact: true })).toBeVisible();
  await expect(menu(page).getByRole("link", { name: "બેંક અને FD", exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  // The keyboard goes back to the ☰ button.
  await expect(menuButton(page)).toBeFocused();
  await expect(menuButton(page)).toHaveAttribute("aria-expanded", "false");

  await menuButton(page).click();
  await expect(menu(page)).toBeVisible();
  // The menu slides in from the right; the dimmed strip on the left closes it.
  const box = (await menu(page).boundingBox())!;
  expect(box.x).toBeGreaterThan(20);
  await page.mouse.click(10, 400);
  await expect(menu(page)).toBeHidden();
  // The close button works too.
  await menuButton(page).click();
  await menu(page).getByRole("button", { name: "મેનુ બંધ કરો" }).click();
  await expect(menu(page)).toBeHidden();
});

test("phone menu: the language can be switched from it", async ({ page }) => {
  await login(page, "manager");
  await menuButton(page).click();
  await menu(page).getByRole("radio", { name: "English" }).click();
  const english = page.getByRole("dialog", { name: "Menu" });
  await expect(english.getByRole("link", { name: "Members", exact: true })).toBeVisible();
  // Back to Gujarati, which the other tests expect for this person.
  await english.getByRole("radio", { name: "ગુજરાતી" }).click();
  await expect(menu(page).getByRole("link", { name: "સભ્યો", exact: true })).toBeVisible();
  await expect.poll(async () => (await (await apiAs("manager")).get("/auth/me")).body.lang).toBe("gu");
});

test.describe("on a computer screen", () => {
  test.use({ viewport: { width: 1366, height: 800 }, isMobile: false, hasTouch: false });

  test("the left menu stays and there is no ☰ button", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/cattle");
    await expect(menuButton(page)).toBeHidden();
    await expect(page.getByRole("navigation", { name: "મેનુ" }).getByRole("link", { name: "પશુ ગણતરી", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("the chart is drawn top-down when it fits", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/people/chart");
    await page.getByRole("button", { name: "બધું બંધ કરો" }).click();
    await expect(page.locator("[data-layout]")).toHaveAttribute("data-layout", "tree");
  });
});

// ---- The organisation chart

async function newPerson(api: Api, name: string, reportsTo: string | null = null) {
  const res = await api.post("/people", { name, kind: "volunteer", designation: `હોદ્દો ${RUN}`, reportsTo });
  expect(res.status, name).toBe(201);
  return res.body.id as string;
}

test("chart: starts folded, + shows the people under someone, − hides them, search opens the way", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  const boss = `ચાર્ટ${RUN} વડા`;
  const mid = `ચાર્ટ${RUN} મધ્ય`;
  const leaf = `ચાર્ટ${RUN} છેડો`;
  const leaf2 = `ચાર્ટ${RUN} બીજો`;
  const alone = `ચાર્ટ${RUN} એકલા`;
  const bossId = await newPerson(admin, boss);
  const midId = await newPerson(admin, mid, bossId);
  const leafId = await newPerson(admin, leaf, midId);
  await newPerson(admin, leaf2, midId);
  const aloneId = await newPerson(admin, alone);

  await login(page, "admin");
  await page.goto("/people/chart");
  const box = (name: string) => page.getByRole("link", { name: new RegExp(name) });
  const main = page.locator("main");

  // Folded: the top person and those directly under them, nothing further down.
  await expect(box(boss)).toBeVisible();
  await expect(box(mid)).toBeVisible();
  await expect(box(leaf)).toHaveCount(0);
  await expect(page.locator("[data-layout]")).toHaveAttribute("data-layout", "list");
  // The + says how many are in the branch.
  const open = main.getByRole("button", { name: `હાથ નીચેની 2 વ્યક્તિ બતાવો: ${mid}` });
  await expect(open).toHaveText(/2/);
  await expect(main.getByRole("button", { name: `હાથ નીચેની 3 વ્યક્તિ બતાવો: ${boss}` })).toHaveCount(0);
  await expect(main.getByRole("button", { name: `હાથ નીચેના લોકો છુપાવો: ${boss}` })).toHaveAttribute("aria-expanded", "true");

  await open.click();
  await expect(box(leaf)).toBeVisible();
  await expect(box(leaf2)).toBeVisible();
  const close = main.getByRole("button", { name: `હાથ નીચેના લોકો છુપાવો: ${mid}` });
  await expect(close).toBeFocused();
  await close.click();
  await expect(box(leaf)).toHaveCount(0);
  await expect(box(leaf2)).toHaveCount(0);

  // Close all leaves only the top boxes; open all shows everyone.
  await page.getByRole("button", { name: "બધું બંધ કરો" }).click();
  await expect(box(mid)).toHaveCount(0);
  await expect(main.getByRole("button", { name: `હાથ નીચેની 3 વ્યક્તિ બતાવો: ${boss}` })).toBeVisible();
  await page.getByRole("button", { name: "બધું ખોલો" }).click();
  await expect(box(leaf2)).toBeVisible();
  await page.getByRole("button", { name: "બધું બંધ કરો" }).click();

  // Search finds the person, and pressing them opens every branch above and marks their box.
  await page.getByRole("searchbox", { name: "નામ કે હોદ્દાથી વ્યક્તિ શોધો" }).fill(leaf);
  const results = page.getByRole("region", { name: "નામ કે હોદ્દાથી વ્યક્તિ શોધો" });
  await expect(results.getByText(`${mid}ના હાથ નીચે`)).toBeVisible();
  await results.getByRole("button", { name: new RegExp(leaf) }).click();
  await expect(results).toBeHidden();
  await expect(box(leaf)).toHaveAttribute("data-found", "true");
  await expect(box(leaf)).toBeFocused();
  await expect(box(mid)).toBeVisible();
  await expect(box(leaf2)).toBeVisible();
  await expect(box(mid)).not.toHaveAttribute("data-found", "true");

  // Someone who works under nobody, with nobody under them, is among the other members.
  await page.getByRole("searchbox", { name: "નામ કે હોદ્દાથી વ્યક્તિ શોધો" }).fill(alone);
  await results.getByRole("button", { name: new RegExp(alone) }).click();
  await expect(page.locator("section", { hasText: "બીજા સભ્યો" }).getByRole("link", { name: new RegExp(alone) })).toHaveAttribute(
    "data-found",
    "true",
  );
  await expect(page.getByRole("link", { name: new RegExp(alone) })).toHaveAttribute("href", `/people/${aloneId}`);

  // A search with no one in it says so.
  await page.getByRole("searchbox", { name: "નામ કે હોદ્દાથી વ્યક્તિ શોધો" }).fill(`કોઈનહીં${RUN}`);
  await expect(results.getByText("આ શોધ સાથે કંઈ મળ્યું નહીં", { exact: false })).toBeVisible();
  await page.getByRole("searchbox", { name: "નામ કે હોદ્દાથી વ્યક્તિ શોધો" }).fill("");

  // Pressing a box opens that person; coming back finds the chart as it was left.
  await box(leaf).click();
  await expect(page).toHaveURL(new RegExp(`/people/${leafId}$`));
  await page.goBack();
  await expect(box(leaf)).toBeVisible();
  expect(errors).toEqual([]);
});
