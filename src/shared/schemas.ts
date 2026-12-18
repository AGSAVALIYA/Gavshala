import { z } from "zod";
import { isDay } from "./dates";
import { crossesItself, INDIA, MAX_CORNERS, MAX_DRAWN_SQM, polygonSqm } from "./land";
import { normalizePhone } from "./phone";
import { isCycle } from "./slips";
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

const placeFields = z.object({
  nameGu: name,
  nameEn: name,
  isActive: z.boolean(),
  /** Map position; both or neither. */
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
});
export const placeSchema = placeFields.extend({
  isActive: z.boolean().default(true),
  lat: placeFields.shape.lat.default(null),
  lng: placeFields.shape.lng.default(null),
}).refine((p) => (p.lat === null) === (p.lng === null), "invalid_input");
export const placePatchSchema = placeFields.partial();

const teamFields = z.object({
  nameGu: name,
  nameEn: name,
  isActive: z.boolean(),
  leadPersonId: z.string().nullable(),
  /** Saved together with the mandal; the lead is always one of them. */
  memberIds: z.array(z.string()).max(1000).optional(),
});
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
  /** A duty at a program or event. Empty for the permanent responsibilities. */
  eventId: z.string().nullable(),
  helperIds: z.array(z.string()).max(60),
  note: z.string().trim().max(200).nullable(),
  isActive: z.boolean(),
});
export const dutySchema = dutyFields.extend({
  placeId: z.string().nullable().default(null),
  mainPersonId: z.string().nullable().default(null),
  backupPersonId: z.string().nullable().default(null),
  eventId: z.string().nullable().default(null),
  helperIds: dutyFields.shape.helperIds.default([]),
  note: dutyFields.shape.note.default(null),
  isActive: z.boolean().default(true),
});
export const dutyPatchSchema = dutyFields.partial();

// ---- Lists that admins can extend (cattle types, reasons, and later more)

export const LISTS = ["cattle_type", "cattle_in", "cattle_out", "expense_category", "donation_purpose", "asset_kind", "land_use"] as const;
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
  /** A photo of the animal, when that helps later (a newborn calf, an animal that died). */
  attachmentIds: z.array(z.string()).max(4).default([]),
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
  eventId: z.string().nullable(),
  paidFrom: z.enum(PAID_FROM),
  /** The person who spent the money, when it is entered on their behalf. */
  spentBy: z.string().min(1),
  vendor: z.string().trim().max(80).nullable(),
  note: z.string().trim().max(300).nullable(),
  attachmentIds: z.array(z.string()).max(6),
  /** Screenshot of the UPI or bank payment, apart from the bill. */
  payPhotoIds: z.array(z.string()).max(4),
});
export const expenseSchema = expenseFields.extend({
  placeId: z.string().nullable().default(null),
  teamId: z.string().nullable().default(null),
  eventId: z.string().nullable().default(null),
  spentBy: z.string().min(1).optional(),
  vendor: expenseFields.shape.vendor.default(null),
  note: expenseFields.shape.note.default(null),
  attachmentIds: expenseFields.shape.attachmentIds.default([]),
  payPhotoIds: expenseFields.shape.payPhotoIds.default([]),
});
export const expensePatchSchema = expenseFields.partial();

/** One payment that gives a member back what they spent from their own pocket, for one or more expenses. */
export const REFUND_MODES = ["cash", "upi", "bank"] as const;
export const reimbursementSchema = z.object({
  personId: z.string().min(1),
  expenseIds: z.array(z.string()).min(1, "expense_required").max(40),
  date: day,
  mode: z.enum(REFUND_MODES, "pay_mode_required"),
  note: z.string().trim().max(200).nullable().default(null),
  attachmentIds: z.array(z.string()).max(4).default([]),
});

// ---- Slip books, donations and cash handed over

const amountPaise = z.number().int().min(1, "amount_required").max(100_00_00_000, "amount_too_big");
const slipNo = z.number().int().min(1).max(9_999_999);
const short = (max: number) => z.string().trim().max(max).nullable();

const bookFields = z.object({
  bookNo: z.string().trim().min(1, "book_no_required").max(20),
  fromNo: slipNo,
  toNo: slipNo,
  /** The book year, like "2026-27". */
  cycle: z.string().refine(isCycle, "bad_cycle"),
  eventId: z.string().nullable(),
  note: short(200),
});
const validRange = (v: { fromNo?: number; toNo?: number }) =>
  v.fromNo === undefined || v.toNo === undefined || (v.toNo >= v.fromNo && v.toNo - v.fromNo < 500);
