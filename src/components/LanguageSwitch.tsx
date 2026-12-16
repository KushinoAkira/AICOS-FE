import { setLang, useTr, type Lang } from "../i18n"

const OPTIONS: { lang: Lang; short: string; label: string }[] = [
  { lang: "vi", short: "VI", label: "Tiếng Việt" },
  { lang: "en", short: "EN", label: "English" },
]

/** Switches the whole site between Vietnamese (the source text) and English. */
export default function LanguageSwitch({ className = "" }: { className?: string }) {
  const { lang } = useTr()
  return (
    <div role="group" aria-label={lang === "en" ? "Language" : "Ngôn ngữ"} className={`inline-flex rounded-full border border-border bg-surface p-0.5 text-xs font-semibold ${className}`}>
      {OPTIONS.map((o) => (
        <button
          key={o.lang}
          type="button"
          lang={o.lang}
          title={o.label}
          aria-label={o.label}
          aria-pressed={lang === o.lang}
          onClick={() => setLang(o.lang)}
          className={`min-w-9 rounded-full px-2.5 py-1.5 transition-colors ${lang === o.lang ? "bg-espresso text-bg-base" : "text-espresso/70 hover:bg-sand"}`}
        >
          {o.short}
        </button>
      ))}
    </div>
  )
}
