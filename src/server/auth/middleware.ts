import { and, eq, gt } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { can, type Permission } from "../../shared/permissions";
import { rolePermissions, sessions, userRoles, users } from "../db/schema";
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
    .select({ userId: users.id, personId: users.personId, isActive: users.isActive })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, Date.now())));
  if (!row || !row.isActive) throw new ApiError(401, "not_logged_in");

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
