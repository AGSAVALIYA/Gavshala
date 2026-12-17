import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { Hono } from "hono";
import { ALL, can } from "../../shared/permissions";
import {
  createLoginSchema,
  personPatchSchema,
  personSchema,
  resetPinSchema,
  userPatchSchema,
} from "../../shared/schemas";
import type { Person } from "../../shared/types";
import { assertHolds, permissionsOf, requirePermission } from "../auth/middleware";
import { hashPin, newSalt } from "../auth/pin";
import { audit, changed } from "../db/audit";
import { people, places, rolePermissions, roles, sessions, teamMembers, userRoles, users } from "../db/schema";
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

/** The roles must exist, and the person giving them must hold every right in them. */
async function assertRolesGrantable(db: DB, auth: Auth, roleIds: string[]) {
  const found = await db.select({ id: roles.id }).from(roles).where(inArray(roles.id, roleIds));
  if (found.length !== new Set(roleIds).size) throw new ApiError(400, "unknown_role");
  const perms = await db
    .select({ permission: rolePermissions.permission })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleId, roleIds));
  assertHolds(auth.permissions, perms.map((p) => p.permission));
}

/** Only someone who holds every right of a login may change it, reset its PIN or switch it off. */
async function assertMayManageLogin(db: DB, auth: Auth, userId: string) {
  if (userId === auth.userId) throw new ApiError(400, "cannot_change_own_login");
  assertHolds(auth.permissions, await permissionsOf(db, userId));
}

/**
 * Stops a change that would leave nobody able to do everything: then no one
 * could ever give logins or fix roles again.
 */
async function assertAdminRemains(
  db: DB,
  change: { userId?: string; roleIds?: string[]; userActive?: boolean; personId?: string; personActive?: boolean },
) {
  const [adminRoles, logins, links] = await Promise.all([
    db.select({ roleId: rolePermissions.roleId }).from(rolePermissions).where(eq(rolePermissions.permission, ALL)),
    db
      .select({ id: users.id, personId: users.personId, isActive: users.isActive, personActive: people.isActive })
      .from(users)
      .innerJoin(people, eq(people.id, users.personId)),
    db.select().from(userRoles),
  ]);
  const admin = new Set(adminRoles.map((r) => r.roleId));
  const left = logins.some((u) => {
    const active = u.id === change.userId && change.userActive !== undefined ? change.userActive : u.isActive;
    const personActive = u.personId === change.personId && change.personActive !== undefined ? change.personActive : u.personActive;
    const roleIds =
      u.id === change.userId && change.roleIds ? change.roleIds : links.filter((l) => l.userId === u.id).map((l) => l.roleId);
    return active && personActive && roleIds.some((r) => admin.has(r));
  });
  if (!left) throw new ApiError(400, "last_admin");
}

/** One mobile number belongs to one member, so calls, WhatsApp and logins reach the right person. */
async function assertPhoneFree(db: DB, phone: string | null | undefined, personId?: string) {
  if (!phone) return;
  const [other] = await db
    .select({ name: people.name })
    .from(people)
    .where(personId ? and(eq(people.phone, phone), ne(people.id, personId)) : eq(people.phone, phone));
  if (other) throw new ApiError(409, "phone_taken", { name: other.name });
}

async function assertPlace(db: DB, placeId: string | null | undefined) {
  if (!placeId) return;
  const [place] = await db.select({ isActive: places.isActive }).from(places).where(eq(places.id, placeId));
  if (!place?.isActive) throw new ApiError(400, "invalid_input");
}

