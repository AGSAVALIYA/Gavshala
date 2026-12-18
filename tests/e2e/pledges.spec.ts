import { expect, test } from "@playwright/test";
import { apiAs, login, today, watchErrors } from "./helpers";

test("an event's announced pledges can be searched and filtered", async ({ page }) => {
  const errors = watchErrors(page);
  const admin = await apiAs("admin");
  // An event of its own, with enough pledges for a search: money still to come, money received, and things.
  const tag = Date.now().toString(36);
  const made = await admin.post("/events", { name: `${tag} પાવતી શોધ`, teamId: null, fromDate: today(), toDate: today() });
  expect(made.status).toBe(201);
  const big = { id: made.body.id as string };
  for (let i = 1; i <= 34; i++) {
    const kind = i % 5 === 0 ? "item" : "money";
    const r = await admin.post(`/events/${big.id}/pledges`, {
      kind,
      donorName: `દાતા ${tag} ${i}`,
      village: i % 2 ? "વીરડી" : "ગારીયાધાર",
      item: kind === "item" ? "ઘઉં" : null,
      amountPaise: kind === "money" ? 1100_00 : 0,
      receivedPaise: kind === "money" && i % 3 === 0 ? 1100_00 : 0,
    });
    expect(r.status).toBe(201);
  }
  const pledges = (await admin.get(`/events/${big.id}/pledges`)).body as {
    donorName: string; kind: string; status: string; amountPaise: number; receivedPaise: number;
  }[];
  expect(pledges.length).toBe(34);

  await login(page, "admin");
  await page.goto(`/events/${big.id}/pledges`);
  const rows = page.locator("main ul").first().locator("> li");
  await expect(rows).toHaveCount(30);
  await page.getByRole("button", { name: /વધુ બતાવો/ }).click();
  await expect(rows).toHaveCount(34);

  // Every typed word must match: the village narrows to half.
  await page.getByRole("searchbox").fill("ગારીયાધાર");
  await expect(rows).toHaveCount(17);
  await page.getByRole("searchbox").fill(`${tag} 13`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`દાતા ${tag} 13`);

  await page.getByRole("button", { name: "શોધ ખાલી કરો" }).click();
  await page.getByRole("radio", { name: "વસ્તુ આપી" }).click();
  await expect(rows).toHaveCount(pledges.filter((p) => p.kind === "item").length);
  await page.getByRole("radio", { name: "બાકી" }).click();
  await expect(rows).toHaveCount(
    pledges.filter((p) => p.kind === "money" && p.status !== "cancelled" && p.amountPaise > p.receivedPaise).length,
  );
  await admin.dispose();
  expect(errors).toEqual([]);
});
