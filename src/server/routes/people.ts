import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { Hono } from "hono";
import { can } from "../../shared/permissions";
import {
  createLoginSchema,
  personPatchSchema,
  personSchema,
  resetPinSchema,
  userPatchSchema,
} from "../../shared/schemas";
import type { Person } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { hashPin, newSalt } from "../auth/pin";
import { audit, changed } from "../db/audit";
import { people, roles, sessions, teamMembers, userRoles, users } from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";

type PersonRow = typeof people.$inferSelect;

async function loadPeople(db: DB, auth: Auth, onlyId?: string): Promise<Person[]> {
  const seeHidden =
    can(auth.permissions, "people.view_hidden_phone") || can(auth.permissions, "people.manage");
  const seeLogins = can(auth.permissions, "users.manage");

  const [rows, members, logins, roleLinks] = await Promise.all([
    onlyId
      ? db.select().from(people).where(eq(people.id, onlyId))
      : db.select().from(people).orderBy(asc(people.name)),
    db.select().from(teamMembers),
    db
      .select({
        id: users.id,
        personId: users.personId,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users),
    seeLogins ? db.select().from(userRoles) : Promise.resolve([]),
  ]);

  return rows.map((p: PersonRow) => {
    const login = logins.find((u) => u.personId === p.id);
    const hidden = p.hidePhone && !seeHidden && p.id !== auth.personId;
    return {
      id: p.id,
      name: p.name,
      honorific: p.honorific,
      phone: hidden ? null : p.phone,
      phoneHidden: hidden,
      hidePhone: p.hidePhone,
      kind: p.kind,
      designation: p.designation,
      placeId: p.placeId,
      reportsTo: p.reportsTo,
      isActive: p.isActive,
      teamIds: members.filter((m) => m.personId === p.id).map((m) => m.teamId),
      hasLogin: Boolean(login),
      ...(seeLogins && {
        login: login
          ? {
              userId: login.id,
              isActive: login.isActive,
              lastLoginAt: login.lastLoginAt,
              roleIds: roleLinks.filter((r) => r.userId === login.id).map((r) => r.roleId),
            }
          : null,
      }),
    };
  });
}

async function assertRolesExist(db: DB, roleIds: string[]) {
  const found = await db.select({ id: roles.id }).from(roles).where(inArray(roles.id, roleIds));
  if (found.length !== new Set(roleIds).size) throw new ApiError(400, "unknown_role");
}

export const peopleRoutes = new Hono<AppEnv>()
  .get("/people", async (c) => c.json(await loadPeople(c.get("db"), c.get("auth"))))

  .get("/people/:id", async (c) => {
    const [person] = await loadPeople(c.get("db"), c.get("auth"), c.req.param("id"));
    if (!person) throw notFound();
    return c.json(person);
  })

  .post("/people", requirePermission("people.manage"), body(personSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db
        .insert(people)
        .values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "person", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/people/:id", requirePermission("people.manage"), body(personPatchSchema), async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const patch = c.req.valid("json");
    const [person] = await db.select().from(people).where(eq(people.id, id));
    if (!person) throw notFound();
    if (patch.reportsTo && patch.reportsTo === id) throw new ApiError(400, "invalid_input");

    const diff = changed(person, patch);
    if (!diff) return c.json({ ok: true });

    const [login] = await db.select().from(users).where(eq(users.personId, id));
    const phoneChanged = "phone" in diff.after;
    if (login && phoneChanged) {
      // The mobile number is also the login name, so keep the two the same.
      if (!patch.phone) throw new ApiError(400, "phone_needed_for_login");
      const [taken] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.phone, patch.phone), ne(users.id, login.id)));
      if (taken) throw new ApiError(409, "phone_in_use");
    }

    const now = Date.now();
    const update = db.update(people).set({ ...patch, updatedAt: now }).where(eq(people.id, id));
    const log = audit(c, { action: "update", entity: "person", entityId: id, ...diff });
    if (login && phoneChanged && patch.phone) {
      await db.batch([
        update,
        db.update(users).set({ phone: patch.phone, updatedAt: now }).where(eq(users.id, login.id)),
        log,
      ]);
    } else {
      await db.batch([update, log]);
    }
    return c.json({ ok: true });
  })

  // Gives a person a login: their mobile number plus a first PIN.
  .post(
    "/people/:id/login",
    requirePermission("users.manage"),
    body(createLoginSchema),
    async (c) => {
      const db = c.get("db");
      const personId = c.req.param("id");
      const { pin, roleIds } = c.req.valid("json");
      const [person] = await db.select().from(people).where(eq(people.id, personId));
      if (!person) throw notFound();
      if (!person.phone) throw new ApiError(400, "phone_needed_for_login");
      const [existing] = await db
        .select({ id: users.id, personId: users.personId })
        .from(users)
        .where(eq(users.phone, person.phone));
      if (existing) {
        throw new ApiError(409, existing.personId === personId ? "already_has_login" : "phone_in_use");
      }
      await assertRolesExist(db, roleIds);

      const userId = crypto.randomUUID();
      const salt = newSalt();
      const now = Date.now();
      await db.batch([
        db.insert(users).values({
          id: userId,
          personId,
          phone: person.phone,
          pinHash: await hashPin(pin, salt, c.env.PIN_PEPPER),
          pinSalt: salt,
          mustChangePin: true,
          createdAt: now,
          updatedAt: now,
          createdBy: c.get("auth").userId,
        }),
        db.insert(userRoles).values(roleIds.map((roleId) => ({ userId, roleId }))),
        audit(c, { action: "create", entity: "user", entityId: userId, after: { personId, roleIds } }),
      ]);
      return c.json({ userId }, 201);
    },
  )

  .patch("/users/:id", requirePermission("users.manage"), body(userPatchSchema), async (c) => {
    const db = c.get("db");
    const userId = c.req.param("id");
    const patch = c.req.valid("json");
    // Stops an admin from locking themselves out by mistake.
    if (userId === c.get("auth").userId) throw new ApiError(400, "cannot_change_own_login");
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw notFound();

    const current = await db.select().from(userRoles).where(eq(userRoles.userId, userId));
    const before = { isActive: user.isActive, roleIds: current.map((r) => r.roleId).sort() };
    const after = {
      isActive: patch.isActive ?? user.isActive,
      roleIds: (patch.roleIds ?? before.roleIds).slice().sort(),
    };
    const diff = changed(before, after);
    if (!diff) return c.json({ ok: true });
    if (patch.roleIds) await assertRolesExist(db, patch.roleIds);

    await db.batch([
      db.update(users).set({ isActive: after.isActive, updatedAt: Date.now() }).where(eq(users.id, userId)),
      db.delete(userRoles).where(eq(userRoles.userId, userId)),
      db.insert(userRoles).values(after.roleIds.map((roleId) => ({ userId, roleId }))),
      // Switching a login off signs that person out everywhere.
      ...(after.isActive ? [] : [db.delete(sessions).where(eq(sessions.userId, userId))]),
      audit(c, { action: "update", entity: "user", entityId: userId, ...diff }),
    ]);
    return c.json({ ok: true });
  })

  .post(
    "/users/:id/reset-pin",
    requirePermission("users.manage"),
    body(resetPinSchema),
    async (c) => {
      const db = c.get("db");
      const userId = c.req.param("id");
      const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
      if (!user) throw notFound();
      const salt = newSalt();
      await db.batch([
        db
          .update(users)
          .set({
            pinHash: await hashPin(c.req.valid("json").pin, salt, c.env.PIN_PEPPER),
            pinSalt: salt,
            mustChangePin: true,
            failedAttempts: 0,
            lockedUntil: null,
            updatedAt: Date.now(),
          })
          .where(eq(users.id, userId)),
        db.delete(sessions).where(eq(sessions.userId, userId)),
        audit(c, { action: "pin_reset", entity: "user", entityId: userId }),
      ]);
      return c.json({ ok: true });
    },
  );