export const bookSchema = bookFields
  .extend({ note: bookFields.shape.note.default(null), eventId: z.string().nullable().default(null) })
  .refine(validRange, "bad_slip_range");
export const bookPatchSchema = bookFields.partial().refine(validRange, "bad_slip_range");
export const bookGiveSchema = z.object({ personId: z.string().min(1, "person_required"), date: day });

export const PAY_MODES = ["cash", "upi", "cheque", "bank", "card"] as const;
const pan = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "invalid_pan")
  .nullable();
const donationFields = z.object({
  date: day,
  amountPaise,
  donorName: short(80),
  village: short(60),
  phone: optionalPhone,
  /** Needed only when the donor wants an 80G receipt. */
  pan,
  purposeId: z.string().nullable(),
  mode: z.enum(PAY_MODES),
  /** UPI, cheque or bank reference number. */
  reference: short(60),
  eventId: z.string().nullable(),
  note: short(300),
  attachmentIds: z.array(z.string()).max(6),
  /** Screenshot of the UPI payment or a photo of the cheque, apart from the slip itself. */
  payPhotoIds: z.array(z.string()).max(4),
});
export const donationSchema = donationFields.extend({
  /** With a book, the slip number is needed too. Without one it is a direct donation. */
  bookId: z.string().nullable().default(null),
  slipNo: slipNo.nullable().default(null),
  donorName: donationFields.shape.donorName.default(null),
  village: donationFields.shape.village.default(null),
  pan: pan.default(null),
  purposeId: z.string().nullable().default(null),
  reference: donationFields.shape.reference.default(null),
  eventId: z.string().nullable().default(null),
  note: donationFields.shape.note.default(null),
  attachmentIds: donationFields.shape.attachmentIds.default([]),
  payPhotoIds: donationFields.shape.payPhotoIds.default([]),
});
export const donationPatchSchema = donationFields.partial();
/** A torn or spoiled paper slip: the number is used up, no money came. */
export const spoiledSlipSchema = z.object({
  bookId: z.string().min(1),
  slipNo,
  reason: z.string().trim().min(1, "reason_required").max(200),
  attachmentIds: z.array(z.string()).max(6).default([]),
});

export const HANDOVER_TO = ["treasurer", "bank"] as const;
export const handoverSchema = z.object({
  date: day,
  amountPaise,
  to: z.enum(HANDOVER_TO),
  note: short(200).default(null),
  attachmentIds: z.array(z.string()).max(6).default([]),
});

// ---- Programs and big events

const eventFields = z.object({
  name,
  /** The mandal whose program it is; empty for an event of the whole Gavshala. */
  teamId: z.string().nullable(),
  fromDate: day,
  toDate: day,
  venue: short(80),
  host: short(80),
  leadPersonId: z.string().nullable(),
  note: short(300),
});
const validDates = (v: { fromDate?: string; toDate?: string }) => !v.fromDate || !v.toDate || v.toDate >= v.fromDate;
export const eventSchema = eventFields
  .extend({
    teamId: z.string().nullable().default(null),
    venue: eventFields.shape.venue.default(null),
    host: eventFields.shape.host.default(null),
    leadPersonId: z.string().nullable().default(null),
    note: eventFields.shape.note.default(null),
  })
  .refine(validDates, "bad_dates");
export const eventPatchSchema = eventFields.partial().refine(validDates, "bad_dates");

const pledgeAmount = z.number().int().min(0).max(100_00_00_000, "amount_too_big");
const pledgeFields = z.object({
  kind: z.enum(["money", "item"]),
  donorName: z.string().trim().min(1, "name_required").max(80),
  village: short(60),
  phone: optionalPhone,
  item: short(80),
  quantity: short(40),
  amountPaise: pledgeAmount,
  receivedPaise: pledgeAmount,
  note: short(200),
});
export const pledgeSchema = pledgeFields.extend({
  village: pledgeFields.shape.village.default(null),
  item: pledgeFields.shape.item.default(null),
  quantity: pledgeFields.shape.quantity.default(null),
  amountPaise: pledgeAmount.default(0),
  receivedPaise: pledgeAmount.default(0),
  note: pledgeFields.shape.note.default(null),
});
export const pledgePatchSchema = pledgeFields.omit({ kind: true }).partial();

// ---- Bank accounts, fixed deposits and things owned

