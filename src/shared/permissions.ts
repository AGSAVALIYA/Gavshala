/**
 * The full list of things a role can be allowed to do.
 * Roles are stored in the database as a set of these keys, so admins can
 * build new roles without a code change. New modules add keys here.
 */
export const PERMISSIONS = [
  "people.manage",
  "people.view_hidden_phone",
  "users.manage",
  "roles.manage",
  "places.manage",
  "teams.manage",
  "duties.manage",
  "audit.view",
  "lists.manage",
  "cattle.record",
  "cattle.manage",
  "aid.manage",
  "land.manage",
  "expenses.add",
  "expenses.view_all",
  "expenses.check",
  "expenses.check_large",
  "expenses.refund",
  "slips.fill",
  "slips.manage",
  "slips.view_all",
  "cash.confirm",
  "events.manage",
  "events.manage_all",
  "finance.view",
  "finance.manage",
  "assets.manage",
  "salary.view",
  "salary.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** A role holding this key can do everything, including things added later. */
export const ALL = "*";

export function can(held: readonly string[], needed: Permission): boolean {
  return held.includes(ALL) || held.includes(needed);
}

/**
 * Whether someone holding `held` may hand out (or take away) `wanted`.
 * Nobody can give a right they do not have themselves, so a role editor
 * cannot make themselves an admin.
 */
export function canGrant(held: readonly string[], wanted: readonly string[]): boolean {
  if (held.includes(ALL)) return true;
  return wanted.every((p) => p !== ALL && held.includes(p));
}

export interface DefaultRole {
  key: string;
  nameGu: string;
  nameEn: string;
  permissions: readonly string[];
}

/** Roles created when the app is first set up. Admins can change them later. */
export const DEFAULT_ROLES: readonly DefaultRole[] = [
  { key: "admin", nameGu: "એડમિન", nameEn: "Admin", permissions: [ALL] },
  {
    key: "trustee",
    nameGu: "ટ્રસ્ટી",
    nameEn: "Trustee",
    permissions: [
      "audit.view",
      "people.view_hidden_phone",
      "expenses.add",
      "expenses.view_all",
      "expenses.check",
      "expenses.check_large",
      "slips.fill",
      "slips.view_all",
      "cash.confirm",
      "events.manage",
      "events.manage_all",
      "finance.view",
      "salary.view",
    ],
  },
  {
    key: "treasurer",
    nameGu: "ખજાનચી",
    nameEn: "Treasurer",
    permissions: [
      "audit.view",
      "people.view_hidden_phone",
      "expenses.add",
      "expenses.view_all",
      "expenses.check",
      "expenses.refund",
      "slips.fill",
      "slips.manage",
      "slips.view_all",
      "cash.confirm",
      "events.manage",
      "events.manage_all",
      "finance.view",
      "finance.manage",
      "assets.manage",
      "salary.view",
      "salary.manage",
      "aid.manage",
      "land.manage",
    ],
  },
  {
    key: "manager",
    nameGu: "વ્યવસ્થાપક",
    nameEn: "Manager",
    permissions: [
      "aid.manage",
      "land.manage",
      "people.manage",
      "teams.manage",
      "duties.manage",
      "people.view_hidden_phone",
      "cattle.record",
      "cattle.manage",
      "expenses.add",
      "expenses.view_all",
      "expenses.check",
      "slips.fill",
      "slips.manage",
      "slips.view_all",
      "events.manage",
      "events.manage_all",
      "assets.manage",
    ],
  },
  { key: "doctor", nameGu: "ડૉક્ટર", nameEn: "Doctor", permissions: ["cattle.record", "expenses.add"] },
  // A mandal lead manages their own mandal's equipment without "assets.manage" (see canManageAsset).
  { key: "team_lead", nameGu: "મંડળ આગેવાન", nameEn: "Team lead", permissions: ["expenses.add", "slips.fill", "events.manage"] },
  {
    key: "event_lead",
    nameGu: "કાર્યક્રમ આગેવાન",
    nameEn: "Event lead",
    permissions: ["expenses.add", "slips.fill", "events.manage"],
  },
  { key: "volunteer", nameGu: "સ્વયંસેવક", nameEn: "Volunteer", permissions: ["expenses.add", "slips.fill"] },
];
