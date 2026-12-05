/** Client-side Vietnamese feedback cues when PhoBERT /ai/feedback/analyze is unavailable. */

export type RuleSentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE"

const ASPECTS = ["drink", "service", "price", "ambience", "speed"] as const
const ASPECT_LABEL: Record<(typeof ASPECTS)[number], string> = {
  drink: "Đồ uống",
  service: "Phục vụ",
  price: "Giá",
  ambience: "Không gian",
  speed: "Tốc độ",
}

const ASPECT_CUES: Record<(typeof ASPECTS)[number], [string[], string[]]> = {
  drink: [
    ["ngon", "thom", "dam da", "vua mieng", "chuan vi", "beo ngay", "tuyet", "xin", "ok mon", "dung vi", "do uong"],
    ["nhat", "dang gat", "chua", "loi", "mui la", "pha sai", "qua ngot", "qua dang", "khong ngon", "te"],
  ],
  service: [
    ["than thien", "nhiet tinh", "lich su", "chu dao", "tan tinh", "de thuong", "vui ve", "phuc vu tot"],
    ["kho chiu", "coc loc", "thieu chuyen nghiep", "mac ke", "thai do", "cau kinh", "phuc vu kem", "phuc vu te"],
  ],
  price: [
    ["hop ly", "dang tien", "gia mem", "re", "uu dai", "sinh vien"],
    ["dat", "gia cao", "hoi cao", "phu thu", "khong dang", "chay hang gia", "mac"],
  ],
  ambience: [
    ["khong gian", "am cung", "sach se", "dep", "yen tinh", "view", "thoai mai", "mat me"],
    ["on ao", "ban", "chat choi", "nong buc", "ve sinh do", "nhieu ruoi", "nhac to"],
  ],
  speed: [
    ["nhanh", "khong phai cho", "ra do nhanh", "cho chua"],
    ["cham", "cho lau", "doi lau", "lau moi", "qua cham", "cho mai", "hoi cham"],
  ],
}

const POS = ["tot", "hay", "tuyet", "hai long", "se quay lai", "recommend", "ung ho", "xin", "5 sao", "5*", "rat ok", "qua ok", "thich", "tuyet voi", "xuat sac"]
const NEG = ["te", "do", "that vong", "khong hai long", "khong quay lai", "1 sao", "2 sao", "toi", "chem", "lua", "ao", "kem", "chan", "buc xuc", "tuc"]
const TOPIC: Record<(typeof ASPECTS)[number], string[]> = {
  drink: ["do uong", "ca phe", "tra ", "latte", "tra sua", "bac xiu"],
  service: ["phuc vu", "nhan vien", "thu ngan", "barista"],
  price: ["gia ", "gia.", "tien"],
  ambience: ["quan ", "khong gian", "cho ngoi"],
  speed: ["cho ", "doi ", "len mon", "ra mon"],
}

function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
}

function hits(folded: string, cues: string[]): number {
  return cues.reduce((n, c) => n + (folded.includes(c) ? 1 : 0), 0)
}

function one(text: string) {
  const folded = fold(text || "")
  const aspects: (typeof ASPECTS)[number][] = []
  let aspectScore = 0
  for (const aspect of ASPECTS) {
    const [pos, neg] = ASPECT_CUES[aspect]
    const p = hits(folded, pos)
    const n = hits(folded, neg)
    if (p || n) {
      aspects.push(aspect)
      aspectScore += p - n
    }
  }
  for (const aspect of ASPECTS) {
    if (!aspects.includes(aspect) && TOPIC[aspect].some((w) => folded.includes(w))) aspects.push(aspect)
  }
  const score = aspectScore + hits(folded, POS) - hits(folded, NEG)
  let sentiment: RuleSentiment
  let confidence: number
  if (score >= 1) {
    sentiment = "POSITIVE"
    confidence = Math.min(0.55 + 0.08 * score, 0.85)
  } else if (score <= -1) {
    sentiment = "NEGATIVE"
    confidence = Math.min(0.55 + 0.08 * Math.abs(score), 0.85)
  } else {
    sentiment = "NEUTRAL"
    confidence = aspects.length || folded ? 0.5 : 0.4
  }
  return {
    sentiment,
    confidence: Math.round(confidence * 1000) / 1000,
    aspects,
    aspectLabels: aspects.map((a) => ASPECT_LABEL[a]),
  }
}

/** Same shape as `/feedback/analyze` when PhoBERT weights are missing on Railway. */
export function rulesAnalyzeFeedback(texts: string[]) {
  const t0 = performance.now()
  return {
    available: true as const,
    items: texts.map(one),
    latencyMs: Math.round(performance.now() - t0),
    model: "rules-vi-v1",
  }
}
