import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { LandUse } from "../../shared/types";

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
  /** Where it is on the map. Empty until someone sets it. */
  lat: real("lat"),
  lng: real("lng"),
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

/**
 * Short lists an admin can extend without a code change: cattle types,
 * reasons, and later expense categories and the like.
 */
export const masterItems = sqliteTable(
  "master_items",
  {
    id: id(),
    list: text("list").notNull(),
    /** Set on built-in items the app relies on. */
    key: text("key"),
    nameGu: text("name_gu").notNull(),
    nameEn: text("name_en").notNull(),
    flags: text("flags", { mode: "json" }).$type<{ aid?: boolean }>().notNull().default({}),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: bool("is_active").notNull().default(true),
    ...stamps,
  },
  (t) => [index("master_items_list_idx").on(t.list, t.sortOrder)],
);

/** Values an admin can change, such as the government aid rate. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<unknown>().notNull(),
  updatedAt: time("updated_at").notNull(),
  updatedBy: text("updated_by"),
});

/**
 * The cattle register. Entries are never edited or deleted: a wrong entry
 * is cancelled with a reason and a correct one is added.
 */
export const cattleMovements = sqliteTable(
  "cattle_movements",
  {
    id: id(),
    /** The day it happened, "YYYY-MM-DD" in Indian time. */
    date: text("date").notNull(),
    placeId: text("place_id").notNull().references(() => places.id),
    typeId: text("type_id").notNull().references(() => masterItems.id),
    /** +1 for animals that came, -1 for animals that left. */
    sign: integer("sign").notNull(),
    count: integer("count").notNull(),
    reasonId: text("reason_id").notNull().references(() => masterItems.id),
    note: text("note"),
    transferId: text("transfer_id"),
    createdAt: time("created_at").notNull(),
    createdBy: text("created_by"),
    cancelledAt: time("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    index("cattle_place_type_idx").on(t.placeId, t.typeId, t.date),
    index("cattle_date_idx").on(t.date),
  ],
);

/** Uploaded files (bill photos and the like). The file itself is in R2. */
export const attachments = sqliteTable(
  "attachments",
  {
    id: id(),
    /** What it belongs to; empty until the record it was uploaded for is saved. */
    entity: text("entity"),
    entityId: text("entity_id"),
    key: text("key").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    createdAt: time("created_at").notNull(),
    createdBy: text("created_by"),
  },
  (t) => [index("attachments_entity_idx").on(t.entity, t.entityId)],
);

/**
 * Money spent. An expense counts from the moment it is saved; checking it
 * is a second pair of eyes, not a gate. Nothing is deleted: a wrong
 * expense is rejected with a reason and stays visible.
 */
export const expenses = sqliteTable(
  "expenses",
  {
    id: id(),
    date: text("date").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    categoryId: text("category_id").notNull().references(() => masterItems.id),
    placeId: text("place_id").references(() => places.id),
    teamId: text("team_id").references(() => teams.id),
    /** Set when the money was spent for a program or a big event. */
    eventId: text("event_id").references(() => events.id),
    paidFrom: text("paid_from", { enum: ["cash", "own", "bank", "upi"] }).notNull(),
    spentBy: text("spent_by").notNull().references(() => people.id),
    vendor: text("vendor"),
    note: text("note"),
    status: text("status", { enum: ["open", "checked", "rejected"] }).notNull().default("open"),
    checkedAt: time("checked_at"),
    checkedBy: text("checked_by"),
    rejectReason: text("reject_reason"),
    /** For own-pocket expenses: the payment that gave the money back. */
    reimbursementId: text("reimbursement_id"),
    ...stamps,
  },
  (t) => [
    index("expenses_date_idx").on(t.date),
    index("expenses_spent_by_idx").on(t.spentBy),
    index("expenses_status_idx").on(t.status),
  ],
);

/**
 * A paper receipt book with numbered slips, given to a volunteer.
 * Every number in it ends up either filled (a donation) or cancelled.
 */
export const slipBooks = sqliteTable(
  "slip_books",
  {
    id: id(),
    bookNo: text("book_no").notNull(),
    fromNo: integer("from_no").notNull(),
    toNo: integer("to_no").notNull(),
    /** Book year, April to March, like "2026-27". */
    cycle: text("cycle").notNull(),
    holderId: text("holder_id").references(() => people.id),
    givenOn: text("given_on"),
    /** A book kept at an event's donation counter; its slips count in that event's account. */
    eventId: text("event_id").references(() => events.id),
    status: text("status", { enum: ["stock", "issued", "returned", "archived"] }).notNull().default("stock"),
    note: text("note"),
    ...stamps,
  },
  (t) => [uniqueIndex("slip_books_no_idx").on(t.cycle, t.bookNo), index("slip_books_holder_idx").on(t.holderId)],
);

/**
 * Money received. A slip is a donation with a book and a slip number;
 * a direct donation (bank transfer, QR) has neither. A spoiled slip is a
 * cancelled row with no money, so that every number is accounted for.
 */
export const donations = sqliteTable(
  "donations",
  {
    id: id(),
    bookId: text("book_id").references(() => slipBooks.id),
    slipNo: integer("slip_no"),
    date: text("date").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    donorName: text("donor_name"),
    village: text("village"),
    phone: text("phone"),
    pan: text("pan"),
    purposeId: text("purpose_id").references(() => masterItems.id),
    mode: text("mode", { enum: ["cash", "upi", "cheque", "bank", "card"] }).notNull(),
    reference: text("reference"),
    collectedBy: text("collected_by").notNull().references(() => people.id),
    eventId: text("event_id").references(() => events.id),
    note: text("note"),
    status: text("status", { enum: ["ok", "cancelled"] }).notNull().default("ok"),
    cancelledAt: time("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    ...stamps,
  },
  (t) => [
    uniqueIndex("donations_slip_idx").on(t.bookId, t.slipNo),
    index("donations_date_idx").on(t.date),
    index("donations_collected_by_idx").on(t.collectedBy),
  ],
);

/**
 * Cash a volunteer gave to the treasurer or put in the bank. It counts
 * once someone with the right to confirm has confirmed it.
 */
export const cashHandovers = sqliteTable(
  "cash_handovers",
  {
    id: id(),
    date: text("date").notNull(),
    personId: text("person_id").notNull().references(() => people.id),
    amountPaise: integer("amount_paise").notNull(),
    to: text("to", { enum: ["treasurer", "bank"] }).notNull(),
    status: text("status", { enum: ["open", "confirmed", "rejected"] }).notNull().default("open"),
    decidedAt: time("decided_at"),
    decidedBy: text("decided_by"),
    rejectReason: text("reject_reason"),
    note: text("note"),
    ...stamps,
  },
  (t) => [index("cash_handovers_person_idx").on(t.personId)],
);

/**
 * Who looks after what: fodder at Nandishala, lights at Virdi, and so on.
 * Each has a main person and, ideally, a second person who can step in.
 */
export const duties = sqliteTable(
  "duties",
  {
    id: id(),
    name: text("name").notNull(),
    placeId: text("place_id").references(() => places.id),
    mainPersonId: text("main_person_id").references(() => people.id),
    backupPersonId: text("backup_person_id").references(() => people.id),
    /** Set for a duty at a program or event; empty for the permanent ones. */
    eventId: text("event_id").references(() => events.id),
    /** Other volunteers on this duty. */
    helperIds: text("helper_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    note: text("note"),
    isActive: bool("is_active").notNull().default(true),
    ...stamps,
  },
  (t) => [index("duties_place_idx").on(t.placeId)],
);

/**
 * A dated activity with its own account: a dhun program of one mandal
 * (teamId set) or a big event of the whole Gavshala. Expenses, donations,
 * receipt books and duties point at it.
 */
export const events = sqliteTable(
  "events",
  {
    id: id(),
    name: text("name").notNull(),
    teamId: text("team_id").references(() => teams.id),
    fromDate: text("from_date").notNull(),
    toDate: text("to_date").notNull(),
    venue: text("venue"),
    host: text("host"),
    leadPersonId: text("lead_person_id").references(() => people.id),
    note: text("note"),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    closedAt: time("closed_at"),
    closedBy: text("closed_by"),
    ...stamps,
  },
  (t) => [index("events_from_idx").on(t.fromDate)],
);

/**
 * A donation announced at an event (money promised, with how much has
 * come so far) or things given instead of money (grain, oil, fodder).
 * The money itself is recorded as a donation; this is the promise.
 */
export const pledges = sqliteTable(
  "pledges",
  {
    id: id(),
    eventId: text("event_id").notNull().references(() => events.id),
    kind: text("kind", { enum: ["money", "item"] }).notNull(),
    donorName: text("donor_name").notNull(),
    village: text("village"),
    phone: text("phone"),
    item: text("item"),
    quantity: text("quantity"),
    /** Money promised, or the rough value of the things given. */
    amountPaise: integer("amount_paise").notNull().default(0),
    receivedPaise: integer("received_paise").notNull().default(0),
    note: text("note"),
    status: text("status", { enum: ["ok", "cancelled"] }).notNull().default("ok"),
    cancelReason: text("cancel_reason"),
    ...stamps,
  },
  (t) => [index("pledges_event_idx").on(t.eventId)],
);

/**
 * A bank account of the trust. Until statements are imported, the balance
 * is typed in by the treasurer together with the day it was true.
 */
export const bankAccounts = sqliteTable("bank_accounts", {
  id: id(),
  name: text("name").notNull(),
  bankName: text("bank_name").notNull(),
  branch: text("branch"),
  accountNo: text("account_no"),
  kind: text("kind", { enum: ["savings", "current", "other"] }).notNull().default("savings"),
  balancePaise: integer("balance_paise").notNull().default(0),
  balanceOn: text("balance_on"),
  note: text("note"),
  isActive: bool("is_active").notNull().default(true),
  ...stamps,
});

/** A fixed deposit. It stays in the list after it is closed, with what came back. */
export const fixedDeposits = sqliteTable(
  "fixed_deposits",
  {
    id: id(),
    bankName: text("bank_name").notNull(),
    fdNo: text("fd_no"),
    principalPaise: integer("principal_paise").notNull(),
    /** Yearly interest in hundredths of a percent: 7.25% is 725. */
    rateBp: integer("rate_bp"),
    startDate: text("start_date").notNull(),
    maturityDate: text("maturity_date").notNull(),
    maturityPaise: integer("maturity_paise"),
    note: text("note"),
    status: text("status", { enum: ["active", "closed"] }).notNull().default("active"),
    closedOn: text("closed_on"),
    closedPaise: integer("closed_paise"),
    /** The FD this one was renewed from, so the history of the money can be followed. */
    renewedFrom: text("renewed_from"),
    ...stamps,
  },
  (t) => [index("fixed_deposits_maturity_idx").on(t.maturityDate)],
);

/**
 * Things the Gavshala owns: a tractor, a chaff cutter, a mandal's harmonium.
 * Each belongs to a place or a mandal and can be in someone's care.
 */
export const assets = sqliteTable("assets", {
  id: id(),
  name: text("name").notNull(),
  kindId: text("kind_id").references(() => masterItems.id),
  placeId: text("place_id").references(() => places.id),
  teamId: text("team_id").references(() => teams.id),
  withPersonId: text("with_person_id").references(() => people.id),
  quantity: integer("quantity").notNull().default(1),
  boughtOn: text("bought_on"),
  costPaise: integer("cost_paise"),
  condition: text("condition", { enum: ["good", "repair", "unusable"] }).notNull().default("good"),
  note: text("note"),
  isActive: bool("is_active").notNull().default(true),
  ...stamps,
});

/** What a paid worker gets each month. One row per person. */
export const staffPay = sqliteTable("staff_pay", {
  personId: text("person_id").primaryKey().references(() => people.id),
  /** The latest pay, the same as the last of `rates`. */
  monthlyPaise: integer("monthly_paise").notNull(),
  /** Pay is owed from this day onward (a part month counts by days). */
  startDate: text("start_date").notNull(),
  /** Every pay change with the month it counts from, oldest first, so a raise never changes what was owed before it. */
  rates: text("rates", { mode: "json" }).$type<{ from: string; monthlyPaise: number }[]>().notNull().default([]),
  /** The last day worked, once the person has left. */
  leftOn: text("left_on"),
  note: text("note"),
  /** False once the person has left. */
  isActive: bool("is_active").notNull().default(true),
  ...stamps,
});

/**
 * Money given to a worker for one month ("2026-12"). Salary and advance
 * count toward that month's pay; a bonus is on top of it.
 */
export const salaryPayments = sqliteTable(
  "salary_payments",
  {
    id: id(),
    personId: text("person_id").notNull().references(() => people.id),
    month: text("month").notNull(),
    kind: text("kind", { enum: ["salary", "advance", "bonus"] }).notNull().default("salary"),
    amountPaise: integer("amount_paise").notNull(),
    paidOn: text("paid_on").notNull(),
    mode: text("mode", { enum: ["cash", "bank", "upi"] }).notNull(),
    note: text("note"),
    status: text("status", { enum: ["ok", "cancelled"] }).notNull().default("ok"),
    cancelReason: text("cancel_reason"),
    ...stamps,
  },
  (t) => [index("salary_payments_month_idx").on(t.month), index("salary_payments_person_idx").on(t.personId)],
);

/** One upload of a bank statement file: what it held and how much of it was new. */
export const bankImports = sqliteTable("bank_imports", {
  id: id(),
  accountId: text("account_id").notNull().references(() => bankAccounts.id),
  fileName: text("file_name"),
  fromDate: text("from_date").notNull(),
  toDate: text("to_date").notNull(),
  rowCount: integer("row_count").notNull(),
  addedCount: integer("added_count").notNull(),
  ...stamps,
});

/**
 * One line of a bank statement. `fingerprint` is what the line says plus its
 * number among identical lines; it is unique per account, so the same
 * transaction can never be stored twice.
 */
export const bankTxns = sqliteTable(
  "bank_txns",
  {
    id: id(),
    accountId: text("account_id").notNull().references(() => bankAccounts.id),
    importId: text("import_id").notNull().references(() => bankImports.id),
    date: text("date").notNull(),
    /** Keeps the statement's own order within a day. */
    lineNo: integer("line_no").notNull(),
    description: text("description").notNull(),
    refNo: text("ref_no"),
    debitPaise: integer("debit_paise").notNull().default(0),
    creditPaise: integer("credit_paise").notNull().default(0),
    balancePaise: integer("balance_paise"),
    fingerprint: text("fingerprint").notNull(),
  },
  (t) => [uniqueIndex("bank_txns_fingerprint_idx").on(t.accountId, t.fingerprint), index("bank_txns_date_idx").on(t.accountId, t.date)],
);

/**
 * One payment that gives a member back what they spent from their own
 * pocket. It covers one or more checked expenses of that member.
 */
export const reimbursements = sqliteTable(
  "reimbursements",
  {
    id: id(),
    personId: text("person_id").notNull().references(() => people.id),
    date: text("date").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    mode: text("mode", { enum: ["cash", "upi", "bank"] }).notNull(),
    note: text("note"),
    status: text("status", { enum: ["ok", "cancelled"] }).notNull().default("ok"),
    cancelReason: text("cancel_reason"),
    ...stamps,
  },
  (t) => [index("reimbursements_person_idx").on(t.personId)],
);

/**
 * A piece of land of one place: its survey number, how big it is, whose it is,
 * and what it is used for. The uses are a short list kept with the parcel.
 */
export const landParcels = sqliteTable("land_parcels", {
  id: id(),
  placeId: text("place_id").notNull().references(() => places.id),
  name: text("name").notNull(),
  surveyNo: text("survey_no"),
  village: text("village"),
  /** The area as written on the papers, in hundredths: 12.5 vigha is 1250. */
  areaValue: integer("area_value").notNull(),
  areaUnit: text("area_unit", { enum: ["vigha", "guntha", "acre", "sqm"] }).notNull(),
  ownership: text("ownership", { enum: ["owned", "leased", "donated"] }).notNull().default("owned"),
  /** The donor or the owner it is leased from. */
  fromWhom: text("from_whom"),
  note: text("note"),
  uses: text("uses", { mode: "json" }).$type<LandUse[]>().notNull().default([]),
  /** The boundary drawn on the map: up to 100 [latitude, longitude] corners in order. Null until drawn. */
  boundary: text("boundary", { mode: "json" }).$type<[number, number][]>(),
  isActive: bool("is_active").notNull().default(true),
  ...stamps,
});

/**
 * One application for the government's per-animal aid: the period, what the
 * register says it should bring, and what actually came.
 */
export const aidClaims = sqliteTable(
  "aid_claims",
  {
    id: id(),
    /** Empty when one application covers every place. */
    placeId: text("place_id").references(() => places.id),
    fromDate: text("from_date").notNull(),
    toDate: text("to_date").notNull(),
    /** Worked out from the register on the day the claim was entered, and kept. */
    animalDays: integer("animal_days").notNull(),
    ratePaise: integer("rate_paise").notNull(),
    expectedPaise: integer("expected_paise").notNull(),
    appliedOn: text("applied_on").notNull(),
    applicationNo: text("application_no"),
    status: text("status", { enum: ["applied", "received", "rejected"] }).notNull().default("applied"),
    receivedPaise: integer("received_paise"),
    receivedOn: text("received_on"),
    rejectReason: text("reject_reason"),
    note: text("note"),
    ...stamps,
  },
  (t) => [index("aid_claims_from_idx").on(t.fromDate)],
);
