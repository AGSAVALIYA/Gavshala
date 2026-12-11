import { z } from "zod";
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

export type PersonInput = z.input<typeof personSchema>;
export type PlaceInput = z.input<typeof placeSchema>;
export type TeamInput = z.input<typeof teamSchema>;
