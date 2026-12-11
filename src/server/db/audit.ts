import type { Context } from "hono";
import type { AppEnv } from "../env";
import { auditLog } from "./schema";

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  /** For actions with no session yet, such as a login. */
  userId?: string | null;
}

/**
 * Builds the audit row for a change. Run it in the same `db.batch([...])`
 * as the change itself, so one cannot be saved without the other.
 */
export function audit(c: Context<AppEnv>, input: AuditInput) {
  const auth = c.get("auth") as AppEnv["Variables"]["auth"] | undefined;
  return c
    .get("db")
    .insert(auditLog)
    .values({
      id: crypto.randomUUID(),
      at: Date.now(),
      userId: input.userId ?? auth?.userId ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
      ip: c.req.header("cf-connecting-ip") ?? null,
      userAgent: c.req.header("user-agent")?.slice(0, 200) ?? null,
    });
}

/** Keeps only the fields that actually changed, for a readable history. */
export function changed<T extends Record<string, unknown>>(
  before: T,
  patch: Partial<T>,
): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(value)) {
      b[key] = before[key] ?? null;
      a[key] = value;
    }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}
