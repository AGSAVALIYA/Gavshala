import { and, eq, isNull, or } from "drizzle-orm";
import type { Auth, DB } from "../env";
import { attachments } from "./schema";

/** Photos are uploaded first, then tied to their record when it is saved. */
export function linkFiles(db: DB, auth: Auth, entity: string, entityId: string, ids: string[]) {
  return ids.map((id) =>
    db
      .update(attachments)
      .set({ entity, entityId })
      .where(
        and(
          eq(attachments.id, id),
          eq(attachments.createdBy, auth.userId),
          or(isNull(attachments.entityId), eq(attachments.entityId, entityId)),
        ),
      ),
  );
}

/**
 * Works out what an edit does to one group of a record's photos.
 * `wanted` is the full list after the edit, or undefined when the edit does not touch them.
 * A removed photo is only untied; the file itself is kept.
 */
export async function fileChange(db: DB, auth: Auth, entity: string, entityId: string, wanted: string[] | undefined) {
  const before = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(eq(attachments.entity, entity), eq(attachments.entityId, entityId)));
  const removed = wanted ? before.filter((f) => !wanted.includes(f.id)).map((f) => f.id) : [];
  const added = (wanted ?? []).filter((id) => !before.some((f) => f.id === id));
  return {
    before: before.length,
    after: wanted?.length,
    touched: removed.length + added.length > 0,
    statements: [
      ...removed.map((id) => db.update(attachments).set({ entity: "removed" }).where(eq(attachments.id, id))),
      ...linkFiles(db, auth, entity, entityId, added),
    ],
  };
}

/** The photo ids of one group, for the records in `ids`. */
export const filesOf = (files: { id: string; entity: string | null; entityId: string | null }[], entity: string, entityId: string) =>
  files.filter((f) => f.entity === entity && f.entityId === entityId).map((f) => f.id);
