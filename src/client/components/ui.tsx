import { ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Inbox, Minus, Pencil, Phone, Plus, Search, TriangleAlert, X } from "lucide-react";
import { useQueryClient, type Query } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { addDays, addMonths, todayIST } from "../../shared/dates";
import { latinDigits } from "../../shared/land";
import { ApiError } from "../lib/api";

type Variant = "primary" | "ok" | "bad" | "plain" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-brand border-brand-deep text-white",
  ok: "bg-ok border-ok-deep text-white",
  bad: "bg-bad border-bad-deep text-white",
  plain: "bg-card border-line text-ink border-x border-t",
  danger: "bg-card border-line text-bad border-x border-t",
};

export function Button({
  variant = "primary",
  icon,
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      className={`pressable flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl px-5 text-lg font-semibold disabled:opacity-50 ${variants[variant]} ${className}`}
    >
      {icon}
      {children}
    </button>
  );
}

/** The main coloured button of a part of the app, as a link. Pass the part's colours, e.g. "bg-m-land border-m-land-deep". */
export const bigLink = (color: string) =>
  `pressable flex min-h-16 items-center justify-center gap-2 rounded-2xl px-5 text-center text-xl font-bold leading-tight text-white ${color}`;

/** A white button-like link for the other things a screen offers. */
export const plainLink =
  "pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-4 text-center text-lg font-semibold leading-tight";

export function Field({
  label,
  help,
  optional,
  children,
}: {
  label: string;
  help?: string;
  /** May be left empty: adds "(if any)" after the label, the way the other such labels already read. */
  optional?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">
        {label}
        {optional && ` (${t("common.ifAny")})`}
      </span>
      {children}
      {help && <span className="mt-1 block text-sm text-ink-soft">{help}</span>}
    </label>
  );
}

export const inputClass =
  "block min-h-14 w-full rounded-2xl border-2 border-line bg-card px-4 text-lg text-ink placeholder:text-ink-soft/60 focus:border-brand focus:outline-none";

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

/** A short row of choices where exactly one is picked. */
export function Choices<T extends string | null>({
  options,
  value,
  onChange,
}: {
  /** `icon` is a small picture shown before the words. */
  options: { value: T; label: string; icon?: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`flex min-h-12 items-center gap-2 rounded-full border-2 px-5 text-base font-semibold ${
              on ? "border-brand bg-brand text-white" : "border-line bg-card text-ink"
            }`}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Check({
  checked,
  onChange,
  label,
  help,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  help?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex min-h-14 items-center gap-3 rounded-2xl border-2 bg-card px-4 py-2 ${
        checked ? "border-ok" : "border-line"
      } ${disabled ? "opacity-60" : ""}`}
    >
      <input
        type="checkbox"
        className="size-6 shrink-0 accent-(--color-ok)"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block font-semibold">{label}</span>
        {help && <span className="block text-sm text-ink-soft">{help}</span>}
      </span>
    </label>
  );
}

/** A number with big minus and plus buttons; it can also be typed. */
export function Stepper({
  value,
  onChange,
  label,
  max = 5000,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  max?: number;
}) {
  const { t } = useTranslation();
  const set = (n: number) => onChange(Math.max(1, Math.min(max, n)));
  const side =
    "pressable flex size-16 shrink-0 items-center justify-center rounded-2xl border-x border-t border-line bg-card disabled:opacity-40";
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={side} aria-label={t("cattle.fewer")} disabled={value <= 1} onClick={() => set(value - 1)}>
        <Minus className="size-8" aria-hidden />
      </button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={value || ""}
        // A Gujarati keyboard types ૧૨; it means 12.
        onChange={(e) => onChange(Math.min(max, Number(latinDigits(e.target.value).replace(/\D/g, "").slice(0, 4))))}
        onFocus={(e) => e.target.select()}
        className="block min-h-16 w-full min-w-0 rounded-2xl border-2 border-line bg-card px-2 text-center text-4xl font-bold tabular-nums text-ink focus:border-brand focus:outline-none"
      />
      <button type="button" className={side} aria-label={t("cattle.more")} onClick={() => set(value + 1)}>
        <Plus className="size-8" aria-hidden />
      </button>
    </div>
  );
}

/** Today, yesterday, or any earlier day. Most entries are made the same day. */
export function DayChoice({ value, onChange }: { value: string; onChange: (day: string) => void }) {
  const { t } = useTranslation();
  const today = todayIST();
  const yesterday = addDays(today, -1);
  const [other, setOther] = useState(value !== today && value !== yesterday);
  return (
    <div className="space-y-2">
      <Choices
        value={other ? "other" : value === yesterday ? "yesterday" : "today"}
        onChange={(v) => {
          setOther(v === "other");
          if (v !== "other") onChange(v === "today" ? today : yesterday);
        }}
        options={[
          { value: "today", label: t("common.today") },
          { value: "yesterday", label: t("common.yesterday") },
          { value: "other", label: t("common.otherDay") },
        ]}
      />
      {other && (
        <input
          type="date"
          max={today}
          value={value}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className={inputClass}
        />
      )}
    </div>
  );
}

/** Steps through months, never past the current one. `month` is "YYYY-MM". */
export function MonthNav({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const { t, i18n } = useTranslation();
  const name = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
  const arrow =
    "pressable flex size-14 shrink-0 items-center justify-center rounded-2xl border-x border-t border-line bg-card disabled:opacity-40";
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={arrow} aria-label={t("common.prevMonth")} onClick={() => onChange(addMonths(month, -1))}>
        <ChevronLeft className="size-7" aria-hidden />
      </button>
      <p className="min-w-0 flex-1 text-center text-xl font-bold leading-tight sm:text-2xl">{name}</p>
      <button
        type="button"
        className={arrow}
        aria-label={t("common.nextMonth")}
        disabled={month >= todayIST().slice(0, 7)}
        onClick={() => onChange(addMonths(month, 1))}
      >
        <ChevronRight className="size-7" aria-hidden />
      </button>
    </div>
  );
}

/** A list row that opens another screen. */
export function RowLink({
  to,
  lead,
  title,
  sub,
  dim,
  action,
}: {
  to: string;
  lead?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  dim?: boolean;
  /** A button of its own at the right end of the row (such as "call"), outside the part that opens the screen. */
  action?: ReactNode;
}) {
  const inner = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold leading-tight break-words">{title}</span>
        {sub && <span className="mt-0.5 block text-sm leading-snug text-ink-soft">{sub}</span>}
      </span>
      {/* With a button at the end, the arrow would sit between two things to press; the row is still one big link. */}
      {!action && <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />}
    </>
  );
  if (!action) {
    return (
      <Link
        to={to}
        className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-3 py-2.5 hover:border-ink-soft/40 ${dim ? "opacity-60" : ""}`}
      >
        {inner}
      </Link>
    );
  }
  return (
    <div className={`flex items-center rounded-2xl border border-line bg-card hover:border-ink-soft/40 ${dim ? "opacity-60" : ""}`}>
      <Link to={to} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl py-2.5 pl-3 pr-2">
        {inner}
      </Link>
      <span className="shrink-0 py-2 pr-2">{action}</span>
    </div>
  );
}

