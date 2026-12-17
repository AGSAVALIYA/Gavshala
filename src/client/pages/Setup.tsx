import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { normalizePhone } from "../../shared/phone";
import { Button, Field, Notice, TextInput } from "../components/ui";
import { api } from "../lib/api";
import { useErrorText } from "../lib/data";
import { Welcome } from "./Login";

/** Shown once, on a brand-new installation, to create the first admin. */
export function Setup() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const [form, setForm] = useState({ token: "", name: "", phone: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });
  const status = useQuery({
    queryKey: ["setup"],
    queryFn: () => api.get<{ needsSetup: boolean }>("/setup/status"),
  });

  // Setup is done once only; after that this screen just points to the login.
  if (status.data && !status.data.needsSetup) {
    return (
      <Welcome>
        <div className="space-y-4">
          <Notice tone="info">{t("setup.done")}</Notice>
          <Link
            to="/login"
            className="pressable flex min-h-14 items-center justify-center rounded-2xl border-brand-deep bg-brand px-5 text-lg font-semibold text-white"
          >
            {t("setup.goLogin")}
          </Link>
        </div>
      </Welcome>
    );
  }

  return (
    <Welcome>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            await api.post("/setup", form);
            localStorage.setItem("gs_phone", normalizePhone(form.phone) ?? "");
            await qc.invalidateQueries();
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="text-2xl font-bold">{t("setup.title")}</h1>
        <p className="text-ink-soft">{t("setup.help")}</p>
        <Field label={t("setup.code")}>
          <TextInput value={form.token} onChange={set("token")} autoComplete="off" required />
        </Field>
        <Field label={t("setup.yourName")}>
          <TextInput value={form.name} onChange={set("name")} autoComplete="name" required />
        </Field>
        <Field label={t("people.phone")}>
          <TextInput value={form.phone} onChange={set("phone")} inputMode="numeric" required />
        </Field>
        <Field label={t("setup.pin")}>
          <TextInput
            value={form.pin}
            onChange={set("pin")}
            inputMode="numeric"
            type="password"
            autoComplete="new-password"
            maxLength={6}
            required
          />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {t("setup.create")}
        </Button>
      </form>
    </Welcome>
  );
}
