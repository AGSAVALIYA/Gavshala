import { MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * Opens WhatsApp with the words already typed. With a 10-digit `phone` it opens
 * that person's chat; without one, WhatsApp asks whom to send it to.
 */
export function WhatsAppButton({ text, phone, label }: { text: string; phone?: string | null; label?: string }) {
  const { t } = useTranslation();
  const to = phone && /^\d{10}$/.test(phone) ? `91${phone}` : "";
  return (
    <a
      href={`https://wa.me/${to}?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noreferrer"
      className="pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-[#128c4a] bg-[#1a9a50] px-4 text-center text-lg font-semibold leading-tight text-white print:hidden"
    >
      <MessageCircle className="size-6 shrink-0" aria-hidden />
      {label ?? t("common.whatsapp")}
    </a>
  );
}
