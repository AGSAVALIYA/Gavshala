import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LogOut, Menu as MenuIcon, RotateCw, WifiOff, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router";
import type { Lang, Me } from "../../shared/types";
import { setLang } from "../i18n";
import { api } from "../lib/api";
import { fullName, logOut, useMe } from "../lib/data";
import { HOME, useModules, type Module } from "../lib/modules";
import { Avatar, Choices, failedToLoad, useLoadFailed } from "./ui";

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

/** Every part of the app this person may open, with the open one marked. The left menu and the phone menu share it. */
function ModuleLinks({ onGo }: { onGo?: () => void }) {
  const { t } = useTranslation();
  const modules = useModules();
  const { pathname } = useLocation();
  const isOpen = (m: Module) => (m.to === "/" ? pathname === "/" : pathname === m.to || pathname.startsWith(`${m.to}/`));
  return (
    <ul className="flex-1 space-y-0.5 overflow-y-auto overscroll-contain p-3">
      {[HOME, ...modules].map((m) => (
        <li key={m.key}>
          <Link
            to={m.to}
            onClick={onGo}
            aria-current={isOpen(m) ? "page" : undefined}
            className={`flex min-h-12 items-center gap-3 rounded-2xl px-2.5 py-1 text-lg font-semibold lg:min-h-11 ${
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
  );
}

/** The logged-in person at the foot of a menu: their initial and name, opening "my details". */
function MeLink({ user, onGo }: { user: Me; onGo?: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <Link
      to="/me"
      onClick={onGo}
      aria-current={pathname === "/me" ? "page" : undefined}
      className={`flex min-h-16 shrink-0 items-center gap-3 border-t border-line px-4 py-3 ${pathname === "/me" ? "bg-saffron/25" : "hover:bg-paper"}`}
    >
      <Avatar name={user.name} id={user.personId} />
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-lg font-semibold">{fullName(user.name, user.honorific)}</span>
        <span className="block text-sm text-ink-soft">{t("me.title")}</span>
      </span>
    </Link>
  );
}

/** The app's name and logo at the top of a menu, linking home. */
function MenuTop({ onGo, sticky, children }: { onGo?: () => void; sticky?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className={`shrink-0 ${sticky ? "sticky top-0 z-10" : ""}`}>
      <div className="flex min-h-16 items-center bg-brand text-white">
        <Link to="/" onClick={onGo} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-1">
          <img src="/icon.svg" alt="" className="size-11 shrink-0 rounded-full bg-paper" />
          <span className="min-w-0 leading-tight">
            <span className="block text-2xl font-bold">{t("app.name")}</span>
            <span className="block text-sm opacity-90">{t("app.org")}</span>
          </span>
        </Link>
        {children}
      </div>
      <span className="toran block" aria-hidden />
    </div>
  );
}

/** On a computer screen: every part of the app down the left side, one click away. */
function SideNav() {
  const { t } = useTranslation();
  const me = useMe();
  const user = me.data;
  if (!user || user.mustChangePin) return null;
  return (
    <nav
      aria-label={t("common.menu")}
      className="fixed inset-y-0 left-0 z-20 hidden w-72 flex-col border-r border-line bg-card print:hidden lg:flex"
    >
      <MenuTop />
      <ModuleLinks />
      <MeLink user={user} />
    </nav>
  );
}

const WIDE = "(min-width: 64rem)";

// Whether the phone menu is open, and on which screen. It lives outside the menu itself because a screen's
// frame is drawn anew when the screen finishes loading; a menu opened while it loaded must stay open.
let menuOpenAt: string | null = null;
const menuListeners = new Set<() => void>();
function setMenuAt(at: string | null) {
  menuOpenAt = at;
  for (const listener of menuListeners) listener();
}
function onMenuChange(listener: () => void) {
  menuListeners.add(listener);
  return () => menuListeners.delete(listener);
}

/**
 * Tab from the last thing in an open menu goes back to the first, and Shift+Tab from the first to the last,
 * so the keyboard never wanders off to the page behind (or the browser's own bar).
 */
function keepFocusInside(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input, [tabindex]:not([tabindex='-1'])")].filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
  const first = all[0];
  const last = all.at(-1);
  if (!first || !last) return;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * On a phone: the ☰ button in the header and the menu it slides in from the side, with the same parts of the
 * app as the computer's left menu. It is a real dialog, so the keyboard stays inside it, Back/Escape closes it,
 * and a tap on the dimmed page beside it closes it too.
 */
function PhoneMenu() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const me = useMe();
  const { pathname } = useLocation();
  const ref = useRef<HTMLDialogElement>(null);
  const openAt = useSyncExternalStore(onMenuChange, () => menuOpenAt);
  const open = openAt === pathname;
  const close = () => setMenuAt(null);

  // Straight after drawing (not a frame later), so when a screen's frame is drawn anew the menu is never shut in between.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // The keyboard starts on "close" rather than on the first link, so Enter does not leave the screen by mistake.
      dialog.querySelector<HTMLElement>("[data-first]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
    // The page behind stays still while the menu is open.
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  // Opening another screen, or turning the screen wide enough for the left menu, puts the menu away.
  useEffect(() => {
    if (menuOpenAt !== null && menuOpenAt !== pathname) setMenuAt(null);
  }, [pathname]);
  useEffect(() => {
    const wide = window.matchMedia(WIDE);
    const onChange = () => wide.matches && close();
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  const user = me.data;
  if (!user || user.mustChangePin) return null;
  return (
    <>
      <button
        type="button"
        aria-label={t("nav.open")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setMenuAt(pathname)}
        className="flex size-12 shrink-0 items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15 print:hidden lg:hidden"
      >
        <MenuIcon className="size-7" aria-hidden />
      </button>
      <dialog
        ref={ref}
        aria-label={t("common.menu")}
        onClose={close}
        // A tap on the dimmed page lands on the dialog itself, outside the panel inside it.
        onClick={(e) => e.target === e.currentTarget && close()}
        onKeyDown={keepFocusInside}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-[min(20rem,86vw)] max-w-none bg-transparent p-0 text-ink backdrop:bg-ink/50 lg:hidden"
      >
        {/* Drawn only while open: every screen has this menu, and a closed one should cost nothing. */}
        {open && (
          <div className="flex h-full translate-x-0 flex-col overflow-y-auto overscroll-contain bg-card shadow-2xl transition-transform duration-200 ease-out starting:translate-x-full motion-reduce:transition-none">
            <MenuTop onGo={close} sticky>
              <button
                type="button"
                data-first
                aria-label={t("nav.close")}
                onClick={close}
                className="mr-2 flex size-12 shrink-0 items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15"
              >
                <X className="size-7" aria-hidden />
              </button>
            </MenuTop>
            {/* The whole panel scrolls, so a small phone shows as many parts of the app as fit before the rest. */}
            <nav className="flex flex-1 flex-col">
              <ModuleLinks onGo={close} />
            </nav>
            <div className="shrink-0 border-t border-line px-4 py-3">
              <p className="mb-2 text-sm font-semibold text-ink-soft">{t("me.language")}</p>
              <Choices<Lang>
                value={i18n.language === "en" ? "en" : "gu"}
                onChange={(lang) => {
                  void setLang(lang);
                  void api.post("/auth/lang", { lang }).catch(() => undefined);
                }}
                options={[
                  { value: "gu", label: "ગુજરાતી" },
                  { value: "en", label: "English" },
                ]}
              />
            </div>
            <MeLink user={user} onGo={close} />
            <button
              type="button"
              onClick={() => void logOut(qc)}
              className="flex min-h-14 shrink-0 items-center gap-3 border-t border-line px-4 text-lg font-semibold text-bad hover:bg-paper"
            >
              <LogOut className="size-6" aria-hidden />
              {t("me.logout")}
            </button>
          </div>
        )}
      </dialog>
    </>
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
            <PhoneMenu />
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