const balance = z.number().int().min(-100_00_00_00_000).max(100_00_00_00_000);
const optionalDay = day.nullable();
const accountFields = z.object({
  name,
  bankName: name,
  branch: short(60),
  accountNo: short(30),
  kind: z.enum(["savings", "current", "other"]),
  note: short(200),
  isActive: z.boolean(),
});
export const accountSchema = accountFields.extend({
  branch: accountFields.shape.branch.default(null),
  accountNo: accountFields.shape.accountNo.default(null),
  kind: accountFields.shape.kind.default("savings"),
  note: accountFields.shape.note.default(null),
  isActive: z.boolean().default(true),
});
export const accountPatchSchema = accountFields.partial();
export const balanceSchema = z.object({ balancePaise: balance, balanceOn: day });

const depositFields = z.object({
  bankName: name,
  fdNo: short(40),
  principalPaise: amountPaise,
  rateBp: z.number().int().min(0).max(5000).nullable(),
  startDate: day,
  maturityDate: day,
  maturityPaise: amountPaise.nullable(),
  note: short(200),
  attachmentIds: z.array(z.string()).max(6),
});
const validTerm = (v: { startDate?: string; maturityDate?: string }) =>
  !v.startDate || !v.maturityDate || v.maturityDate > v.startDate;
/** What comes back at maturity is never less than what was put in. */
const validMaturity = (v: { principalPaise?: number; maturityPaise?: number | null }) =>
  !v.principalPaise || !v.maturityPaise || v.maturityPaise >= v.principalPaise;
export const depositSchema = depositFields
  .extend({
    fdNo: depositFields.shape.fdNo.default(null),
    rateBp: depositFields.shape.rateBp.default(null),
    maturityPaise: amountPaise.nullable().default(null),
    note: depositFields.shape.note.default(null),
    attachmentIds: depositFields.shape.attachmentIds.default([]),
  })
  .refine(validTerm, "bad_dates")
  .refine(validMaturity, "maturity_below_principal");
export const depositPatchSchema = depositFields
  .partial()
  .refine(validTerm, "bad_dates")
  .refine(validMaturity, "maturity_below_principal");
/** When the bank renewed the FD, the new one starts on the day the old one closed, at the same bank. */
const renewal = z
  .object({
    fdNo: depositFields.shape.fdNo.default(null),
    principalPaise: amountPaise,
    rateBp: depositFields.shape.rateBp.default(null),
    maturityDate: day,
    maturityPaise: amountPaise.nullable().default(null),
  })
  .refine(validMaturity, "maturity_below_principal");
export const depositCloseSchema = z.object({ closedOn: day, closedPaise: amountPaise, renew: renewal.nullable().default(null) });

const assetFields = z.object({
  name,
  kindId: z.string().nullable(),
  placeId: z.string().nullable(),
  teamId: z.string().nullable(),
  withPersonId: z.string().nullable(),
  quantity: z.number().int().min(1).max(100_000),
  boughtOn: optionalDay,
  costPaise: amountPaise.nullable(),
  condition: z.enum(["good", "repair", "unusable"]),
  note: short(200),
  isActive: z.boolean(),
});
export const assetSchema = assetFields.extend({
  kindId: z.string().nullable().default(null),
  placeId: z.string().nullable().default(null),
  teamId: z.string().nullable().default(null),
  withPersonId: z.string().nullable().default(null),
  quantity: assetFields.shape.quantity.default(1),
  boughtOn: optionalDay.default(null),
  costPaise: amountPaise.nullable().default(null),
  condition: assetFields.shape.condition.default("good"),
  note: assetFields.shape.note.default(null),
  isActive: z.boolean().default(true),
});
export const assetPatchSchema = assetFields.partial();

// ---- Land

export const AREA_UNITS = ["vigha", "guntha", "acre", "sqm"] as const;
export const OWNERSHIPS = ["owned", "leased", "donated"] as const;
/** Hundredths of a unit, so 12.5 vigha is 1250. */
const area = z.number().int().min(1, "area_required").max(100_000_000);
const landUse = z.object({
  useId: z.string().min(1),
  areaValue: area,
  areaUnit: z.enum(AREA_UNITS),
  note: z.string().trim().max(120).nullable().default(null),
});
/**
 * The boundary drawn on the map: corners in order, as [latitude, longitude]. It must be a real
 * shape (three corners or more, not crossing itself) inside India and not absurdly big.
 */
