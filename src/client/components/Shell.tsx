import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RotateCw, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router";
import { fullName, useMe } from "../lib/data";
import { HOME, useModules, type Module } from "../lib/modules";
import { Avatar, failedToLoad, useLoadFailed } from "./ui";

/**
 * When something on the screen could not be fetched, the screen would otherwise look empty ("no members yet").
 * This says plainly that it did not come, and offers to try again.
 */
function LoadFailed() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const failed = useLoadFailed();
  if (!failed) return null;
  return (
    <div role="alert" className="mb-4 flex flex-col gap-3 rounded-2xl border-2 border-bad/40 bg-bad/10 p-4 sm:flex-row sm:items-center">
      <p className="flex flex-1 items-start gap-2 font-medium text-bad">
        <WifiOff className="mt-0.5 size-5 shrink-0" aria-hidden />
        {t("common.loadFailed")}
      </p>
      <button
        type="button"
        onClick={() => void qc.refetchQueries({ predicate: failedToLoad })}
        className="pressable flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-4 font-semibold"
      >
        <RotateCw className="size-5" aria-hidden />
        {t("common.retry")}
      </button>
    </div>
  );
}

/** On a computer screen: every part of the app down the left side, one click away. */
function SideNav() {
  const { t } = useTranslation();
  const me = useMe();
  const modules = useModules();
  const { pathname } = useLocation();
  const user = me.data;
  if (!user || user.mustChangePin) return null;
  const isOpen = (m: Module) => (m.to === "/" ? pathname === "/" : pathname === m.to || pathname.startsWith(`${m.to}/`));
  return (
    <nav
      aria-label={t("common.menu")}
      className="fixed inset-y-0 left-0 z-20 hidden w-72 flex-col border-r border-line bg-card print:hidden lg:flex"
    >
      <Link to="/" className="block shrink-0">
        <span className="flex min-h-16 items-center gap-3 bg-brand px-4 text-white">
          <img src="/icon.svg" alt="" className="size-11 rounded-full bg-paper" />
          <span className="leading-tight">
            <span className="block text-2xl font-bold">{t("app.name")}</span>
            <span className="block text-sm opacity-90">{t("app.org")}</span>
          </span>
        </span>
        <span className="toran block" aria-hidden />
      </Link>
      <ul className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {[HOME, ...modules].map((m) => (
          <li key={m.key}>
            <Link
              to={m.to}
              aria-current={isOpen(m) ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-2xl px-2.5 py-1 text-lg font-semibold ${
                isOpen(m) ? "bg-saffron/25" : "hover:bg-paper"
              }`}
            >
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-white ${m.color.split(" ")[0]}`}>
                <m.Icon className="size-5" aria-hidden />
              </span>
              {t(`tiles.${m.key}`)}
            </Link>
          </li>
        ))}
      </ul>
      <Link
        to="/me"
        aria-current={pathname === "/me" ? "page" : undefined}
        className={`flex shrink-0 items-center gap-3 border-t border-line px-4 py-3 ${pathname === "/me" ? "bg-saffron/25" : "hover:bg-paper"}`}
      >
        <Avatar name={user.name} id={user.personId} />
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-lg font-semibold">{fullName(user.name, user.honorific)}</span>
          <span className="block text-sm text-ink-soft">{t("me.title")}</span>
        </span>
      </Link>
    </nav>
  );
}

/** The frame around every screen: red header, toran, then the content. */
export function Shell({
  title,
  back,
  right,
  side,
  wide,
  children,
}: {
  title: ReactNode;
  /** Where the back arrow goes. Leave out on the home screen. */
  back?: string | true;
  right?: ReactNode;
  /**
   * The top of the screen: totals, filters and the main buttons. On a phone it sits above the rest;
   * on a computer screen it stays at the left while the list beside it scrolls.
   */
  side?: ReactNode;
  /** Use the full width of a computer screen (for a screen without `side` that still needs room). */
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const width = side || wide ? "lg:max-w-7xl" : "lg:max-w-2xl";
  return (
    <div className="min-h-dvh lg:pl-72 print:pl-0">
      <a
        href="#main"
        className="sr-only z-30 rounded-2xl bg-card px-4 py-3 font-semibold focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        {t("common.skipToContent")}
      </a>
      <SideNav />
      <header className="sticky top-0 z-10">
        <div className="bg-brand text-white">
          <div className="mx-auto flex min-h-16 max-w-xl items-center gap-2 px-3 lg:mx-0 lg:max-w-none lg:px-6">
            {back && (
              <button
                type="button"
                aria-label={t("common.back")}
                onClick={() => {
                  // "Back" to where the person came from; a screen opened straight from a link goes home instead of leaving the app.
                  if (back !== true) navigate(back);
                  else if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
                  else navigate("/");
                }}
                className="flex size-12 shrink-0 items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15"
              >
                <ArrowLeft className="size-7" aria-hidden />
              </button>
            )}
            <h1 className={`line-clamp-2 min-w-0 flex-1 py-1 text-2xl font-bold leading-snug ${back ? "" : "pl-2"}`}>
              {title}
            </h1>
            {right}
          </div>
        </div>
        <div className="toran" aria-hidden />
      </header>
      <main id="main" tabIndex={-1} className={`mx-auto max-w-xl px-4 pb-24 pt-4 focus:outline-none lg:mx-0 lg:px-8 lg:pt-6 ${width}`}>
        <LoadFailed />
        {side ? (
          <div className="lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-8">
            <div className="lg:sticky lg:top-24">{side}</div>
            <div className="pane mt-4 lg:mt-0">{children}</div>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
