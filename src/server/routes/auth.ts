import { and, count, eq, ne } from "drizzle-orm";
import { Hono } from "hono";
import { ALL, DEFAULT_ROLES } from "../../shared/permissions";
import { chunks } from "../db/chunks";
import {
  changePinSchema,
  langSchema,
  loginSchema,
  myProfileSchema,
  setupSchema,
} from "../../shared/schemas";
import type { Me } from "../../shared/types";
import { requireLogin } from "../auth/middleware";
import { hashPin, newSalt, sameHash, verifyPin } from "../auth/pin";
import { endSession, startSession } from "../auth/session";
import { audit, changed } from "../db/audit";
import {
  people,
  places,
  rolePermissions,
  roles,
  sessions,
  teams,
  userRoles,
  users,
} from "../db/schema";
import type { AppEnv, DB } from "../env";
import { ApiError } from "../errors";
import { body } from "../validate";

const MAX_TRIES = 5;
const LOCK_MINUTES = 15;

async function needsSetup(db: DB): Promise<boolean> {
  const [row] = await db.select({ n: count() }).from(users);
  return (row?.n ?? 0) === 0;
}

export const publicAuth = new Hono<AppEnv>()
  .get("/setup/status", async (c) => c.json({ needsSetup: await needsSetup(c.get("db")) }))

  // Creates the first admin and the starting roles, places and teams.
  .post("/setup", body(setupSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    if (!(await needsSetup(db))) throw new ApiError(409, "already_set_up");
    if (!c.env.SETUP_TOKEN || !sameHash(input.token, c.env.SETUP_TOKEN)) {
      throw new ApiError(403, "wrong_setup_code");
    }

    const now = Date.now();
    const stamps = { createdAt: now, updatedAt: now };
    const personId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const salt = newSalt();
    const roleRows = DEFAULT_ROLES.map((r) => ({ ...r, id: crypto.randomUUID() }));
    const adminRole = roleRows.find((r) => r.permissions.includes(ALL))!;
    const permissionRows = roleRows.flatMap((r) =>
      r.permissions.map((permission) => ({ roleId: r.id, permission })),
    );

    await db.batch([
      db.insert(roles).values(
        roleRows.map((r) => ({
          id: r.id,
          key: r.key,
          nameGu: r.nameGu,
          nameEn: r.nameEn,
          isSystem: true,
          ...stamps,
        })),
      ),
      ...chunks(permissionRows, 2).map((rows) => db.insert(rolePermissions).values(rows)),
      db.insert(places).values([
        { id: crypto.randomUUID(), nameGu: "વીરડી ગૌશાળા", nameEn: "Virdi Gavshala", ...stamps },
        { id: crypto.randomUUID(), nameGu: "નંદીશાળા", nameEn: "Nandishala", ...stamps },
      ]),
      db.insert(teams).values(
        [1, 2, 3].map((n) => ({
          id: crypto.randomUUID(),
          nameGu: `ધૂન મંડળ ${n}`,
          nameEn: `Dhun Mandal ${n}`,
          ...stamps,
        })),
      ),
      db.insert(people).values({
        id: personId,
        name: input.name,
        phone: input.phone,
        kind: "trustee",
        ...stamps,
      }),
      db.insert(users).values({
        id: userId,
        personId,
        phone: input.phone,
        pinHash: await hashPin(input.pin, salt, c.env.PIN_PEPPER),
        pinSalt: salt,
        mustChangePin: false,
        ...stamps,
      }),
      db.insert(userRoles).values({ userId, roleId: adminRole.id }),
      audit(c, { action: "setup", entity: "user", entityId: userId, userId }),
    ]);
    await startSession(c, db, userId);
    return c.json({ ok: true });
  })

  .post("/auth/login", body(loginSchema), async (c) => {
    const db = c.get("db");
    const { phone, pin } = c.req.valid("json");
    const [user] = await db.select().from(users).where(eq(users.phone, phone));

    if (!user || !user.isActive) {
      // Spend the same time as a real check, so a guess learns nothing.
      await hashPin(pin, newSalt(), c.env.PIN_PEPPER);
      throw new ApiError(401, "wrong_login");
    }
    const now = Date.now();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new ApiError(429, "login_locked", {
        retryAfter: Math.ceil((user.lockedUntil - now) / 1000),
      });
    }

    if (!(await verifyPin(pin, user.pinSalt, c.env.PIN_PEPPER, user.pinHash))) {
      const tries = user.failedAttempts + 1;
      const lock = tries >= MAX_TRIES;
      await db.batch([
        db
          .update(users)
          .set({
            failedAttempts: lock ? 0 : tries,
            lockedUntil: lock ? now + LOCK_MINUTES * 60_000 : null,
          })
          .where(eq(users.id, user.id)),
        audit(c, {
          action: lock ? "login_locked" : "login_failed",
          entity: "user",
          entityId: user.id,
          userId: user.id,
        }),
      ]);
      if (lock) throw new ApiError(429, "login_locked", { retryAfter: LOCK_MINUTES * 60 });
      throw new ApiError(401, "wrong_login", { triesLeft: MAX_TRIES - tries });
    }

    await db.batch([
      db
        .update(users)
        .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: now })
        .where(eq(users.id, user.id)),
      audit(c, { action: "login", entity: "user", entityId: user.id, userId: user.id }),
    ]);
    await startSession(c, db, user.id);
    return c.json({ ok: true });
  });

