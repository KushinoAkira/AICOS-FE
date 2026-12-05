import type { Feedback, FeedbackAnalysis } from "./api/engage"

export type AiSentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE"

export interface FeedbackItemInsight {
  feedbackId: string
  sentiment: AiSentiment
  confidence: number
  aspects: string[]
  aspectLabels: string[]
}

export interface AspectStat {
  label: string
  count: number
  negativeCount: number
}

export interface FeedbackInsightSummary {
  available: boolean
  analyzed: number
  withoutComment: number
  model?: string
  bySentiment: { positive: number; neutral: number; negative: number }
  topAspects: AspectStat[]
  /** Short brief for the manager / brand owner. */
  headline: string
  /** Concrete improvement actions derived from the comments (or stars when AI is off). */
  focus: string[]
  byId: Record<string, FeedbackItemInsight>
}

const SENTIMENT_LABEL: Record<AiSentiment, string> = {
  POSITIVE: "tích cực",
  NEUTRAL: "trung tính",
  NEGATIVE: "tiêu cực",
}

/** Comments only, newest first, capped for `/feedback/analyze` (max 100). */
export function commentsForAnalyze(rows: Feedback[], limit = 100): { id: string; text: string }[] {
  return rows
    .filter((r) => r.comment.trim().length > 0)
    .slice(0, limit)
    .map((r) => ({ id: r.id, text: r.comment.trim() }))
}

function toneOf(label: string, n: number, total: number): string {
  if (total === 0) return ""
  const pct = Math.round((n / total) * 100)
  return `${n} ${label} (${pct}%)`
}

function groupOf(rating: number): "positive" | "neutral" | "negative" {
  if (rating >= 4) return "positive"
  if (rating >= 2) return "neutral"
  return "negative"
}

/** When PhoBERT is down: still brief the manager from star ratings + unanswered replies. */
function starBasedBrief(rows: Feedback[], withoutComment: number): FeedbackInsightSummary {
  const positive = rows.filter((r) => groupOf(r.rating) === "positive").length
  const neutral = rows.filter((r) => groupOf(r.rating) === "neutral").length
  const negative = rows.filter((r) => groupOf(r.rating) === "negative").length
  const unansweredLow = rows.filter((r) => r.rating <= 3 && !r.reply?.trim()).length
  const avg = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : 0

  const focus: string[] = []
  if (negative > 0) {
    focus.push(`${negative} phản hồi 1 sao — đọc từng dòng và trả lời khách trước.`)
  }
  if (neutral > 0) {
    focus.push(`${neutral} phản hồi 2–3 sao — hỏi thêm lý do (vị, tốc độ, phục vụ) khi trả lời.`)
  }
  if (unansweredLow > 0) {
    focus.push(`${unansweredLow} đánh giá ≤3 sao chưa có câu trả lời của quán.`)
  }
  if (focus.length === 0 && positive > 0) {
    focus.push("Khách đang hài lòng theo sao — giữ ổn định pha chế / phục vụ và tận dụng câu khen khi trả lời.")
  }
  if (withoutComment === rows.length && rows.length > 0) {
    focus.push("Chưa có góp ý chữ — khuyến khích khách viết thêm khi đánh giá để AI phân tích sâu hơn.")
  } else if (withoutComment > 0) {
    focus.push(`${withoutComment} phản hồi chỉ có sao — AI chỉ phân tích được các dòng có chữ.`)
  }

  const headline =
    rows.length === 0
      ? "Chưa có phản hồi để tổng hợp."
      : withoutComment === rows.length
        ? `Có ${rows.length} phản hồi (điểm TB ${avg.toFixed(1)}★) nhưng khách chưa viết góp ý chữ để AI đọc.`
        : `Báo cáo nhanh theo sao: TB ${avg.toFixed(1)}★ trên ${rows.length} phản hồi (${positive} tích cực, ${neutral} trung tính, ${negative} tiêu cực). Mô hình AI đọc chữ chưa sẵn sàng — vẫn ưu tiên xử lý các điểm thấp.`

  return {
    available: false,
    analyzed: 0,
    withoutComment,
    bySentiment: { positive: 0, neutral: 0, negative: 0 },
    topAspects: [],
    headline,
    focus,
    byId: {},
  }
}

