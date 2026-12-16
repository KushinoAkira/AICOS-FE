import i18n from "i18next"
import { initReactI18next, useTranslation } from "react-i18next"
import vi from "./vi.json"
import en from "./en.json"
import uiEn from "./ui.en.json"

export type Lang = "vi" | "en"
const KEY = "aicos.lang"

function savedLang(): Lang {
  try { return localStorage.getItem(KEY) === "en" ? "en" : "vi" } catch { return "vi" }
}

void i18n.use(initReactI18next).init({
  // "ui" is a flat map from the Vietnamese sentence to its English meaning; Vietnamese is the source text itself.
  resources: { vi: { translation: vi }, en: { translation: en, ui: uiEn } },
  lng: savedLang(),
  fallbackLng: "vi",
  interpolation: { escapeValue: false },
})

if (typeof document !== "undefined") document.documentElement.lang = i18n.language

export function setLang(lang: Lang) {
  try { localStorage.setItem(KEY, lang) } catch { /* private mode: the choice only lasts for this visit */ }
  if (typeof document !== "undefined") document.documentElement.lang = lang
  void i18n.changeLanguage(lang)
}

/** Translates a Vietnamese source sentence. A sentence with no English entry stays Vietnamese. {{name}} marks a value. */
export function tr(text: string, vars?: Record<string, string | number>): string {
  return i18n.t(text, { ns: "ui", keySeparator: false, nsSeparator: false, defaultValue: text, ...vars }) as string
}

/** Same as `tr`, but re-renders the component when the language changes. */
export function useTr() {
  const { i18n: inst } = useTranslation()
  return { tr, lang: (inst.language === "en" ? "en" : "vi") as Lang }
}

export default i18n
