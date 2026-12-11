import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const id = () => text("id").primaryKey();
const bool = (name: string) => integer(name, { mode: "boolean" });
/** Milliseconds since 1970, UTC. Shown in IST on screen. */
const time = (name: string) => integer(name);

const stamps = {
  createdAt: time("created_at").notNull(),
  createdBy: text("created_by"),
  updatedAt: time("updated_at").notNull(),
};

export const places = sqliteTable("places", {
  id: id(),
  nameGu: text("name_gu").notNull(),
  nameEn: text("name_en").notNull(),
  isActive: bool("is_active").notNull().default(true),
  ...stamps,
});

/** Everyone connected to the Gavshala. Only some of them have a login. */
export const people = sqliteTable(
  "people",
  {
    id: id(),
    name: text("name").notNull(),
    honorific: text("honorific", { enum: ["bhai", "ben"] }),
    phone: text("phone"),
    hidePhone: bool("hide_phone").notNull().default(false),
    kind: text("kind", { enum: ["trustee", "volunteer", "staff", "doctor", "other"] })
      .notNull()
      .default("volunteer"),
    designation: text("designation"),
    placeId: text("place_id").references(() => places.id),
    reportsTo: text("reports_to"),
    isActive: bool("is_active").notNull().default(true),
    ...stamps,
  },
  (t) => [index("people_phone_idx").on(t.phone)],
);

export const users = sqliteTable(
  "users",
  {
    id: id(),
    personId: text("person_id")
      .notNull()
      .references(() => people.id),
    phone: text("phone").notNull(),
    pinHash: text("pin_hash").notNull(),
    pinSalt: text("pin_salt").notNull(),
    mustChangePin: bool("must_change_pin").notNull().default(true),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: time("locked_until"),
    isActive: bool("is_active").notNull().default(true),
    lang: text("lang", { enum: ["gu", "en"] }).notNull().default("gu"),
    lastLoginAt: time("last_login_at"),
    ...stamps,
  },
  (t) => [
    uniqueIndex("users_phone_uq").on(t.phone),
    uniqueIndex("users_person_uq").on(t.personId),
  ],
);

/** The id is the SHA-256 of the cookie value, so a database leak cannot be replayed. */
export const sessions = sqliteTable(
  "sessions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    createdAt: time("created_at").notNull(),
    expiresAt: time("expires_at").notNull(),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const roles = sqliteTable("roles", {
  id: id(),
  /** Set for the roles created at setup; null for roles an admin adds. */
  key: text("key").unique(),
  nameGu: text("name_gu").notNull(),
  nameEn: text("name_en").notNull(),
  isSystem: bool("is_system").notNull().default(false),
  ...stamps,
});

export const rolePermissions = sqliteTable(
  "role_permissions",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id),
    permission: text("permission").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permission] })],
);

export const userRoles = sqliteTable(
  "user_roles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id),
    /** Reserved for limiting a role to one place, team or event. */
    scopeType: text("scope_type", { enum: ["place", "team", "event"] }),
    scopeId: text("scope_id"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

export const teams = sqliteTable("teams", {
  id: id(),
  nameGu: text("name_gu").notNull(),
  nameEn: text("name_en").notNull(),
  kind: text("kind", { enum: ["dhun_mandal", "other"] }).notNull().default("dhun_mandal"),
  leadPersonId: text("lead_person_id").references(() => people.id),
  isActive: bool("is_active").notNull().default(true),
  ...stamps,
});

export const teamMembers = sqliteTable(
  "team_members",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    personId: text("person_id")
      .notNull()
      .references(() => people.id),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.personId] })],
);

/** One row for every change anyone makes. Never updated, never deleted. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    at: time("at").notNull(),
    userId: text("user_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: text("before", { mode: "json" }).$type<Record<string, unknown>>(),
    after: text("after", { mode: "json" }).$type<Record<string, unknown>>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("audit_entity_idx").on(t.entity, t.entityId), index("audit_at_idx").on(t.at)],
);
