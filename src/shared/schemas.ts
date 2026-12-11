import { z } from "zod";
import { isDay } from "./dates";
import { normalizePhone } from "./phone";
import { isValidPin, isWeakPin } from "./pin";

const phone = z
  .string()
  .transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "invalid_phone" });
      return z.NEVER;
    }
    return n;
  });

const optionalPhone = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (!v || !v.trim()) return null;
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "invalid_phone" });
      return z.NEVER;
    }
    return n;
  });

const pin = z.string().refine(isValidPin, "invalid_pin");
const newPin = pin.refine((v) => !isWeakPin(v), "weak_pin");
const name = z.string().trim().min(1, "name_required").max(80);

export const HONORIFICS = ["bhai", "ben"] as const;
export const PERSON_KINDS = ["trustee", "volunteer", "staff", "doctor", "other"] as const;
export const LANGS = ["gu", "en"] as const;

export const loginSchema = z.object({ phone, pin });
export const setupSchema = z.object({
  token: z.string().min(1),
  name,
  phone,
  pin: newPin,
});
export const changePinSchema = z.object({ currentPin: pin, newPin });
export const langSchema = z.object({ lang: z.enum(LANGS) });

// The plain fields are kept apart from their defaults: a partial update must
// leave a field alone when it is not sent, never reset it to the default.
const personFields = z.object({
  name,
  honorific: z.enum(HONORIFICS).nullable(),
  phone: optionalPhone,
  hidePhone: z.boolean(),
  kind: z.enum(PERSON_KINDS),
  designation: z.string().trim().max(80).nullable(),
  placeId: z.string().nullable(),
  reportsTo: z.string().nullable(),
  isActive: z.boolean(),
});
export const personSchema = personFields.extend({
  honorific: personFields.shape.honorific.default(null),
  hidePhone: personFields.shape.hidePhone.default(false),
  kind: personFields.shape.kind.default("volunteer"),
  designation: personFields.shape.designation.default(null),
  placeId: personFields.shape.placeId.default(null),
  reportsTo: personFields.shape.reportsTo.default(null),
  isActive: personFields.shape.isActive.default(true),
});
export const personPatchSchema = personFields.partial();

export const myProfileSchema = z.object({
  honorific: z.enum(HONORIFICS).nullable().optional(),
  hidePhone: z.boolean().optional(),
});

export const createLoginSchema = z.object({
  pin: newPin,
  roleIds: z.array(z.string()).min(1, "role_required"),
});
export const userPatchSchema = z.object({
  roleIds: z.array(z.string()).min(1, "role_required").optional(),
  isActive: z.boolean().optional(),
});
export const resetPinSchema = z.object({ pin: newPin });

const placeFields = z.object({ nameGu: name, nameEn: name, isActive: z.boolean() });
export const placeSchema = placeFields.extend({ isActive: z.boolean().default(true) });
export const placePatchSchema = placeFields.partial();

const teamFields = placeFields.extend({ leadPersonId: z.string().nullable() });
export const teamSchema = teamFields.extend({
  leadPersonId: z.string().nullable().default(null),
  isActive: z.boolean().default(true),
});
export const teamPatchSchema = teamFields.partial();
export const teamMembersSchema = z.object({ personIds: z.array(z.string()) });

export const roleSchema = z.object({
  nameGu: name,
  nameEn: name,
  permissions: z.array(z.string()),
});

// ---- Responsibilities: who looks after what

const dutyFields = z.object({
  name,
  placeId: z.string().nullable(),
  mainPersonId: z.string().nullable(),
  backupPersonId: z.string().nullable(),
  note: z.string().trim().max(200).nullable(),
  isActive: z.boolean(),
});
export const dutySchema = dutyFields.extend({
  placeId: z.string().nullable().default(null),
  mainPersonId: z.string().nullable().default(null),
  backupPersonId: z.string().nullable().default(null),
  note: dutyFields.shape.note.default(null),
  isActive: z.boolean().default(true),
});
export const dutyPatchSchema = dutyFields.partial();

// ---- Lists that admins can extend (cattle types, reasons, and later more)

export const LISTS = ["cattle_type", "cattle_in", "cattle_out", "expense_category"] as const;
const listItemFields = z.object({
  nameGu: name,
  nameEn: name,
  /** Cattle types only: counted for government aid. */
  aid: z.boolean(),
  isActive: z.boolean(),
});
export const listItemSchema = listItemFields.extend({
  list: z.enum(LISTS),
  aid: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export const listItemPatchSchema = listItemFields.partial();

export const settingsSchema = z
  .object({
    /** Government aid for one animal for one day, in paise. */
    aidRatePaise: z.number().int().min(0).max(100_000_00),
    /** The most animals aid is paid for. 0 means no limit. */
    aidMaxAnimals: z.number().int().min(0).max(100_000),
    /** An expense above this amount must be checked by a trustee. In paise. */
    expenseTrusteeAbovePaise: z.number().int().min(0).max(100_00_00_000),
  })
  .partial();
export const DEFAULT_SETTINGS = {
  aidRatePaise: 3000,
  aidMaxAnimals: 3000,
  expenseTrusteeAbovePaise: 10_000_00,
};

// ---- Cattle register

const day = z.string().refine(isDay, "invalid_date");
const headCount = z.number().int().min(1, "count_required").max(5000, "count_too_big");
const note = z.string().trim().max(200).nullable().default(null);

export const cattleEntrySchema = z.object({
  date: day,
  placeId: z.string().min(1),
  typeId: z.string().min(1),
  direction: z.enum(["in", "out"]),
  count: headCount,
  reasonId: z.string().min(1, "reason_required"),
  note,
});
export const cattleMoveSchema = z.object({
  date: day,
  fromPlaceId: z.string().min(1),
  toPlaceId: z.string().min(1),
  typeId: z.string().min(1),
  count: headCount,
  note,
});
export const cancelSchema = z.object({
  reason: z.string().trim().min(1, "reason_required").max(200),
});

// ---- Expenses

export const PAID_FROM = ["cash", "own", "bank", "upi"] as const;
const expenseFields = z.object({
  date: day,
  /** Money is always whole paise, never fractions of a rupee. */
  amountPaise: z.number().int().min(1, "amount_required").max(100_00_00_000, "amount_too_big"),
  categoryId: z.string().min(1, "category_required"),
  placeId: z.string().nullable(),
  teamId: z.string().nullable(),
  paidFrom: z.enum(PAID_FROM),
  /** The person who spent the money, when it is entered on their behalf. */
  spentBy: z.string().min(1),
  vendor: z.string().trim().max(80).nullable(),
  note: z.string().trim().max(300).nullable(),
  attachmentIds: z.array(z.string()).max(6),
});
export const expenseSchema = expenseFields.extend({
  placeId: z.string().nullable().default(null),
  teamId: z.string().nullable().default(null),
  spentBy: z.string().min(1).optional(),
  vendor: expenseFields.shape.vendor.default(null),
  note: expenseFields.shape.note.default(null),
  attachmentIds: expenseFields.shape.attachmentIds.default([]),
});
export const expensePatchSchema = expenseFields.partial();

export type PersonInput = z.input<typeof personSchema>;
export type PlaceInput = z.input<typeof placeSchema>;
export type TeamInput = z.input<typeof teamSchema>;
