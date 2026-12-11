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
}

export interface Team extends Named {
  leadPersonId: string | null;
  isActive: boolean;
  memberIds: string[];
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

export interface ApiErrorBody {
  error: string;
  /** Seconds until a locked login can be tried again. */
  retryAfter?: number;
}