/** Pure aggregation from analyze API + the feedback list that was sent. */
export function summarizeFeedbackAnalysis(
  rows: Feedback[],
  analysis: FeedbackAnalysis | null | undefined,
  commented: { id: string; text: string }[],
): FeedbackInsightSummary {
  const withoutComment = rows.filter((r) => !r.comment.trim()).length
  if (!analysis?.available || !analysis.items?.length || commented.length === 0) {
    return starBasedBrief(rows, withoutComment)
  }

  const byId: Record<string, FeedbackItemInsight> = {}
  const bySentiment = { positive: 0, neutral: 0, negative: 0 }
  const aspectMap = new Map<string, AspectStat>()

  const n = Math.min(commented.length, analysis.items.length)
  for (let i = 0; i < n; i++) {
    const row = commented[i]!
    const item = analysis.items[i]!
    const sentiment = item.sentiment
    if (sentiment === "POSITIVE") bySentiment.positive += 1
    else if (sentiment === "NEGATIVE") bySentiment.negative += 1
    else bySentiment.neutral += 1

    const labels =
      item.aspectLabels?.length
        ? item.aspectLabels
        : (item.aspects ?? []).map((a) => a)
    for (const label of labels) {
      const key = label.trim()
      if (!key) continue
      const cur = aspectMap.get(key) ?? { label: key, count: 0, negativeCount: 0 }
      cur.count += 1
      if (sentiment === "NEGATIVE") cur.negativeCount += 1
      aspectMap.set(key, cur)
    }

    byId[row.id] = {
      feedbackId: row.id,
      sentiment,
      confidence: item.confidence,
      aspects: item.aspects ?? [],
      aspectLabels: labels,
    }
  }

  const analyzed = n
  const topAspects = [...aspectMap.values()]
    .sort((a, b) => b.count - a.count || b.negativeCount - a.negativeCount)
    .slice(0, 5)

  const parts = [
    toneOf("tích cực", bySentiment.positive, analyzed),
    toneOf("trung tính", bySentiment.neutral, analyzed),
    toneOf("tiêu cực", bySentiment.negative, analyzed),
  ].filter(Boolean)

  const modelNote =
    analysis.model && !/phobert/i.test(analysis.model)
      ? ` (bộ gán nhãn ${analysis.model}; gắn PhoBERT ONNX để chính xác hơn)`
      : ""
  let headline = `AI đã đọc ${analyzed} góp ý chữ${modelNote} và tổng hợp cho quản lý / chủ quán: ${parts.join(", ")}.`
  if (topAspects[0]) {
    headline += ` Chủ đề nhắc nhiều nhất: ${topAspects[0].label} (${topAspects[0].count}).`
  }

  const focus: string[] = []
  const hot = topAspects.filter((a) => a.negativeCount > 0).slice(0, 3)
  for (const a of hot) {
    focus.push(
      `${a.label}: ${a.negativeCount}/${a.count} góp ý mang sắc thái tiêu cực — ưu tiên kiểm tra ca / quy trình và trả lời khách.`,
    )
  }
  if (bySentiment.negative >= Math.max(2, Math.ceil(analyzed * 0.25))) {
    focus.push("Tỷ lệ góp ý tiêu cực khá cao — xem lại các đơn 1–2 sao chưa trả lời và rút kinh nghiệm pha chế / phục vụ.")
  }
  const unansweredLow = rows.filter((r) => r.rating <= 3 && !r.reply?.trim()).length
  if (unansweredLow > 0) {
    focus.push(`${unansweredLow} đánh giá ≤3 sao chưa có câu trả lời — nên phản hồi để khách thấy quán lắng nghe.`)
  }
  if (focus.length === 0 && bySentiment.positive >= analyzed * 0.6) {
    focus.push("Khách đang khen nhiều — giữ chất lượng và tận dụng câu khen khi trả lời / đào tạo ca mới.")
  }
  if (withoutComment > 0) {
    focus.push(`${withoutComment} phản hồi chỉ có sao, chưa có chữ — AI không phân tích được những dòng đó.`)
  }

  return {
    available: true,
    analyzed,
    withoutComment,
    model: analysis.model,
    bySentiment,
    topAspects,
    headline,
    focus,
    byId,
  }
}

export function sentimentTone(s: AiSentiment): "success" | "neutral" | "danger" {
  if (s === "POSITIVE") return "success"
  if (s === "NEGATIVE") return "danger"
  return "neutral"
}

export function sentimentLabel(s: AiSentiment): string {
  return SENTIMENT_LABEL[s]
}
