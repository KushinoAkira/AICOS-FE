import type { AspectCode } from "./taxonomy"

/** Fold Vietnamese for cue matching (no diacritics). */
export function foldVi(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

type Polarity = "pos" | "neg"

/** Domain dictionary — signal only; PhoBERT remains primary for overall sentiment. */
const CUES: { code: AspectCode; polarity: Polarity; words: string[] }[] = [
  {
    code: "PRODUCT_QUALITY",
    polarity: "pos",
    words: ["ngon", "thom", "beo", "dam vi", "dam da", "vua mieng", "chuan vi", "cuon", "chat luong tot", "chat luong"],
  },
  {
    code: "PRODUCT_QUALITY",
    polarity: "neg",
    words: ["do", "nhat", "dang", "chua", "ngot gat", "loang", "nguoi", "khong ngon", "pha sai"],
  },
  {
    code: "PRODUCT_VARIETY",
    polarity: "neg",
    words: ["it mon", "thieu mon", "het mon", "khong co mon", "menu it"],
  },
  {
    code: "PRICE_VALUE",
    polarity: "neg",
    words: ["mac", "dat", "chat", "gia cao", "khong dang", "phu thu"],
  },
  {
    code: "PRICE_VALUE",
    polarity: "pos",
    words: ["hop ly", "dang tien", "gia mem", "re "],
  },
  {
    code: "STAFF_ATTITUDE",
    polarity: "pos",
    words: ["nhiet tinh", "than thien", "de thuong", "chu dao", "vui ve"],
  },
  {
    code: "STAFF_ATTITUDE",
    polarity: "neg",
    words: ["thai do", "kho chiu", "coc ", "lo khach", "thieu chuyen nghiep", "cau kinh"],
  },
  {
    code: "SERVICE_QUALITY",
    polarity: "neg",
    words: ["phuc vu kem", "phuc vu te", "khong ho tro"],
  },
  {
    code: "WAITING_TIME",
    polarity: "neg",
    words: ["cho lau", "doi lau", "doi mai", "cho hoi", "phuc vu cham", "ra mon lau", "qua cham", "20 phut", "30 phut"],
  },
  {
    code: "WAITING_TIME",
    polarity: "pos",
    words: ["nhanh", "ra do nhanh", "khong phai cho"],
  },
  {
    code: "STORE_AMBIENCE",
    polarity: "pos",
    words: ["chill", "thoang", "yen tinh", "dep", "am cung"],
  },
  {
    code: "STORE_AMBIENCE",
    polarity: "neg",
    words: ["on ao", "on qua", "on hon", " on ", "nong buc", "chat choi", "nhac to", "oi "],
  },
  {
    code: "CLEANLINESS",
    polarity: "neg",
    // Avoid bare "ban" — matches «bạn bè» after folding. Prefer multi-word dirt cues.
    words: ["vet ban", "ban ghe", "ban ban", "rat ban", "hoi ban", "ban qua", "ban lam", "khong sach", "mui hoi", "nhieu ruoi", "ve sinh kem", "ve sinh te"],
  },
  {
    code: "CLEANLINESS",
    polarity: "pos",
    words: ["sach se"],
  },
  {
    code: "ORDER_ACCURACY",
    polarity: "neg",
    words: ["nham mon", "sai mon", "thieu mon", "sai topping", "sai size", "sai duong", "sai da", "thieu topping"],
  },
  {
    code: "PAYMENT",
    polarity: "neg",
    words: ["loi thanh toan", "qr loi", "khong quet duoc", "hoan tien", "tru tien sai"],
  },
  {
    code: "FACILITIES",
    polarity: "neg",
    words: ["wifi yeu", "wifi cham", "mat wifi", "het o cam", "may lanh hong", "dieu hoa hong"],
  },
  {
    code: "FACILITIES",
    polarity: "pos",
    words: ["wifi manh", "nhieu o cam", "may lanh tot"],
  },
  {
    code: "DELIVERY",
    polarity: "neg",
    words: ["giao cham", "do vo", "do ra", "ship lau", "dong goi te"],
  },
]

/** Soft complaint cues used when PhoBERT returns NEUTRAL. */
export const COMPLAINT_CUES = CUES.filter((c) => c.polarity === "neg").flatMap((c) => c.words)

/** Phrases that must not trigger a shorter cue (e.g. «ban be» ≠ bẩn). */
const CUE_BLOCKLIST: { cue: string; unlessNot: string[] }[] = [
  { cue: "ban", unlessNot: ["ban be", "ban hang", "ban chat", "nguoi ban", "gioi thieu ban"] },
  { cue: "dat", unlessNot: ["dat hang", "dat mon", "dat truoc"] },
  { cue: "do", unlessNot: ["do uong", "do an", "ca phe do", "tra do"] },
  { cue: "chat", unlessNot: ["chat luong", "chat choi"] },
]

export type CueHit = { code: AspectCode; polarity: Polarity; cue: string }

/** True when `cue` appears as a token/phrase, not as a false friend (bạn bè → ban be). */
export function includesCue(foldedPadded: string, cue: string): boolean {
  const c = cue.trim()
  if (!c) return false
  const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")
  const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`)
  if (!re.test(foldedPadded)) return false
  for (const block of CUE_BLOCKLIST) {
    // Only gate the short ambiguous cue itself — not longer phrases like «chat luong».
    if (c !== block.cue) continue
    if (block.unlessNot.some((bad) => foldedPadded.includes(bad))) return false
  }
  return true
}

export function matchCues(text: string): CueHit[] {
  const folded = ` ${foldVi(text)} `
  const hits: CueHit[] = []
  for (const row of CUES) {
    for (const w of row.words) {
      if (includesCue(folded, w)) hits.push({ code: row.code, polarity: row.polarity, cue: w.trim() })
    }
  }
  return hits
}

/** Food-safety / critical escalation phrases (KB §6 CRITICAL). */
const CRITICAL_CUES = [
  "di vat",
  "vat la",
  "toc trong",
  "con trung",
  "ngo doc",
  "dau bung",
  "an toan thuc pham",
  "mui thoi",
  "hu hong",
]

export function looksCritical(text: string): boolean {
  const folded = foldVi(text)
  return CRITICAL_CUES.some((c) => folded.includes(c))
}
