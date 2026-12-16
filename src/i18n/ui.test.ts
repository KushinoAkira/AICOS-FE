import { describe, expect, it } from "vitest"
import en from "./ui.en.json"
import i18n, { setLang, tr } from "./index"

// Every sentence passed to tr("…") in the app must have an English entry, so switching language never leaves a gap by accident.
const sources = import.meta.glob("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>

describe("English translations", () => {
  it("covers every literal tr() call", () => {
    const missing: string[] = []
    for (const [file, text] of Object.entries(sources)) {
      if (file.includes(".test.")) continue
      for (const m of text.matchAll(/\btr\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        if (!(m[1] in en)) missing.push(`${file}: ${m[1]}`)
      }
    }
    expect(missing).toEqual([])
  })

  it("keeps the same {{values}} in both languages", () => {
    for (const [vi, english] of Object.entries(en as Record<string, string>)) {
      const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort()
      expect(vars(english), vi).toEqual(vars(vi))
    }
  })

  it("switches between Vietnamese and English", () => {
    expect(tr("Đăng xuất")).toBe("Đăng xuất")
    setLang("en")
    expect(tr("Đăng xuất")).toBe("Sign out")
    expect(tr("{{fee}}/tháng", { fee: "490.000 ₫" })).toBe("490.000 ₫/month")
    expect(tr("Câu chưa có bản dịch")).toBe("Câu chưa có bản dịch")
    setLang("vi")
    expect(i18n.language).toBe("vi")
  })
})
