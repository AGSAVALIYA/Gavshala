import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { isWeakPin } from "../../shared/pin";
import { PinPad } from "../components/PinPad";
import { Shell } from "../components/Shell";
import { LogOut } from "lucide-react";
import { Button, Notice, useToast } from "../components/ui";
import { api } from "../lib/api";
import { logOut, useErrorText } from "../lib/data";

type Step = "current" | "new" | "repeat";

/** Three small steps: old PIN, new PIN, new PIN again. */
export function ChangePin({ forced }: { forced?: boolean }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("current");
  const [pins, setPins] = useState({ current: "", new: "", repeat: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const restart = (message: string, from: Step) => {
    setError(message);
    setPins((p) => (from === "current" ? { current: "", new: "", repeat: "" } : { ...p, new: "", repeat: "" }));
    setStep(from);
  };

  const onComplete = async (pin: string) => {
    setError(null);
    if (step === "current") return setStep("new");
    if (step === "new") {
      if (isWeakPin(pin)) return restart(t("errors.weak_pin"), "new");
      if (pin === pins.current) return restart(t("errors.same_pin"), "new");
      return setStep("repeat");
    }
    if (pin !== pins.new) return restart(t("pin.mismatch"), "new");
    setBusy(true);
    try {
      await api.post("/auth/change-pin", { currentPin: pins.current, newPin: pins.new });
      toast(t("pin.changed"));
      await qc.invalidateQueries({ queryKey: ["me"] });
      if (!forced) navigate("/me");
    } catch (e) {
      restart(errorText(e), "current");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("me.changePin")} back={forced ? undefined : "/me"}>
      {forced && step === "current" && (
        <div className="mb-5">
          <Notice tone="info">
            <strong className="block">{t("pin.firstTitle")}</strong>
            {t("pin.firstHelp")}
          </Notice>
        </div>
      )}
      <h2 className="mb-5 mt-4 text-center text-2xl font-bold">{t(`pin.${step}`)}</h2>
      <PinPad
        key={step}
        value={pins[step]}
        onChange={(v) => setPins({ ...pins, [step]: v })}
        onComplete={onComplete}
        disabled={busy}
      />
      {error && (
        <div className="mt-5">
          <Notice>{error}</Notice>
        </div>
      )}
      {forced && (
        // On a shared phone, the wrong person may have logged in; let them leave without a new PIN.
        <div className="mx-auto mt-8 max-w-xs">
          <Button variant="danger" icon={<LogOut className="size-5" aria-hidden />} onClick={() => void logOut(qc)}>
            {t("me.logout")}
          </Button>
        </div>
      )}
    </Shell>
  );
}
