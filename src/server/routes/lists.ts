import { asc, eq, max } from "drizzle-orm";
import { Hono } from "hono";
import {
  DEFAULT_SETTINGS,
  listItemPatchSchema,
  listItemSchema,
  settingsSchema,
} from "../../shared/schemas";
import type { ListItem, ListName, Settings } from "../../shared/types";
import { requirePermission } from "../auth/middleware";
import { audit, changed } from "../db/audit";
import { masterItems, settings } from "../db/schema";
import type { AppEnv, DB } from "../env";
import { ApiError, notFound } from "../errors";
import { body } from "../validate";

export async function readSettings(db: DB): Promise<Settings> {
  const rows = await db.select().from(settings);
  const stored = settingsSchema.parse(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  return { ...DEFAULT_SETTINGS, ...stored };
}

/** Two items of one list with the same name could not be told apart in a form. */
async function assertNameFree(db: DB, list: string, names: { nameGu?: string; nameEn?: string }, id: string | null) {
  const same = (a: string, b?: string) => b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();
  const rows = await db.select().from(masterItems).where(eq(masterItems.list, list));
  if (rows.some((r) => r.id !== id && (same(r.nameGu, names.nameGu) || same(r.nameEn, names.nameEn)))) {
    throw new ApiError(409, "name_taken");
  }
}

export const listRoutes = new Hono<AppEnv>()
  .get("/lists", async (c) => {
    const rows = await c
      .get("db")
      .select()
      .from(masterItems)
      .orderBy(asc(masterItems.list), asc(masterItems.sortOrder));
    const out: ListItem[] = rows.map((r) => ({
      id: r.id,
      list: r.list as ListName,
      key: r.key,
      nameGu: r.nameGu,
      nameEn: r.nameEn,
      aid: r.flags.aid ?? false,
      isActive: r.isActive,
    }));
    return c.json(out);
  })

  .post("/lists", requirePermission("lists.manage"), body(listItemSchema), async (c) => {
    const db = c.get("db");
    const { aid, ...input } = c.req.valid("json");
    await assertNameFree(db, input.list, input, null);
    const [last] = await db
      .select({ n: max(masterItems.sortOrder) })
      .from(masterItems)
      .where(eq(masterItems.list, input.list));
    const id = crypto.randomUUID();
    const now = Date.now();
    await db.batch([
      db.insert(masterItems).values({
        id,
        ...input,
        flags: input.list === "cattle_type" ? { aid } : {},
        sortOrder: (last?.n ?? 0) + 1,
        createdAt: now,
        updatedAt: now,
        createdBy: c.get("auth").userId,
      }),
      audit(c, { action: "create", entity: "list_item", entityId: id, after: { ...input, aid } }),
    ]);
    return c.json({ id }, 201);
  })

  .patch("/lists/:id", requirePermission("lists.manage"), body(listItemPatchSchema), async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const patch = c.req.valid("json");
    const [row] = await db.select().from(masterItems).where(eq(masterItems.id, id));
    if (!row) throw notFound();
    // The app itself uses built-in items (opening count, moves between places).
    if (row.key && patch.isActive === false) throw new ApiError(400, "built_in_item");
    // Only cattle types count for government aid.
    if (row.list !== "cattle_type") delete patch.aid;
    await assertNameFree(db, row.list, patch, row.id);

    const before = { nameGu: row.nameGu, nameEn: row.nameEn, isActive: row.isActive, aid: row.flags.aid ?? false };
    const diff = changed(before, patch);
    if (diff) {
      const { aid, ...columns } = patch;
      await db.batch([
        db
          .update(masterItems)
          .set({
            ...columns,
            ...(aid === undefined ? {} : { flags: { ...row.flags, aid } }),
            updatedAt: Date.now(),
          })
          .where(eq(masterItems.id, id)),
        audit(c, { action: "update", entity: "list_item", entityId: id, ...diff }),
      ]);
    }
    return c.json({ ok: true });
  })

  .get("/settings", async (c) => c.json(await readSettings(c.get("db"))))

  .put("/settings", requirePermission("lists.manage"), body(settingsSchema), async (c) => {
    const db = c.get("db");
    const patch = c.req.valid("json");
    const diff = changed<Record<string, unknown>>({ ...(await readSettings(db)) }, patch);
    if (diff) {
      const now = Date.now();
      const updatedBy = c.get("auth").userId;
      const [first, ...rest] = Object.entries(diff.after).map(([key, value]) =>
        db
          .insert(settings)
          .values({ key, value, updatedAt: now, updatedBy })
          .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now, updatedBy } }),
      );
      await db.batch([first!, ...rest, audit(c, { action: "update", entity: "setting", ...diff })]);
    }
    return c.json({ ok: true });
  });
