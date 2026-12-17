import { expect, test } from "@playwright/test";
import { anonymous, apiAs, login, watchErrors } from "./helpers";

test("the API refuses anyone not logged in", async () => {
  const api = await anonymous();
  expect((await api.get("/people")).status).toBe(401);
  expect((await api.get("/setup/status")).body).toEqual({ needsSetup: false });
});

test("every role can log in and see the home screen", async ({ page }) => {
  const errors = watchErrors(page);
  for (const who of ["admin", "volunteer", "doctor"] as const) {
    await login(page, who);
    await expect(page.locator("main")).toContainText("જય સીતારામ");
  }
  expect(errors).toEqual([]);
});

test("the API client logs in", async () => {
  const api = await apiAs("treasurer");
  const me = await api.get("/auth/me");
  expect(me.status).toBe(200);
});
