import { type APIRequestContext, type Page, expect, request } from "@playwright/test";
import { BASE } from "../../playwright.config";

/** Every demo login uses this PIN. */
export const PIN = "246810";

/** The demo logins, by what they do. Names are in scripts/seed-demo.mjs. */
export const PHONE = {
  admin: "9000000001", // મહેશ પટેલ
  trustee: "9000000002", // ગીતા જાની
  treasurer: "9000000003", // કિશોર ગોહિલ
  manager: "9000000004", // ભરત ડાભી
  doctor: "9000000005", // ડૉ. હિતેશ ભટ્ટ
  mandalLead: "9000000006", // જયેશ વાઘેલા
  rekha: "9000000007", // રેખા સોલંકી, volunteer with a slip book
  vipul: "9000000008", // વિપુલ ચૌહાણ, volunteer with a slip book
  volunteer: "9000000009", // સંજય પરમાર
} as const;
export type Who = keyof typeof PHONE;

/** Logs in through the real login screen and waits for the home screen. */
export async function login(page: Page, who: Who) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/login");
  await page.locator("input").fill(PHONE[who]);
  await page.keyboard.press("Enter");
  await page.keyboard.type(PIN);
  await page.waitForURL(`${BASE}/`);
}

/** An API client logged in as someone. Calls return { status, body } and never throw. */
export async function apiAs(who: Who) {
  const ctx = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
  const res = await ctx.post("/api/auth/login", { data: { phone: PHONE[who], pin: PIN } });
  expect(res.status(), `login as ${who}`).toBe(200);
  return client(ctx);
}

/** An API client with nobody logged in. */
export async function anonymous() {
  return client(await request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } }));
}

function client(ctx: APIRequestContext) {
  const call = async (method: string, path: string, data?: unknown) => {
    const res = await ctx.fetch(`/api${path}`, { method, data: data === undefined ? undefined : data });
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: res.status(), body };
  };
  return {
    get: (path: string) => call("GET", path),
    post: (path: string, data?: unknown) => call("POST", path, data ?? {}),
    patch: (path: string, data: unknown) => call("PATCH", path, data),
    put: (path: string, data: unknown) => call("PUT", path, data),
    del: (path: string) => call("DELETE", path),
    /** Uploads a file the way the app does (raw body with its type) and returns the response. */
    upload: async (bytes: Buffer, type = "image/jpeg") => {
      const res = await ctx.post("/api/files", { data: bytes, headers: { "content-type": type } });
      return { status: res.status(), body: await res.json().catch(() => null) };
    },
    dispose: () => ctx.dispose(),
  };
}
export type Api = Awaited<ReturnType<typeof apiAs>>;

/** Today in India, as the app stores days. */
export const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() + 5.5 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);

/** Collects browser errors on a page so a test can assert there were none. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    // Refusals the test asked for (401/403/400) show up as failed loads; those are expected.
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  return errors;
}