export const privateAuth = new Hono<AppEnv>()
  .use(requireLogin)

  .get("/auth/me", async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const [row] = await db
      .select({ user: users, person: people })
      .from(users)
      .innerJoin(people, eq(people.id, users.personId))
      .where(eq(users.id, auth.userId));
    if (!row) throw new ApiError(401, "not_logged_in");
    const myRoles = await db
      .select({ id: roles.id, nameGu: roles.nameGu, nameEn: roles.nameEn })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, auth.userId));
    const me: Me = {
      userId: row.user.id,
      personId: row.person.id,
      name: row.person.name,
      honorific: row.person.honorific,
      phone: row.user.phone,
      hidePhone: row.person.hidePhone,
      lang: row.user.lang,
      mustChangePin: row.user.mustChangePin,
      roles: myRoles,
      permissions: auth.permissions,
    };
    return c.json(me);
  })

  .post("/auth/logout", async (c) => {
    const auth = c.get("auth");
    await audit(c, { action: "logout", entity: "user", entityId: auth.userId });
    await endSession(c, c.get("db"), auth.sessionId);
    return c.json({ ok: true });
  })

  .post("/auth/change-pin", body(changePinSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const { currentPin, newPin } = c.req.valid("json");
    const [user] = await db.select().from(users).where(eq(users.id, auth.userId));
    if (!user) throw new ApiError(401, "not_logged_in");
    if (!(await verifyPin(currentPin, user.pinSalt, c.env.PIN_PEPPER, user.pinHash))) {
      throw new ApiError(400, "wrong_current_pin");
    }
    if (currentPin === newPin) throw new ApiError(400, "same_pin");
    const salt = newSalt();
    await db.batch([
      db
        .update(users)
        .set({
          pinHash: await hashPin(newPin, salt, c.env.PIN_PEPPER),
          pinSalt: salt,
          mustChangePin: false,
          updatedAt: Date.now(),
        })
        .where(eq(users.id, user.id)),
      // Other phones holding the old PIN's session are signed out.
      db
        .delete(sessions)
        .where(and(eq(sessions.userId, user.id), ne(sessions.id, auth.sessionId))),
      audit(c, { action: "pin_changed", entity: "user", entityId: user.id }),
    ]);
    return c.json({ ok: true });
  })

  .post("/auth/lang", body(langSchema), async (c) => {
    await c
      .get("db")
      .update(users)
      .set({ lang: c.req.valid("json").lang })
      .where(eq(users.id, c.get("auth").userId));
    return c.json({ ok: true });
  })

  // The things a person may change about themselves.
  .patch("/auth/profile", body(myProfileSchema), async (c) => {
    const db = c.get("db");
    const auth = c.get("auth");
    const patch = c.req.valid("json");
    const [person] = await db.select().from(people).where(eq(people.id, auth.personId));
    if (!person) throw new ApiError(404, "not_found");
    const diff = changed(person, patch);
    if (diff) {
      await db.batch([
        db
          .update(people)
          .set({ ...patch, updatedAt: Date.now() })
          .where(eq(people.id, person.id)),
        audit(c, { action: "update", entity: "person", entityId: person.id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  });
