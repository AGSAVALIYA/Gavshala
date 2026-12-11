import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { can, type Permission } from "../../shared/permissions";
import type { Honorific, Me, Named, Person, Place, Role, Team } from "../../shared/types";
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
    let text = i18n.exists(key)
      ? t(key, { minutes })
      : t("errors.server_error");
    if (e.code === "wrong_login" && typeof extra.triesLeft === "number") {
      text += ` ${t("errors.tries_left", { count: extra.triesLeft })}`;
    }
    return text;
  };
}
