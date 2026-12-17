import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { can, type Permission } from "../../shared/permissions";
import { addDays, todayIST } from "../../shared/dates";
import type {
  AidClaim,
  Asset,
  BankAccount,
  BankImport,
  BankTxn,
  CattleEntry,
  CashRow,
  CattleSummary,
  Donation,
  Duty,
  EventAccount,
  Expense,
  FixedDeposit,
  GsEvent,
  Handover,
  Honorific,
  LandParcel,
  ListItem,
  ListName,
  Me,
  Named,
  PaybackRow,
  Person,
  Place,
  Pledge,
  Reimbursement,
  Role,
  SalaryPayment,
  Settings,
  SlipBook,
  StaffPay,
  Team,
} from "../../shared/types";
import { api, ApiError } from "./api";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<Me>("/auth/me");
      } catch (e) {
        // Not being logged in is a normal answer here, not a failure.
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

/** Logs out on the server if it can be reached, and always forgets everything on this phone. */
export async function logOut(qc: QueryClient) {
  try {
    await api.post("/auth/logout");
  } catch {
    // No network or the session is already gone: the phone is logged out all the same.
  }
  sessionStorage.removeItem("gs_expired");
  qc.clear();
  window.location.assign("/login");
}

export function useCan(permission: Permission): boolean {
  const { data } = useMe();
  return data ? can(data.permissions, permission) : false;
}

export const usePeople = () =>
  useQuery({ queryKey: ["people"], queryFn: () => api.get<Person[]>("/people") });
export const useTeams = () =>
  useQuery({ queryKey: ["teams"], queryFn: () => api.get<Team[]>("/teams") });
export const usePlaces = () =>
  useQuery({ queryKey: ["places"], queryFn: () => api.get<Place[]>("/places") });
export const useRoles = () =>
  useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/roles") });

export const useDuties = () =>
  useQuery({ queryKey: ["duties"], queryFn: () => api.get<Duty[]>("/duties") });

export const useLists = () =>
  useQuery({ queryKey: ["lists"], queryFn: () => api.get<ListItem[]>("/lists"), staleTime: 60_000 });
/** The items of one list that can be chosen today. */
export function useItems(list: ListName): ListItem[] {
  const { data } = useLists();
  return (data ?? []).filter((i) => i.list === list && i.isActive);
}
export const useSettings = () =>
  useQuery({ queryKey: ["settings"], queryFn: () => api.get<Settings>("/settings") });

export const useCattleSummary = () =>
  useQuery({ queryKey: ["cattle", "summary"], queryFn: () => api.get<CattleSummary>("/cattle/summary") });
export const useCattleEntries = (limit: number) =>
  useQuery({
    queryKey: ["cattle", "entries", limit],
    queryFn: () => api.get<CattleEntry[]>(`/cattle/entries?limit=${limit}`),
  });

export const useExpenses = (month: string, scope: "mine" | "all") =>
  useQuery({
    queryKey: ["expenses", month, scope],
    queryFn: () => api.get<Expense[]>(`/expenses?month=${month}&scope=${scope}`),
  });

export const usePayback = () =>
  useQuery({
    queryKey: ["expenses", "payback"],
    queryFn: () => api.get<{ rows: PaybackRow[]; reimbursements: Reimbursement[] }>("/payback"),
  });
export const usePaybackOf = (personId: string) =>
  useQuery({
    queryKey: ["expenses", "payback", personId],
    queryFn: () => api.get<Expense[]>(`/payback/${personId}`),
    enabled: !!personId,
  });

export const useLand = () => useQuery({ queryKey: ["land"], queryFn: () => api.get<LandParcel[]>("/land") });
export const useAid = () => useQuery({ queryKey: ["aid"], queryFn: () => api.get<AidClaim[]>("/aid") });

export const useBooks = () =>
  useQuery({ queryKey: ["slips", "books"], queryFn: () => api.get<SlipBook[]>("/slips/books") });
export const useBook = (id: string | null) =>
  useQuery({
    queryKey: ["slips", "book", id],
    queryFn: () => api.get<{ book: SlipBook; slips: Donation[] }>(`/slips/books/${id}`),
    enabled: !!id,
  });
export const useDonations = (month: string, scope: "mine" | "all") =>
  useQuery({
    queryKey: ["slips", "donations", month, scope],
    queryFn: () => api.get<Donation[]>(`/donations?month=${month}&scope=${scope}`),
  });
export const useCash = () =>
  useQuery({
    queryKey: ["slips", "cash"],
    queryFn: () => api.get<{ rows: CashRow[]; handovers: Handover[] }>("/cash"),
  });

export const useEvents = () =>
  useQuery({ queryKey: ["events"], queryFn: () => api.get<GsEvent[]>("/events") });
export const useEventAccount = (id: string) =>
  useQuery({ queryKey: ["events", "account", id], queryFn: () => api.get<EventAccount>(`/events/${id}/account`) });
export const usePledges = (id: string) =>
  useQuery({ queryKey: ["events", "pledges", id], queryFn: () => api.get<Pledge[]>(`/events/${id}/pledges`) });

export const useFinance = (enabled = true) =>
  useQuery({
    queryKey: ["finance"],
    queryFn: () => api.get<{ accounts: BankAccount[]; deposits: FixedDeposit[] }>("/finance"),
    enabled,
  });
export const useTxns = (accountId: string, month: string) =>
  useQuery({
    queryKey: ["finance", "txns", accountId, month],
    queryFn: () =>
      api.get<{ txns: BankTxn[]; uploads: BankImport[]; first: string | null; last: string | null; count: number }>(
        `/finance/accounts/${accountId}/txns?month=${month}`,
      ),
  });
export const useSalary = () =>
  useQuery({
    queryKey: ["salary"],
    queryFn: () => api.get<{ staff: StaffPay[]; payments: SalaryPayment[] }>("/salary"),
  });
export const useAssets = () =>
  useQuery({ queryKey: ["assets"], queryFn: () => api.get<Asset[]>("/assets") });

/** Writes a stored day ("2026-12-11") the way people say it. */
export function useDayText() {
  const { t, i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return (day: string, plain = false): string => {
    if (!plain) {
      const today = todayIST();
      if (day === today) return t("common.today");
      if (day === addDays(today, -1)) return t("common.yesterday");
    }
    return format.format(new Date(`${day}T00:00:00Z`));
  };
}

/** Picks the Gujarati or English name of a place, team or role. */
export function useLabel() {
  const { i18n } = useTranslation();
  return (item: Named | undefined | null) =>
    item ? (i18n.language === "en" ? item.nameEn : item.nameGu) : "";
}

const GUJARATI = /[઀-૿]/;

/** "રમેશ" + bhai → "રમેશભાઈ"; "Ramesh" + bhai → "Rameshbhai". */
export function fullName(name: string, honorific: Honorific): string {
  if (!honorific) return name;
  const gu = GUJARATI.test(name);
  const suffix = honorific === "bhai" ? (gu ? "ભાઈ" : "bhai") : gu ? "બેન" : "ben";
  return `${name}${suffix}`;
}

/** Explains an error in the user's language. */
export function useErrorText() {
  const { t, i18n } = useTranslation();
  return (e: unknown): string => {
    if (!(e instanceof ApiError)) return t("errors.server_error");
    const key = `errors.${e.code}`;
    const extra = e.body as unknown as Record<string, unknown>;
    const minutes = extra.retryAfter ? Math.ceil(Number(extra.retryAfter) / 60) : undefined;
    let text = i18n.exists(key) ? t(key, { ...extra, minutes }) : t("errors.server_error");
    if ((e.code === "wrong_login" || e.code === "wrong_current_pin") && typeof extra.triesLeft === "number") {
      text += ` ${t("errors.tries_left", { count: extra.triesLeft })}`;
    }
    return text;
  };
}
