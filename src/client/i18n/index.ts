import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Lang } from "../../shared/types";
import { gu } from "./gu";

const KEY = "gs_lang";

export function savedLang(): Lang {
  return localStorage.getItem(KEY) === "en" ? "en" : "gu";
}

// Most people use the app in Gujarati, so the English words are fetched only by someone who picks English.
async function loadEnglish() {
  if (i18n.hasResourceBundle("en", "translation")) return;
  const { en } = await import("./en");
  i18n.addResourceBundle("en", "translation", en, true, true);
}

export async function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  // Without network on first use the words stay Gujarati, which every screen has.
  if (lang === "en") await loadEnglish().catch(() => undefined);
  document.documentElement.lang = lang;
  await i18n.changeLanguage(lang);
}

void i18n.use(initReactI18next).init({
  resources: { gu: { translation: gu } },
  lng: "gu",
  fallbackLng: "gu",
  interpolation: { escapeValue: false },
});
document.documentElement.lang = "gu";

/** Resolves once the saved language's words are in place, so the first screen does not change language. */
export const langReady: Promise<void> = savedLang() === "en" ? setLang("en") : Promise.resolve();

export default i18n;
