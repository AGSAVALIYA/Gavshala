import { ChevronLeft, ChevronRight, CircleCheck, Minus, Plus, TriangleAlert } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { addDays, addMonths, todayIST } from "../../shared/dates";
import { latinDigits } from "../../shared/land";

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

export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">{label}</span>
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
      <p className="flex-1 text-center text-2xl font-bold">{name}</p>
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
}: {
  to: string;
  lead?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  dim?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-3 py-2.5 ${dim ? "opacity-60" : ""}`}
    >
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold leading-tight">{title}</span>
        {sub && <span className="block text-sm leading-snug text-ink-soft">{sub}</span>}
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
    </Link>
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

export function Loading() {
  const { t } = useTranslation();
  return <p className="py-10 text-center text-ink-soft">{t("common.loading")}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl border-2 border-dashed border-line px-4 py-8 text-center text-ink-soft">
      {children}
    </p>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 mt-6 text-base font-bold text-ink-soft">{children}</h2>;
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
