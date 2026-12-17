import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router";
import { formatPhone, normalizePhone } from "../../shared/phone";
import type { Lang } from "../../shared/types";
import { PinPad } from "../components/PinPad";
import { Button, Notice, TextInput } from "../components/ui";
import { setLang } from "../i18n";
import { api } from "../lib/api";
import { useErrorText } from "../lib/data";

const PHONE_KEY = "gs_phone";

/** The top of the screens shown before login: logo, name, language switch. */
export function Welcome({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const other: Lang = i18n.language === "en" ? "gu" : "en";
  return (
    <div className="min-h-dvh">
      <div className="bg-brand pb-6 pt-8 text-center text-white">
        <img src="/icon.svg" alt="" className="mx-auto size-24 rounded-3xl" />
        <p className="mt-3 text-4xl font-bold leading-tight">{t("app.name")}</p>
        <p className="text-lg opacity-90">{t("app.org")}</p>
      </div>
      <div className="toran" aria-hidden />
      <main className="mx-auto max-w-sm px-5 pb-10 pt-6">{children}</main>
      <p className="pb-8 text-center">
        <button
          type="button"
          onClick={() => void setLang(other)}
          className="min-h-12 rounded-full border-2 border-line bg-card px-5 font-semibold"
        >
          {other === "en" ? "English" : "ગુજરાતી"}
        </button>
      </p>
    </div>
  );
}

export function Login() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const saved = localStorage.getItem(PHONE_KEY) ?? "";
  const [phone, setPhone] = useState(saved);
  const [step, setStep] = useState<"phone" | "pin">(saved ? "pin" : "phone");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  // Set when the session ended while the app was open; said once, then forgotten.
  const [expired] = useState(() => {
    const was = sessionStorage.getItem("gs_expired") === "1";
    sessionStorage.removeItem("gs_expired");
    return was;
  });
  const [error, setError] = useState<string | null>(expired ? t("login.expired") : null);
  const [shake, setShake] = useState(false);

  const setup = useQuery({
    queryKey: ["setup"],
    queryFn: () => api.get<{ needsSetup: boolean }>("/setup/status"),
  });

  useEffect(() => {
    if (!shake) return;
    const id = setTimeout(() => setShake(false), 400);
    return () => clearTimeout(id);
  }, [shake]);

  if (setup.data?.needsSetup) return <Navigate to="/setup" replace />;

  const goToPin = () => {
    const clean = normalizePhone(phone);
    if (!clean) return setError(t("errors.invalid_phone"));
    setPhone(clean);
    setError(null);
    setStep("pin");
  };

  const submit = async (fullPin: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post("/auth/login", { phone, pin: fullPin });
      localStorage.setItem(PHONE_KEY, phone);
      await qc.invalidateQueries({ queryKey: ["me"] });
    } catch (e) {
      setError(errorText(e));
      setShake(true);
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  if (step === "phone") {
    return (
      <Welcome>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            goToPin();
          }}
        >
          <h1 className="text-center text-2xl font-bold">{t("login.phoneTitle")}</h1>
          <p className="text-center text-ink-soft">{t("login.phoneHelp")}</p>
          <div className="flex items-center gap-2">
            <span className="text-2xl font-semibold text-ink-soft">+91</span>
            <TextInput
              autoFocus
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={14}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="text-center text-3xl font-semibold tracking-wider"
              aria-label={t("login.phoneTitle")}
            />
          </div>
          {error && <Notice tone={expired && error === t("login.expired") ? "info" : "bad"}>{error}</Notice>}
          <Button type="submit">{t("common.next")}</Button>
        </form>
      </Welcome>
    );
  }

  return (
    <Welcome>
      <h1 className="text-center text-2xl font-bold">{t("login.pinTitle")}</h1>
      <p className="mb-5 mt-1 text-center text-lg text-ink-soft">
        +91 {formatPhone(phone)}
        <button
          type="button"
          className="ml-2 font-semibold text-brand underline"
          onClick={() => {
            setStep("phone");
            setPin("");
            setError(null);
          }}
        >
          {t("login.changeNumber")}
        </button>
      </p>
      <PinPad value={pin} onChange={setPin} onComplete={submit} disabled={busy} shake={shake} />
      <div className="mt-5 min-h-14">
        {busy ? (
          <p className="text-center text-ink-soft">{t("login.checking")}</p>
        ) : error ? (
          <Notice tone={expired && error === t("login.expired") ? "info" : "bad"}>{error}</Notice>
        ) : (
          <p className="text-center text-sm text-ink-soft">{t("login.forgot")}</p>
        )}
      </div>
    </Welcome>
  );
}
