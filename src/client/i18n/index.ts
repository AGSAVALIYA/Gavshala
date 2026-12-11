import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Lang } from "../../shared/types";
import { en } from "./en";
import { gu } from "./gu";

const KEY = "gs_lang";

export function savedLang(): Lang {
  return localStorage.getItem(KEY) === "en" ? "en" : "gu";
}

export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  document.documentElement.lang = lang;
  void i18n.changeLanguage(lang);
}

void i18n.use(initReactI18next).init({
  resources: { gu: { translation: gu }, en: { translation: en } },
  lng: savedLang(),
  fallbackLng: "gu",
  interpolation: { escapeValue: false },
});
document.documentElement.lang = savedLang();

export default i18n;
