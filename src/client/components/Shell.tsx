import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

/** The frame around every screen: red header, toran, then the content. */
export function Shell({
  title,
  back,
  right,
  children,
}: {
  title: ReactNode;
  /** Where the back arrow goes. Leave out on the home screen. */
  back?: string | true;
  right?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10">
        <div className="bg-brand text-white">
          <div className="mx-auto flex min-h-16 max-w-xl items-center gap-2 px-3">
            {back && (
              <button
                type="button"
                aria-label={t("common.back")}
                onClick={() => (back === true ? navigate(-1) : navigate(back))}
                className="flex size-12 shrink-0 items-center justify-center rounded-full active:bg-white/15"
              >
                <ArrowLeft className="size-7" aria-hidden />
              </button>
            )}
            <h1 className={`min-w-0 flex-1 truncate text-2xl font-bold ${back ? "" : "pl-2"}`}>
              {title}
            </h1>
            {right}
          </div>
        </div>
        <div className="toran" aria-hidden />
      </header>
      <main className="mx-auto max-w-xl px-4 pb-24 pt-4">{children}</main>
    </div>
  );
}
