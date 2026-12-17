import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogOut, Wallet } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { todayIST } from "../../shared/dates";
import { formatRupees } from "../../shared/money";
import { formatPhone } from "../../shared/phone";
import { monthPay } from "../../shared/salary";
import { HONORIFICS } from "../../shared/schemas";
import type { Honorific, Lang, Me } from "../../shared/types";
import { Shell } from "../components/Shell";
import { Avatar, Button, Check, Choices, Notice, SectionTitle, useToast } from "../components/ui";
import { setLang } from "../i18n";
import { api } from "../lib/api";
import { fullName, logOut, useErrorText, useLabel, useSalary } from "../lib/data";

export function MePage({ me }: { me: Me }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const label = useLabel();
  const salary = useSalary();
  const myPay = salary.data?.staff.find((s) => s.personId === me.personId);
  // This month at a glance, so a worker need not open the page to know whether the salary came.
  const now = myPay ? monthPay(myPay, salary.data?.payments ?? [], todayIST().slice(0, 7)) : null;

  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);

  const saveProfile = async (patch: { honorific?: Honorific; hidePhone?: boolean }) => {
    setError(null);
    try {
      await api.patch("/auth/profile", patch);
      await qc.invalidateQueries({ queryKey: ["me"] });
      await qc.invalidateQueries({ queryKey: ["people"] });
      toast(t("common.saved"));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Shell title={t("me.title")} back="/">
      <div className="flex flex-col items-center text-center">
        <Avatar name={me.name} id={me.personId} size="lg" />
        <p className="mt-3 text-3xl font-bold leading-tight">{fullName(me.name, me.honorific)}</p>
        <p className="text-lg text-ink-soft">+91 {formatPhone(me.phone)}</p>
        <p className="mt-1 text-ink-soft">{me.roles.map((r) => label(r)).join(", ")}</p>
      </div>

      <SectionTitle>{t("me.language")}</SectionTitle>
      <Choices<Lang>
        value={i18n.language === "en" ? "en" : "gu"}
        onChange={(lang) => {
          void setLang(lang);
          void api.post("/auth/lang", { lang });
        }}
        options={[
          { value: "gu", label: "ગુજરાતી" },
          { value: "en", label: "English" },
        ]}
      />

      <SectionTitle>{t("people.honorific")}</SectionTitle>
      <Choices<Honorific>
        value={me.honorific}
        onChange={(honorific) => void saveProfile({ honorific })}
        options={[
          ...HONORIFICS.map((h) => ({ value: h as Honorific, label: t(`honorific.${h}`) })),
          { value: null, label: t("honorific.none") },
        ]}
      />

      <div className="mt-6 space-y-3">
        <Check
          checked={me.hidePhone}
          onChange={(hidePhone) => void saveProfile({ hidePhone })}
          label={t("people.hidePhone")}
          help={t("people.hidePhoneHelp")}
        />
        {now && (
          <Link
            to={`/pay/${me.personId}`}
            className="pressable flex min-h-14 flex-col items-center justify-center rounded-2xl border-x border-t border-line bg-card px-5 py-2 text-lg font-semibold"
          >
            <span className="flex items-center gap-2">
              <Wallet className="size-5" aria-hidden />
              {t("me.myPay")}
            </span>
            <span className="text-sm font-normal text-ink-soft">
              {now.leftPaise > 0
                ? t("me.payLeft", { amount: formatRupees(now.leftPaise) })
                : now.duePaise > 0
                  ? t("me.payDone")
                  : null}
            </span>
          </Link>
        )}
        <Link
          to="/change-pin"
          className="pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-5 text-lg font-semibold"
        >
          <KeyRound className="size-5" aria-hidden />
          {t("me.changePin")}
        </Link>
        {error && <Notice>{error}</Notice>}
        <Button variant="danger" icon={<LogOut className="size-5" aria-hidden />} onClick={() => void logOut(qc)}>
          {t("me.logout")}
        </Button>
      </div>
    </Shell>
  );
}