/** A small "Edit" button at the top right of a card, big enough for a thumb. */
export function EditLink({ to }: { to: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to={to}
      className="pressable flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border-x border-t border-line bg-card px-3 font-semibold text-brand"
    >
      <Pencil className="size-4" aria-hidden />
      {t("common.edit")}
    </Link>
  );
}

/** A green phone button that dials the number. */
export function CallButton({ phone, name }: { phone: string; name: string }) {
  const { t } = useTranslation();
  return (
    <a
      href={`tel:+91${phone}`}
      aria-label={`${t("people.call")}: ${name}`}
      className="pressable flex size-12 shrink-0 items-center justify-center rounded-2xl border-ok-deep bg-ok text-white"
    >
      <Phone className="size-6" aria-hidden />
    </a>
  );
}

/** Two or three totals side by side, such as money in, money out and what is left. */
export function Stats({ items }: { items: { label: string; value: ReactNode; tone?: string }[] }) {
  return (
    <dl
      className="@container grid overflow-hidden rounded-2xl border border-line bg-card text-center"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((it, i) => (
        <div key={it.label} className={`px-1.5 py-3 ${i ? "border-l border-line" : ""}`}>
          <dt className="text-sm leading-snug text-ink-soft">{it.label}</dt>
          <dd className={`text-lg font-bold leading-tight tabular-nums [overflow-wrap:anywhere] @sm:text-xl ${it.tone ?? "text-ink"}`}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ tone = "bad", children }: { tone?: "bad" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "bad" ? "alert" : undefined}
      className={`flex items-start gap-2 rounded-2xl px-4 py-3 font-medium ${
        tone === "bad" ? "bg-bad/10 text-bad" : "bg-saffron/20 text-ink"
      }`}
    >
      {tone === "bad" && <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />}
      <span>{children}</span>
    </p>
  );
}

const AVATAR_COLORS = ["#2f3e8f", "#8a2b6b", "#0f6b62", "#a85f00", "#2e6b2a", "#b3361b", "#6a3fa0"];

/** A coloured circle with the first letter of the name. The colour is steady per person. */
export function Avatar({ name, id, size = "md" }: { name: string; id: string; size?: "md" | "lg" }) {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % 997;
  const first = [...name.trim()][0] ?? "?";
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-bold text-white ${
        size === "lg" ? "size-24 text-5xl" : "size-12 text-2xl"
      }`}
      style={{ background: AVATAR_COLORS[n % AVATAR_COLORS.length] }}
    >
      {first}
    </span>
  );
}

/** Shown while a screen's details come from the server. It appears only after a moment, so a quick answer does not flash. */
export function Loading() {
  const { t } = useTranslation();
  return (
    <div aria-busy="true" className="appear flex flex-col items-center gap-3 py-12 text-ink-soft">
      <span className="spinner" aria-hidden />
      <span>{t("common.loading")}</span>
    </div>
  );
}

/** A list or detail that could not be fetched (no network, or the server failed), as opposed to a "no" from the server. */
export const failedToLoad = (q: Query) =>
  q.state.status === "error" &&
  q.getObserversCount() > 0 &&
  q.queryKey[0] !== "me" &&
  (!(q.state.error instanceof ApiError) || q.state.error.status === 0 || q.state.error.status >= 500);

/** True while something on the screen could not be fetched; the frame then says so and offers to try again. */
export function useLoadFailed() {
  const cache = useQueryClient().getQueryCache();
  return useSyncExternalStore(
    useCallback((changed) => cache.subscribe(changed), [cache]),
    () => cache.getAll().some(failedToLoad),
  );
}

/** Nothing to show yet. `hint` says what to do about it, for someone who can. */
export function Empty({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  // A list that did not arrive is not an empty list; the "could not load" message above says what happened.
  if (useLoadFailed()) return null;
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-8 text-center">
      <Inbox className="size-9 text-ink-soft/70" aria-hidden />
      <p className="font-semibold text-ink">{children}</p>
      {hint && <p className="text-ink-soft">{hint}</p>}
    </div>
  );
}

// ---- Finding things in long lists

/** Text as it is compared in a search: small letters, Gujarati or Hindi digits as 0-9, no extra spaces. */
export const searchText = (text: string) => latinDigits(text).toLowerCase().replace(/\s+/g, " ").trim();

/** True when every word typed is found somewhere in these fields. An empty search matches everything. */
export function matches(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  const words = searchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const hay = searchText(fields.filter((f) => f !== null && f !== undefined).join(" "));
  return words.every((w) => hay.includes(w));
}

/** A search box with a magnifier, and an X that empties it. */
export function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const { t } = useTranslation();
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 size-6 -translate-y-1/2 text-ink-soft" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className={`${inputClass} pl-12 pr-14 [&::-webkit-search-cancel-button]:hidden`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("common.clearSearch")}
          className="absolute right-1.5 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl text-ink-soft hover:bg-line/40"
        >
          <X className="size-6" aria-hidden />
        </button>
      )}
    </div>
  );
}

/** How many rows a long list shows before "show more". */
export const PAGE_SIZE = 30;

/**
 * Shows a long list a page at a time: the first `size` rows, then "show more" for the next lot.
 * Starts again from the first page whenever `resetKey` changes (a new search or filter).
 */
export function usePaged<T>(items: readonly T[], resetKey: unknown = null, size = PAGE_SIZE) {
  const [count, setCount] = useState(size);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setCount(size);
  }
  const shown = items.slice(0, count);
  const left = items.length - shown.length;
  return { shown, left, more: () => setCount((c) => c + size) };
}

/** The "show more" button under a paged list; nothing when everything is already shown. */
export function ShowMore({ left, onMore, busy }: { left: number; onMore: () => void; busy?: boolean }) {
  const { t } = useTranslation();
  if (left <= 0) return null;
  return (
    <button
      type="button"
      onClick={onMore}
      disabled={busy}
      className="pressable mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-5 text-lg font-semibold disabled:opacity-60"
    >
      <ChevronDown className="size-6" aria-hidden />
      {busy ? t("common.loading") : Number.isFinite(left) ? t("common.showMore", { count: left }) : t("common.showMoreAll")}
    </button>
  );
}

/**
 * A part of a screen that folds away: a big heading row with a count and a one-line summary;
 * tapping it opens or closes what is inside. Remembers nothing; `open` says how it starts.
 */
export function Fold({
  title,
  count,
  summary,
  open = false,
  icon,
  children,
}: {
  title: ReactNode;
  count?: number;
  summary?: ReactNode;
  open?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  // `open` decides only how the part starts; after that it is the person's choice.
  useEffect(() => {
    if (ref.current) ref.current.open = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <details ref={ref} className="group mb-3 rounded-2xl border border-line bg-card">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 [&::-webkit-details-marker]:hidden">
        {icon}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 text-lg font-bold leading-tight">
            {title}
            {count !== undefined && (
              <span className="rounded-full bg-line/60 px-2.5 py-0.5 text-sm font-semibold text-ink">{count}</span>
            )}
          </span>
          {summary && <span className="mt-0.5 block text-sm leading-snug text-ink-soft">{summary}</span>}
        </span>
        <ChevronDown className="size-6 shrink-0 text-ink-soft transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="border-t border-line px-3 pb-3 pt-3">{children}</div>
    </details>
  );
}

/** The heading of one part of a screen. Every screen uses this one size, so the parts look alike everywhere. */
export const sectionTitle = "mb-2 mt-6 text-xl font-bold leading-tight";

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className={sectionTitle}>{children}</h2>;
}

// ---- A short "done" message that shows after saving.

const ToastContext = createContext<(message: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((text: string) => {
    clearTimeout(timer.current);
    setMessage(text);
    navigator.vibrate?.(40);
    timer.current = setTimeout(() => setMessage(null), 2200);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {message && (
        <div
          role="status"
          className="pop pointer-events-none fixed inset-x-4 bottom-6 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-ok px-5 py-4 text-lg font-semibold text-white shadow-lg"
        >
          <CircleCheck className="size-7 shrink-0" aria-hidden />
          {message}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
