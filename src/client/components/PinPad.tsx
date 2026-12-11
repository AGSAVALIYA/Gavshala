import { Delete } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { PIN_LENGTH } from "../../shared/pin";

/**
 * Six dots and a big number pad, like a UPI app. The PIN is never shown.
 * Calls onComplete as soon as the last digit is entered.
 */
export function PinPad({
  value,
  onChange,
  onComplete,
  disabled,
  shake,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (pin: string) => void;
  disabled?: boolean;
  shake?: boolean;
}) {
  const { t } = useTranslation();

  const press = (digit: string) => {
    if (disabled || value.length >= PIN_LENGTH) return;
    const next = value + digit;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete?.(next);
  };
  const erase = () => !disabled && onChange(value.slice(0, -1));

  // A real keyboard works too, for people on a laptop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") erase();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const key =
    "pressable flex h-16 items-center justify-center rounded-2xl border-x border-t border-line bg-card text-3xl font-semibold disabled:opacity-50";

  return (
    <div>
      <div
        className={`mb-6 flex justify-center gap-3 ${shake ? "shake" : ""}`}
        role="img"
        aria-label={`${value.length} / ${PIN_LENGTH}`}
      >
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={`size-5 rounded-full border-2 ${
              i < value.length ? "border-brand bg-brand" : "border-ink-soft/50"
            }`}
          />
        ))}
      </div>
      <div className="mx-auto grid max-w-xs grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" className={key} disabled={disabled} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span />
        <button type="button" className={key} disabled={disabled} onClick={() => press("0")}>
          0
        </button>
        <button
          type="button"
          className={`${key} text-ink-soft`}
          disabled={disabled}
          onClick={erase}
          aria-label={t("pin.clear")}
        >
          <Delete className="size-8" aria-hidden />
        </button>
      </div>
    </div>
  );
}
