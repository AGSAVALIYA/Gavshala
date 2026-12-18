/** Shapes the server sends to the screens. */

export type Lang = "gu" | "en";
export type Honorific = "bhai" | "ben" | null;
export type PersonKind = "trustee" | "volunteer" | "staff" | "doctor" | "other";

export interface Named {
  id: string;
  nameGu: string;
  nameEn: string;
}

export interface Me {
  userId: string;
  personId: string;
  name: string;
  honorific: Honorific;
  phone: string;
  hidePhone: boolean;
  lang: Lang;
  mustChangePin: boolean;
  roles: Named[];
  permissions: string[];
}

export interface PersonLogin {
  userId: string;
  isActive: boolean;
  lastLoginAt: number | null;
  roleIds: string[];
}

export interface Person {
  id: string;
  name: string;
  honorific: Honorific;
  /** null when the person has no number, or has hidden it from you. */
  phone: string | null;
  phoneHidden: boolean;
  hidePhone: boolean;
  kind: PersonKind;
  designation: string | null;
  placeId: string | null;
  reportsTo: string | null;
  isActive: boolean;
  teamIds: string[];
  hasLogin: boolean;
  /** Only sent to people who may manage logins. */
  login?: PersonLogin | null;
}

export interface Place extends Named {
  isActive: boolean;
  /** Map position, when someone has set it. */
  lat: number | null;
  lng: number | null;
}

export type AreaUnit = "vigha" | "guntha" | "acre" | "sqm";

/** One use of part of a piece of land: cow shed, fodder crop, godown and so on. */
export interface LandUse {
  useId: string;
  /** Hundredths of a unit. */
  areaValue: number;
  areaUnit: AreaUnit;
  note: string | null;
}

export interface LandParcel {
  id: string;
  placeId: string;
  name: string;
  surveyNo: string | null;
  village: string | null;
  areaValue: number;
  areaUnit: AreaUnit;
  ownership: "owned" | "leased" | "donated";
  fromWhom: string | null;
  note: string | null;
  uses: LandUse[];
  isActive: boolean;
  /** Photos of the papers. Empty for members who may not see them; `paperCount` still says how many there are. */
  attachmentIds: string[];
  paperCount: number;
  /** The boundary drawn on the map, corner by corner as [latitude, longitude]; null until drawn. */
  boundary: [number, number][] | null;
}

/** One application for the per-animal government aid. */
export interface AidClaim {
  id: string;
  placeId: string | null;
  fromDate: string;
  toDate: string;
  animalDays: number;
  ratePaise: number;
  expectedPaise: number;
  appliedOn: string;
  applicationNo: string | null;
  status: "applied" | "received" | "rejected";
  receivedPaise: number | null;
  receivedOn: string | null;
  rejectReason: string | null;
  note: string | null;
}

export interface Team extends Named {
  leadPersonId: string | null;
  isActive: boolean;
  memberIds: string[];
}

/** One responsibility: what, where, who, and who steps in. */
export interface Duty {
  id: string;
  name: string;
  placeId: string | null;
  mainPersonId: string | null;
  backupPersonId: string | null;
  /** Set for a duty at a program or event. */
  eventId: string | null;
  helperIds: string[];
  note: string | null;
  isActive: boolean;
}

export interface Role extends Named {
  key: string | null;
  isSystem: boolean;
  permissions: string[];
}

