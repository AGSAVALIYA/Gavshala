import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { ALL, can, PERMISSIONS } from "../../shared/permissions";
import {
  dutyPatchSchema,
  dutySchema,
  placePatchSchema,
  placeSchema,
  roleSchema,
  teamMembersSchema,
  teamPatchSchema,
  teamSchema,
} from "../../shared/schemas";
import type { AuditEntry, Duty, Place, Role, Team } from "../../shared/types";
import { assertHolds, requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { chunks } from "../db/chunks";
import { personOfLogin } from "../db/lookup";
import {
  auditLog,
  cattleMovements,
  duties,
  people,
  places,
  rolePermissions,
  roles,
  teamMembers,
  teams,
  users,
} from "../db/schema";
import type { AppEnv, Auth, DB } from "../env";
import { ApiError, forbidden, notFound } from "../errors";
import { body } from "../validate";
import { canManageEvent, loadEvent, myTeamIds } from "./events";

export const orgRoutes = new Hono<AppEnv>()
  // ---- Places
  .get("/places", async (c) => {
    const rows = await c.get("db").select().from(places).orderBy(asc(places.createdAt));
    const out: Place[] = rows.map(({ id, nameGu, nameEn, isActive, lat, lng }) => ({ id, nameGu, nameEn, isActive, lat, lng }));
    return c.json(out);
  })
  .post("/places", requirePermission("places.manage"), body(placeSchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(places).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "place", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })
  .patch("/places/:id", requirePermission("places.manage"), body(placePatchSchema), async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const patch = c.req.valid("json");
    const [row] = await db.select().from(places).where(eq(places.id, id));
    if (!row) throw notFound();
    // A spot on the map needs both numbers; half a spot would put the pin in the sea.
    const lat = patch.lat !== undefined ? patch.lat : row.lat;
    const lng = patch.lng !== undefined ? patch.lng : row.lng;
    if ((lat === null) !== (lng === null)) throw new ApiError(400, "invalid_input");
    const diff = changed(row, patch);
    if (diff && patch.isActive === false) await assertPlaceCanClose(db, id);
    if (diff) {
      await db.batch([
        db.update(places).set({ ...patch, updatedAt: Date.now() }).where(eq(places.id, id)),
        audit(c, { action: "update", entity: "place", entityId: id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  // ---- Teams (dhun mandals)
  .get("/teams", async (c) => {
    const db = c.get("db");
    const [rows, members] = await Promise.all([
      db.select().from(teams).orderBy(asc(teams.createdAt), asc(teams.nameEn)),
      db.select().from(teamMembers),
    ]);
    const out: Team[] = rows.map((t) => ({
      id: t.id,
      nameGu: t.nameGu,
      nameEn: t.nameEn,
      leadPersonId: t.leadPersonId,
      isActive: t.isActive,
      memberIds: members.filter((m) => m.teamId === t.id).map((m) => m.personId),
    }));
    return c.json(out);
  })
  // The mandal and its members are saved together, so a failed save never leaves half a mandal.
  .post("/teams", requirePermission("teams.manage"), body(teamSchema), async (c) => {
    const db = c.get("db");
    const { memberIds, ...input } = c.req.valid("json");
    const members = await teamMemberList(db, input.leadPersonId, memberIds ?? [], null);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(teams).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      ...memberRows(db, id, members),
      audit(c, { action: "create", entity: "team", entityId: id, after: { ...input, memberIds: members } }),
    ]);
    return c.json({ id }, 201);
  })
  .patch("/teams/:id", requirePermission("teams.manage"), body(teamPatchSchema), async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const { memberIds, ...patch } = c.req.valid("json");
    const [row] = await db.select().from(teams).where(eq(teams.id, id));
    if (!row) throw notFound();
    const current = (await db.select().from(teamMembers).where(eq(teamMembers.teamId, id))).map((m) => m.personId).sort();
    const lead = patch.leadPersonId === undefined ? row.leadPersonId : patch.leadPersonId;
    const leadChanged = patch.leadPersonId !== undefined && patch.leadPersonId !== row.leadPersonId;
    const members =
      memberIds === undefined && !leadChanged
        ? current
        : await teamMemberList(db, lead, memberIds ?? current, leadChanged ? null : row.leadPersonId);
    const diff = changed({ ...row, memberIds: current }, { ...patch, memberIds: members });
    if (diff) {
      await db.batch([
        db.update(teams).set({ ...patch, updatedAt: Date.now() }).where(eq(teams.id, id)),
        ...("memberIds" in diff.after ? [db.delete(teamMembers).where(eq(teamMembers.teamId, id)), ...memberRows(db, id, members)] : []),
        audit(c, { action: "update", entity: "team", entityId: id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })
  .put(
    "/teams/:id/members",
    requirePermission("teams.manage"),
    body(teamMembersSchema),
    async (c) => {
      const db = c.get("db");
      const id = c.req.param("id");
      const [team] = await db.select({ id: teams.id, leadPersonId: teams.leadPersonId }).from(teams).where(eq(teams.id, id));
      if (!team) throw notFound();
      const wanted = [...new Set(c.req.valid("json").personIds)];
      if (team.leadPersonId && !wanted.includes(team.leadPersonId)) throw new ApiError(400, "lead_must_be_member");
      const personIds = await teamMemberList(db, null, wanted, team.leadPersonId);
      const current = await db.select().from(teamMembers).where(eq(teamMembers.teamId, id));
      const diff = changed({ memberIds: current.map((m) => m.personId).sort() }, { memberIds: personIds });
      if (diff) {
        await db.batch([
          db.delete(teamMembers).where(eq(teamMembers.teamId, id)),
          ...memberRows(db, id, personIds),
          audit(c, { action: "update", entity: "team", entityId: id, ...diff }),
        ]);
      }
      return c.json({ ok: true });
    },
  )

  // ---- Roles
  .get("/roles", async (c) => {
    const db = c.get("db");
    const [rows, perms] = await Promise.all([
      db.select().from(roles).orderBy(asc(roles.createdAt), asc(roles.nameEn)),
      db.select().from(rolePermissions),
    ]);
    const out: Role[] = rows.map((r) => ({
      id: r.id,
      key: r.key,
      nameGu: r.nameGu,
      nameEn: r.nameEn,
      isSystem: r.isSystem,
      permissions: perms.filter((p) => p.roleId === r.id).map((p) => p.permission),
    }));
    return c.json(out);
  })
  .post("/roles", requirePermission("roles.manage"), body(roleSchema), async (c) => {
    const db = c.get("db");
    const input = cleanRole(c.req.valid("json"));
    assertHolds(c.get("auth").permissions, input.permissions);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(roles).values({
        id,
        nameGu: input.nameGu,
        nameEn: input.nameEn,
        createdAt: now,
        updatedAt: now,
        createdBy: c.get("auth").userId,
      }),
      ...(input.permissions.length
        ? chunks(input.permissions.map((permission) => ({ roleId: id, permission })), 2).map((rows) => db.insert(rolePermissions).values(rows))
        : []),
      audit(c, { action: "create", entity: "role", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })
  .put("/roles/:id", requirePermission("roles.manage"), body(roleSchema), async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const input = cleanRole(c.req.valid("json"));
    const [role] = await db.select().from(roles).where(eq(roles.id, id));
    if (!role) throw notFound();
    const perms = await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, id));
    const before = {
      nameGu: role.nameGu,
      nameEn: role.nameEn,
      permissions: perms.map((p) => p.permission).sort(),
    };
    // The admin role must always be able to do everything.
    if (before.permissions.includes(ALL)) input.permissions = [ALL];
    // Rights can only be added or taken away by someone who holds them.
    const touched = [
      ...input.permissions.filter((p) => !before.permissions.includes(p)),
      ...before.permissions.filter((p) => !input.permissions.includes(p)),
    ];
    assertHolds(c.get("auth").permissions, touched);
    const diff = changed(before, input);
    if (diff) {
      await db.batch([
        db.update(roles).set({ nameGu: input.nameGu, nameEn: input.nameEn, updatedAt: Date.now() }).where(eq(roles.id, id)),
        db.delete(rolePermissions).where(eq(rolePermissions.roleId, id)),
        ...(input.permissions.length
          ? chunks(input.permissions.map((permission) => ({ roleId: id, permission })), 2).map((rows) => db.insert(rolePermissions).values(rows))
          : []),
        audit(c, { action: "update", entity: "role", entityId: id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  // ---- History
  // ---- Responsibilities
  .get("/duties", async (c) => {
    const rows = await c.get("db").select().from(duties).orderBy(asc(duties.createdAt));
    const out: Duty[] = rows.map(({ id, name, placeId, mainPersonId, backupPersonId, eventId, helperIds, note, isActive }) => ({
      id,
      name,
      placeId,
      mainPersonId,
      backupPersonId,
      eventId,
      helperIds,
      note,
      isActive,
    }));
    return c.json(out);
  })
  .post("/duties", body(dutySchema), async (c) => {
    const db = c.get("db");
    const input = c.req.valid("json");
    await assertMayEditDuty(db, c.get("auth"), input.eventId);
    await checkDutyLinks(db, input);
    checkDutyPeople(input);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(duties).values({ id, ...input, createdAt: now, updatedAt: now, createdBy: c.get("auth").userId }),
      audit(c, { action: "create", entity: "duty", entityId: id, after: input }),
    ]);
    return c.json({ id }, 201);
  })
  .patch("/duties/:id", body(dutyPatchSchema), async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    // A duty stays with the event (or the place) it was made for.
    const { eventId: _fixed, ...patch } = c.req.valid("json");
    const [row] = await db.select().from(duties).where(eq(duties.id, id));
    if (!row) throw notFound();
    await assertMayEditDuty(db, c.get("auth"), row.eventId);
    await checkDutyLinks(db, patch, row);
    checkDutyPeople({ ...row, ...patch });
    const diff = changed(row, patch);
    if (diff) {
      await db.batch([
        db.update(duties).set({ ...patch, updatedAt: Date.now() }).where(eq(duties.id, id)),
        audit(c, { action: "update", entity: "duty", entityId: id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  // Newest first, or oldest first with `dir=asc`. `entity` may list several kinds ("expense,reimbursement").
  // For the next page, send back the `at` and `id` of the last entry as `before` and `beforeId`
  // ("before" in the order the list is read, so with `dir=asc` they mean "after").
  .get("/audit", requirePermission("audit.view"), async (c) => {
    const db = c.get("db");
    const entities = (c.req.query("entity") ?? "").split(",").filter(Boolean);
    const entityId = c.req.query("entityId");
    const before = Number(c.req.query("before")) || undefined;
    const beforeId = c.req.query("beforeId");
    const limit = Math.min(Number(c.req.query("limit")) || 50, 200);
    // Bank money and salaries stay hidden from someone who may read history but not those screens.
    const held = c.get("auth").permissions;
    const hidden = [
      ...(can(held, "finance.view") || can(held, "finance.manage") ? [] : ["bank_account", "deposit"]),
      ...(can(held, "salary.view") || can(held, "salary.manage") ? [] : ["staff_pay", "salary_payment"]),
    ];
    // Several entries can share one moment (one save writes them together), so the id breaks the tie.
    const oldestFirst = c.req.query("dir") === "asc";
    const past = oldestFirst ? gt : lt;
    const page = before
      ? beforeId
        ? or(past(auditLog.at, before), and(eq(auditLog.at, before), past(auditLog.id, beforeId)))
        : past(auditLog.at, before)
      : undefined;
    const rows = await db
      .select({ log: auditLog, userName: people.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.userId))
      .leftJoin(people, eq(people.id, users.personId))
      .where(
        and(
          entities.length ? inArray(auditLog.entity, entities) : undefined,
          entityId ? eq(auditLog.entityId, entityId) : undefined,
          page,
          hidden.length ? notInArray(auditLog.entity, hidden) : undefined,
        ),
      )
      .orderBy(...(oldestFirst ? [asc(auditLog.at), asc(auditLog.id)] : [desc(auditLog.at), desc(auditLog.id)]))
      .limit(limit);
    // An entry about a login is really about a person; send who, so the
    // screen can show a name instead of an id.
    const personOf = await personOfLogin(db);
    // A member's hidden number must not show up in the history either.
    const seesHidden = can(held, "people.view_hidden_phone") || can(held, "people.manage");
    const hiders = seesHidden
      ? new Set<string>()
      : new Set((await db.select({ id: people.id }).from(people).where(eq(people.hidePhone, true))).map((p) => p.id));
    const mask = (entity: string, id: string | null, values: Record<string, unknown> | null) =>
      values && entity === "person" && id && hiders.has(id) && "phone" in values ? { ...values, phone: values.phone ? "******" : null } : values;
    const out: AuditEntry[] = rows.map(({ log, userName }) => ({
      id: log.id,
      at: log.at,
      userName,
      action: log.action,
      entity: log.entity,
      entityId: log.entityId,
      aboutPersonId: log.entity === "user" ? personOf(log.entityId) : null,
      before: mask(log.entity, log.entityId, log.before),
      after: mask(log.entity, log.entityId, log.after),
    }));
    return c.json(out);
  });

/** A place still holding animals cannot be switched off, nor the last place in use. */
async function assertPlaceCanClose(db: DB, placeId: string) {
  const open = await db.select({ id: places.id }).from(places).where(and(eq(places.isActive, true), ne(places.id, placeId)));
  if (open.length === 0) throw new ApiError(400, "last_place");
  const [held] = await db
    .select({ n: sql<number>`coalesce(sum(${cattleMovements.count} * ${cattleMovements.sign}), 0)` })
    .from(cattleMovements)
    .where(and(eq(cattleMovements.placeId, placeId), isNull(cattleMovements.cancelledAt)));
  if ((held?.n ?? 0) > 0) throw new ApiError(400, "place_has_cattle", { count: held?.n });
}

/**
 * The members a mandal will have: real, serving members (or ones already in it), always with the lead.
 * `keepLead` is a lead already set, who may stay even if no longer serving.
 */
async function teamMemberList(db: DB, lead: string | null | undefined, wanted: string[], keepLead: string | null) {
  const ids = [...new Set([...wanted, ...(lead ? [lead] : [])])].sort();
  if (!ids.length) return ids;
  const found = await db.select({ id: people.id, isActive: people.isActive }).from(people).where(inArray(people.id, ids));
  if (found.length !== ids.length) throw new ApiError(400, "invalid_input");
  if (lead && lead !== keepLead && !found.find((p) => p.id === lead)?.isActive) throw new ApiError(400, "invalid_input");
  return ids;
}

const memberRows = (db: DB, teamId: string, personIds: string[]) =>
  personIds.length
    ? chunks(personIds.map((personId) => ({ teamId, personId })), 2).map((rows) => db.insert(teamMembers).values(rows))
    : [];

function cleanRole(input: { nameGu: string; nameEn: string; permissions: string[] }) {
  const known = new Set<string>(PERMISSIONS);
  const permissions = [...new Set(input.permissions)].sort();
  // Full access is never handed out through this screen.
  if (permissions.some((p) => !known.has(p))) throw new ApiError(400, "unknown_permission");
  return { ...input, permissions };
}

type DutyPeople = { mainPersonId?: string | null; backupPersonId?: string | null; helperIds?: string[] };

/**
 * A responsibility can only point at a place and members that exist. Someone
 * who has left can stay on a duty they already had (so it shows who to replace),
 * but cannot be newly given one.
 */
async function checkDutyLinks(db: DB, input: { placeId?: string | null } & DutyPeople, before?: DutyPeople) {
  if (input.placeId) {
    const [place] = await db.select({ id: places.id }).from(places).where(eq(places.id, input.placeId));
    if (!place) throw notFound();
  }
  const wanted = [input.mainPersonId, input.backupPersonId, ...(input.helperIds ?? [])].filter((id): id is string => !!id);
  if (wanted.length) {
    const known = new Map((await db.select({ id: people.id, isActive: people.isActive }).from(people)).map((p) => [p.id, p.isActive]));
    if (wanted.some((id) => !known.has(id))) throw notFound();
    const had = new Set([before?.mainPersonId, before?.backupPersonId, ...(before?.helperIds ?? [])]);
    if (wanted.some((id) => !known.get(id) && !had.has(id))) throw new ApiError(400, "person_inactive");
  }
}

/** The backup is there for when the main person is away, so it must be someone else. */
function checkDutyPeople(duty: DutyPeople) {
  if (duty.mainPersonId && duty.mainPersonId === duty.backupPersonId) throw new ApiError(400, "same_person");
}

/** Permanent responsibilities need the right; an event's duties go with managing that event. */
async function assertMayEditDuty(db: DB, auth: Auth, eventId: string | null) {
  if (!eventId) {
    if (!can(auth.permissions, "duties.manage")) throw forbidden();
    return;
  }
  const event = await loadEvent(db, eventId);
  if (!canManageEvent(auth, event, await myTeamIds(db, auth))) throw forbidden();
  if (event.status === "closed") throw new ApiError(400, "event_closed");
}