export const boundarySchema = z
  .array(
    z.tuple([
      z.number().min(INDIA.minLat, "boundary_outside").max(INDIA.maxLat, "boundary_outside"),
      z.number().min(INDIA.minLng, "boundary_outside").max(INDIA.maxLng, "boundary_outside"),
    ]),
  )
  .min(3, "boundary_too_few")
  .max(MAX_CORNERS, "boundary_too_many")
  .refine((c) => !crossesItself(c), "boundary_crosses")
  // Corners in one straight line enclose nothing.
  .refine((c) => polygonSqm(c) >= 1, "boundary_too_small")
  .refine((c) => polygonSqm(c) <= MAX_DRAWN_SQM, "boundary_too_big");
const landFields = z.object({
  placeId: z.string().min(1, "place_required"),
  name,
  surveyNo: short(40),
  village: short(60),
  areaValue: area,
  areaUnit: z.enum(AREA_UNITS),
  ownership: z.enum(OWNERSHIPS),
  fromWhom: short(80),
  note: short(300),
  uses: z.array(landUse).max(12),
  isActive: z.boolean(),
  /** Photos of the papers (7/12, 8-A, lease or gift deed). */
  attachmentIds: z.array(z.string()).max(8),
  /** Empty until someone draws it. */
  boundary: boundarySchema.nullable(),
});
export const landSchema = landFields.extend({
  surveyNo: landFields.shape.surveyNo.default(null),
  village: landFields.shape.village.default(null),
  ownership: landFields.shape.ownership.default("owned"),
  fromWhom: landFields.shape.fromWhom.default(null),
  note: landFields.shape.note.default(null),
  uses: landFields.shape.uses.default([]),
  isActive: z.boolean().default(true),
  attachmentIds: landFields.shape.attachmentIds.default([]),
  boundary: landFields.shape.boundary.default(null),
});
export const landPatchSchema = landFields.partial();

// ---- Government aid claims

export const aidClaimSchema = z
  .object({
    placeId: z.string().nullable().default(null),
    fromDate: day,
    toDate: day,
    appliedOn: day,
    applicationNo: short(40).default(null),
    note: short(200).default(null),
  })
  .refine((v) => v.fromDate <= v.toDate, "bad_dates");
export const aidReceiveSchema = z.object({ receivedPaise: amountPaise, receivedOn: day });

// ---- Bank statement upload

const statementRow = z.object({
  date: day,
  description: z.string().max(200),
  refNo: z.string().max(60).nullable(),
  debitPaise: z.number().int().min(0).max(100_00_00_00_000),
  creditPaise: z.number().int().min(0).max(100_00_00_00_000),
  balancePaise: balance.nullable(),
  /** Its number among rows that look exactly alike in the same file: 1, 2, 3… */
  twin: z.number().int().min(1).max(10_000),
});
export const statementImportSchema = z.object({
  fileName: z.string().trim().max(120).nullable().default(null),
  /** Oldest first. A long statement is sent in several parts with the same importId. */
  rows: z.array(statementRow).min(1).max(500),
  importId: z.string().nullable().default(null),
  /** Only count what is new; store nothing. */
  dryRun: z.boolean().default(false),
});

// ---- Staff pay

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "invalid_date");
export const SALARY_KINDS = ["salary", "advance", "bonus"] as const;
export const SALARY_MODES = ["cash", "bank", "upi"] as const;
const staffPayFields = z.object({
  monthlyPaise: amountPaise,
  startDate: day,
  /** For a change of pay: the first month the new amount counts for. Empty means this month. */
  fromMonth: month.nullable(),
  /** The last day worked, once the person has left. */
  leftOn: day.nullable(),
  note: short(200),
});
export const staffPaySchema = staffPayFields
  .extend({
    fromMonth: staffPayFields.shape.fromMonth.default(null),
    leftOn: staffPayFields.shape.leftOn.default(null),
    note: staffPayFields.shape.note.default(null),
  })
  .refine((v) => !v.leftOn || v.leftOn >= v.startDate, "bad_dates");
export const salaryPaymentSchema = z.object({
  personId: z.string().min(1),
  month,
  kind: z.enum(SALARY_KINDS).default("salary"),
  amountPaise,
  paidOn: day,
  mode: z.enum(SALARY_MODES, "mode_required"),
  note: short(200).default(null),
});

export type PersonInput = z.input<typeof personSchema>;
export type PlaceInput = z.input<typeof placeSchema>;
export type TeamInput = z.input<typeof teamSchema>;