export interface AuditEntry {
  id: string;
  at: number;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  /** For entries about a login: the person that login belongs to. */
  aboutPersonId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export type ListName = "cattle_type" | "cattle_in" | "cattle_out" | "expense_category" | "donation_purpose" | "asset_kind" | "land_use";

/** One line of a list that admins can extend, such as a cattle type or a reason. */
export interface ListItem extends Named {
  list: ListName;
  /** Set on built-in items the app relies on; these cannot be switched off. */
  key: string | null;
  aid: boolean;
  isActive: boolean;
}

export interface Settings {
  aidRatePaise: number;
  aidMaxAnimals: number;
  expenseTrusteeAbovePaise: number;
}

/** One line of the cattle register: animals that came (+1) or left (-1). */
export interface CattleEntry {
  id: string;
  date: string;
  placeId: string;
  typeId: string;
  sign: 1 | -1;
  count: number;
  reasonId: string;
  note: string | null;
  /** Set on both halves of a move between two places. */
  transferId: string | null;
  /** For a move: the place at the other end (where they went to, or came from). */
  otherPlaceId: string | null;
  /** For a move: the other half of it. Its history is kept on the "left" half. */
  otherEntryId: string | null;
  createdAt: number;
  byPersonId: string | null;
  cancelledAt: number | null;
  cancelledByPersonId: string | null;
  cancelReason: string | null;
  /** Whether the person asking may cancel this entry. */
  canCancel: boolean;
  /** Photos added with the entry. */
  attachmentIds: string[];
}

export interface CattleSummary {
  date: string;
  rows: { placeId: string; typeId: string; count: number }[];
}

export interface CattleDaily {
  from: string;
  to: string;
  /** Per day and type: count at the start, came, left, and `counts` at the end of the day. */
  days: {
    date: string;
    opening: Record<string, number>;
    in: Record<string, number>;
    out: Record<string, number>;
    counts: Record<string, number>;
  }[];
  /** What these days would bring as government aid, worked out exactly as a claim is. */
  aid: { animalDays: number; ratePaise: number; maxAnimals: number; expectedPaise: number; aidedTypeIds: string[] };
}

export type PaidFrom = "cash" | "own" | "bank" | "upi";
/** open = saved but not yet checked by the treasurer or a manager. */
export type ExpenseStatus = "open" | "checked" | "rejected";

export interface Expense {
  id: string;
  date: string;
  amountPaise: number;
  categoryId: string;
  /** Where it belongs: a place, a mandal, or neither for the trust in general. */
  placeId: string | null;
  teamId: string | null;
  eventId: string | null;
  paidFrom: PaidFrom;
  spentBy: string;
  vendor: string | null;
  note: string | null;
  status: ExpenseStatus;
  checkedAt: number | null;
  checkedByPersonId: string | null;
  rejectReason: string | null;
  createdAt: number;
  createdByPersonId: string | null;
  /** Bill photos. Each is shown from /api/files/<id>. */
  attachmentIds: string[];
  /** Screenshots of the UPI or bank payment. */
  payPhotoIds: string[];
  /** Set once own-pocket money was given back; points at the payment that did it. */
  reimbursementId: string | null;
  canEdit: boolean;
  canCheck: boolean;
  canReject: boolean;
}

/** stock = not given to anyone yet. archived = closed for the year, read only. */
export type BookStatus = "stock" | "issued" | "returned" | "archived";

export interface SlipBook {
  id: string;
  bookNo: string;
  fromNo: number;
  toNo: number;
  cycle: string;
  /** Who has the book now, or had it last. */
  holderId: string | null;
  givenOn: string | null;
  eventId: string | null;
  status: BookStatus;
  note: string | null;
  /** Slips with a donation, slips marked spoiled or cancelled, and the money on the filled ones. */
  filled: number;
  cancelled: number;
  amountPaise: number;
  /** The person asking may write slips in this book. */
  canFill: boolean;
}

export type PayMode = "cash" | "upi" | "cheque" | "bank" | "card";

/** One donation. With bookId and slipNo it is a paper slip; without, a direct donation. */
export interface Donation {
  id: string;
  bookId: string | null;
  /** The book's own number, so a slip can be named even by someone who cannot open the book. */
  bookNo: string | null;
  slipNo: number | null;
  date: string;
  amountPaise: number;
  donorName: string | null;
  village: string | null;
  phone: string | null;
  pan: string | null;
  purposeId: string | null;
  mode: PayMode;
  reference: string | null;
  collectedBy: string;
  eventId: string | null;
  note: string | null;
  status: "ok" | "cancelled";
  cancelReason: string | null;
  createdAt: number;
  attachmentIds: string[];
  /** Screenshot of the UPI payment or a photo of the cheque. */
  payPhotoIds: string[];
  canEdit: boolean;
  canCancel: boolean;
}

/** Cash from donations that one person collected and has not yet handed over. */
export interface CashRow {
  personId: string;
  collectedPaise: number;
  /** Handed over and confirmed by the treasurer. */
  confirmedPaise: number;
  /** Handed over, waiting for the treasurer to confirm. */
  waitingPaise: number;
}

export interface Handover {
  id: string;
  date: string;
  personId: string;
  amountPaise: number;
  to: "treasurer" | "bank";
  status: "open" | "confirmed" | "rejected";
  decidedAt: number | null;
  decidedByPersonId: string | null;
  rejectReason: string | null;
  note: string | null;
  createdAt: number;
  attachmentIds: string[];
  canDecide: boolean;
}

/** A dhun program of one mandal (teamId set) or a big event of the whole Gavshala. */
export interface GsEvent {
  id: string;
  name: string;
  teamId: string | null;
  fromDate: string;
  toDate: string;
  venue: string | null;
  host: string | null;
  leadPersonId: string | null;
  note: string | null;
  status: "open" | "closed";
  /** Money in and out so far, in paise. */
  inPaise: number;
  outPaise: number;
  canManage: boolean;
}

/** One page of the list of events, newest first; `next` asks for the page after it (null at the end). */
export interface EventPage {
  items: GsEvent[];
  next: number | null;
}

/** The event's account: money in and out added up, for everyone to see. */
export interface EventAccount {
  inByMode: [PayMode, number][];
  /** Purpose id (or null when not written) and the amount. */
  inByPurpose: [string | null, number][];
  /** Expense kind id and the amount. */
  outByCategory: [string, number][];
  donationCount: number;
  expenseCount: number;
}

export interface Pledge {
  id: string;
  eventId: string;
  kind: "money" | "item";
  donorName: string;
  village: string | null;
  phone: string | null;
  item: string | null;
  quantity: string | null;
  amountPaise: number;
  receivedPaise: number;
  note: string | null;
  status: "ok" | "cancelled";
  cancelReason: string | null;
}

export interface BankAccount {
  id: string;
  name: string;
  bankName: string;
  branch: string | null;
  accountNo: string | null;
  kind: "savings" | "current" | "other";
  balancePaise: number;
  /** The day the balance was true. */
  balanceOn: string | null;
  note: string | null;
  isActive: boolean;
}

export interface FixedDeposit {
  id: string;
  bankName: string;
  fdNo: string | null;
  principalPaise: number;
  /** Yearly interest in hundredths of a percent: 7.25% is 725. */
  rateBp: number | null;
  startDate: string;
  maturityDate: string;
  maturityPaise: number | null;
  note: string | null;
  status: "active" | "closed";
  closedOn: string | null;
  closedPaise: number | null;
  attachmentIds: string[];
  /** The FD this one was renewed from, and the one it was renewed into. */
  renewedFrom: string | null;
  renewedInto: string | null;
}

export interface Asset {
  id: string;
  name: string;
  kindId: string | null;
  placeId: string | null;
  teamId: string | null;
  withPersonId: string | null;
  quantity: number;
  boughtOn: string | null;
  costPaise: number | null;
  condition: "good" | "repair" | "unusable";
  note: string | null;
  isActive: boolean;
  /** Whether the person asking may change it: "assets.manage", or the lead of the mandal it belongs to. */
  canManage: boolean;
}

/** One payment giving a member back what they spent from their own pocket. */
export interface Reimbursement {
  id: string;
  personId: string;
  date: string;
  amountPaise: number;
  mode: "cash" | "upi" | "bank";
  note: string | null;
  status: "ok" | "cancelled";
  cancelReason: string | null;
  paidByPersonId: string | null;
  expenseIds: string[];
  /** Screenshot of the transfer, or a signed note for cash. */
  attachmentIds: string[];
}

/** Own-pocket money one member is still owed. */
export interface PaybackRow {
  personId: string;
  /** Checked expenses: ready to be paid back. */
  readyPaise: number;
  readyCount: number;
  /** Not checked yet: cannot be paid back until someone checks them. */
  waitingPaise: number;
}

export interface BankTxn {
  id: string;
  date: string;
  description: string;
  refNo: string | null;
  debitPaise: number;
  creditPaise: number;
  balancePaise: number | null;
}

/** One upload of a statement file. */
export interface BankImport {
  id: string;
  fileName: string | null;
  fromDate: string;
  toDate: string;
  rowCount: number;
  addedCount: number;
  at: number;
}

export interface ImportResult {
  importId: string | null;
  added: number;
  duplicates: number;
}

/** A pay amount and the first month it counts for. */
export interface PayRate {
  from: string;
  monthlyPaise: number;
}

export interface StaffPay {
  personId: string;
  /** The latest pay (see `rates` for the pay of a given month). */
  monthlyPaise: number;
  startDate: string;
  /** Every pay change, oldest first. */
  rates: PayRate[];
  /** The last day worked, once the person has left. */
  leftOn: string | null;
  note: string | null;
  /** False once the person has left. */
  isActive: boolean;
}

export interface SalaryPayment {
  id: string;
  personId: string;
  /** "2026-12": the month this money is for. */
  month: string;
  kind: "salary" | "advance" | "bonus";
  amountPaise: number;
  paidOn: string;
  mode: "cash" | "bank" | "upi";
  note: string | null;
  status: "ok" | "cancelled";
  cancelReason: string | null;
}

export interface ApiErrorBody {
  error: string;
  /** Seconds until a locked login can be tried again. */
  retryAfter?: number;
}
