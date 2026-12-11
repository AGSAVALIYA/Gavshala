import { users } from "./schema";
import type { DB } from "../env";

/**
 * Which person each login belongs to. Records store who did something as a
 * login id; screens show the person. The logins table is small, so one read
 * of all of it is simpler and safer than a long "in (...)" list.
 */
export async function personOfLogin(db: DB): Promise<(userId: string | null) => string | null> {
  const rows = await db.select({ id: users.id, personId: users.personId }).from(users);
  const map = new Map(rows.map((r) => [r.id, r.personId]));
  return (userId) => (userId ? (map.get(userId) ?? null) : null);
}
