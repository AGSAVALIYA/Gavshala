import { and, eq, gt } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { can, canGrant, type Permission } from "../../shared/permissions";
import { people, rolePermissions, sessions, userRoles, users } from "../db/schema";
import type { AppEnv, DB } from "../env";
import { ApiError, forbidden } from "../errors";
import { readSessionId } from "./session";

export async function permissionsOf(db: DB, userId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ permission: rolePermissions.permission })
    .from(userRoles)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.permission);
}

/** Every route after this one needs a logged-in, active user. */
export const requireLogin = createMiddleware<AppEnv>(async (c, next) => {
  const db = c.get("db");
  const sessionId = await readSessionId(c);
  if (!sessionId) throw new ApiError(401, "not_logged_in");

  const [row] = await db
    .select({ userId: users.id, personId: users.personId, isActive: users.isActive, personActive: people.isActive })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(people, eq(people.id, users.personId))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, Date.now())));
  // A login that was switched off, or a member who no longer serves, is out at once, even mid-session.
  if (!row || !row.isActive || !row.personActive) throw new ApiError(401, "not_logged_in");

  c.set("auth", {
    userId: row.userId,
    personId: row.personId,
    sessionId,
    permissions: await permissionsOf(db, row.userId),
  });
  await next();
});

export const requirePermission = (permission: Permission) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!can(c.get("auth").permissions, permission)) throw forbidden();
    await next();
  });

/** Throws unless the person asking holds every one of these permissions (or full access). */
export function assertHolds(held: readonly string[], wanted: readonly string[]) {
  if (!canGrant(held, wanted)) throw new ApiError(403, "not_your_permission");
}
