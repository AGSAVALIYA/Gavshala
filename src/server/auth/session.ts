import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sessions } from "../db/schema";
import type { AppEnv, DB } from "../env";

const COOKIE = "gs_session";
export const SESSION_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function startSession(c: Context<AppEnv>, db: DB, userId: string) {
  const token = newToken();
  const now = Date.now();
  await db.insert(sessions).values({
    id: await sha256(token),
    userId,
    createdAt: now,
    expiresAt: now + SESSION_DAYS * DAY,
    userAgent: c.req.header("user-agent")?.slice(0, 200) ?? null,
  });
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

/** Returns the stored session id for this request's cookie, if there is one. */
export async function readSessionId(c: Context<AppEnv>): Promise<string | null> {
  const token = getCookie(c, COOKIE);
  return token ? sha256(token) : null;
}

export async function endSession(c: Context<AppEnv>, db: DB, sessionId: string) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
  deleteCookie(c, COOKIE, { path: "/" });
}