/** "Works under" must point at a member, and must never go round in a circle (A under B under A). */
async function assertReportsTo(db: DB, personId: string | null, reportsTo: string | null | undefined) {
  if (!reportsTo) return;
  if (reportsTo === personId) throw new ApiError(400, "reports_loop");
  const all = await db.select({ id: people.id, reportsTo: people.reportsTo }).from(people);
  const boss = new Map(all.map((p) => [p.id, p.reportsTo]));
  if (!boss.has(reportsTo)) throw new ApiError(400, "invalid_input");
  const seen = new Set<string>();
  for (let at: string | null | undefined = reportsTo; at; at = boss.get(at)) {
    if (at === personId) throw new ApiError(400, "reports_loop");
    if (seen.has(at)) break; // an old loop elsewhere; not this person's
    seen.add(at);
  }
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
    await assertPhoneFree(db, input.phone);
    await assertPlace(db, input.placeId);
    await assertReportsTo(db, null, input.reportsTo);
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
    const auth = c.get("auth");
    const [person] = await db.select().from(people).where(eq(people.id, id));
    if (!person) throw notFound();

    const diff = changed(person, patch);
    if (!diff) return c.json({ ok: true });
    const phoneChanged = "phone" in diff.after;
    const activeChanged = "isActive" in diff.after;
    if (activeChanged && id === auth.personId) throw new ApiError(400, "cannot_change_own_login");
    if (phoneChanged) await assertPhoneFree(db, patch.phone, id);
    if ("placeId" in diff.after) await assertPlace(db, patch.placeId);
    if ("reportsTo" in diff.after) await assertReportsTo(db, id, patch.reportsTo);

    const [login] = await db.select().from(users).where(eq(users.personId, id));
    if (login && (phoneChanged || activeChanged)) {
      // The number is the login name, and a member who stops serving loses the login:
      // for someone else's login both need the right to manage that login.
      if (login.id !== auth.userId) {
        if (!can(auth.permissions, "users.manage")) throw new ApiError(403, "login_needs_admin");
        await assertMayManageLogin(db, auth, login.id);
      }
      if (phoneChanged && !patch.phone) throw new ApiError(400, "phone_needed_for_login");
      if (patch.phone) {
        const [taken] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.phone, patch.phone), ne(users.id, login.id)));
        if (taken) throw new ApiError(409, "phone_in_use");
      }
      if (patch.isActive === false) await assertAdminRemains(db, { personId: id, personActive: false });
    }

    const now = Date.now();
    await db.batch([
      db.update(people).set({ ...patch, updatedAt: now }).where(eq(people.id, id)),
      ...(login && phoneChanged && patch.phone
        ? [db.update(users).set({ phone: patch.phone, updatedAt: now }).where(eq(users.id, login.id))]
        : []),
      // A member who no longer serves is signed out everywhere at once.
      ...(login && patch.isActive === false ? [db.delete(sessions).where(eq(sessions.userId, login.id))] : []),
      audit(c, { action: "update", entity: "person", entityId: id, ...diff }),
    ]);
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
      if (!person.isActive) throw new ApiError(400, "person_not_serving");
      if (!person.phone) throw new ApiError(400, "phone_needed_for_login");
      const [existing] = await db
        .select({ id: users.id, personId: users.personId })
        .from(users)
        .where(eq(users.phone, person.phone));
      if (existing) {
        throw new ApiError(409, existing.personId === personId ? "already_has_login" : "phone_in_use");
      }
      await assertRolesGrantable(db, c.get("auth"), roleIds);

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
    const auth = c.get("auth");
    // Stops an admin from locking themselves out by mistake.
    if (userId === auth.userId) throw new ApiError(400, "cannot_change_own_login");
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw notFound();
    await assertMayManageLogin(db, auth, userId);

    const current = await db.select().from(userRoles).where(eq(userRoles.userId, userId));
    const before = { isActive: user.isActive, roleIds: current.map((r) => r.roleId).sort() };
    const after = {
      isActive: patch.isActive ?? user.isActive,
      roleIds: (patch.roleIds ?? before.roleIds).slice().sort(),
    };
    const diff = changed(before, after);
    if (!diff) return c.json({ ok: true });
    if (patch.roleIds) await assertRolesGrantable(db, auth, patch.roleIds);
    await assertAdminRemains(db, { userId, roleIds: after.roleIds, userActive: after.isActive });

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
      // Your own PIN is changed on "My details", where the current PIN is asked.
      await assertMayManageLogin(db, c.get("auth"), userId);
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
