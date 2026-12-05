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

/** One topic/issue block for the manager report — includes real customer quotes. */
export interface InsightFinding {
  title: string
  detail: string
  quotes: string[]
  action: string
  tone: "danger" | "warn" | "ok"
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
  /** Concrete improvement actions (legacy list; prefer `findings` when present). */
  focus: string[]
  /** Detailed topic findings with quotes + next steps. */
  findings: InsightFinding[]
  /** Praise lines worth repeating in training / replies. */
  strengths: string[]
  byId: Record<string, FeedbackItemInsight>
}

const SENTIMENT_LABEL: Record<AiSentiment, string> = {
  POSITIVE: "tích cực",
  NEUTRAL: "trung tính",
  NEGATIVE: "tiêu cực",
}

const ASPECT_ACTION: Record<string, string> = {
  "Đồ uống": "Rà soát công thức / máy pha ở các ca đông; thử lại vị các món khách nhắc và chỉnh nếu lệch chuẩn.",
  "Phục vụ": "Nhắc ca về thái độ chào hỏi và tốc độ phản hồi; ưu tiên trả lời trực tiếp các góp ý này trên trang Phản hồi.",
  "Giá": "Đối chiếu giá / size / khuyến mãi với quán cạnh; nếu giữ giá thì giải thích rõ giá trị (size, topping, combo) khi trả lời khách.",
  "Không gian": "Kiểm tra ồn, chỗ ngồi, vệ sinh, nhạc; ghi nhận khung giờ khách phàn nàn để điều chỉnh.",
  "Tốc độ": "Theo dõi thời gian chờ lúc cao điểm; cân nhắc thêm người hoặc ưu tiên mang đi khi hàng dài.",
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

function clipQuote(text: string, max = 120): string {
  const t = text.replace(/\s+/g, " ").trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1).trim()}…`
}

function quotesFor(
  commented: { id: string; text: string }[],
  byId: Record<string, FeedbackItemInsight>,
  opts: { label?: string; sentiment?: AiSentiment; limit?: number },
): string[] {
  const limit = opts.limit ?? 3
  const out: string[] = []
  for (const row of commented) {
    const insight = byId[row.id]
    if (!insight) continue
    if (opts.sentiment && insight.sentiment !== opts.sentiment) continue
    if (opts.label && !insight.aspectLabels.includes(opts.label) && !insight.aspects.includes(opts.label)) continue
    out.push(clipQuote(row.text))
    if (out.length >= limit) break
  }
  return out
}

/** When PhoBERT is down: still brief the manager from star ratings + unanswered replies. */
function starBasedBrief(rows: Feedback[], withoutComment: number): FeedbackInsightSummary {
  const positive = rows.filter((r) => groupOf(r.rating) === "positive").length
  const neutral = rows.filter((r) => groupOf(r.rating) === "neutral").length
  const negative = rows.filter((r) => groupOf(r.rating) === "negative").length
  const unansweredLow = rows.filter((r) => r.rating <= 3 && !r.reply?.trim()).length
  const avg = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : 0
  const lowRows = rows.filter((r) => r.rating <= 3 && r.comment.trim())

  const findings: InsightFinding[] = []
  if (negative > 0 || neutral > 0) {
    const quotes = lowRows.slice(0, 3).map((r) => clipQuote(`${r.rating}★ — ${r.comment}`))
    findings.push({
      title: `Điểm thấp theo sao (${negative} đơn 1 sao, ${neutral} đơn 2–3 sao)`,
      detail:
        "Mô hình đọc chữ chưa sẵn sàng nên báo cáo dựa trên số sao. Các dòng có chữ ở mức ≤3 sao cần đọc tay và trả lời trước.",
      quotes,
      action: "Mở từng đánh giá ≤3 sao, xin lỗi ngắn và hỏi rõ món / ca / thời điểm để xử lý.",
      tone: negative > 0 ? "danger" : "warn",
    })
  }
  if (unansweredLow > 0) {
    findings.push({
      title: `${unansweredLow} đánh giá ≤3 sao chưa được quán trả lời`,
      detail: "Khách đã để điểm thấp nhưng chưa thấy phản hồi — dễ mất lòng và ảnh hưởng đánh giá sau này.",
      quotes: [],
      action: "Trả lời hết các đơn ≤3 sao trong ngày; ghi nhận lý do để bàn với ca trưởng.",
      tone: "warn",
    })
  }

  const focus = findings.map((f) => `${f.title}: ${f.action}`)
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
    findings,
    strengths: [],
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
  const aspectMap = new Map<string, AspectStat & { negIds: string[]; posIds: string[] }>()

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
      const cur = aspectMap.get(key) ?? { label: key, count: 0, negativeCount: 0, negIds: [], posIds: [] }
      cur.count += 1
      if (sentiment === "NEGATIVE") {
        cur.negativeCount += 1
        cur.negIds.push(row.id)
      } else if (sentiment === "POSITIVE") {
        cur.posIds.push(row.id)
      }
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
    .map(({ label, count, negativeCount }) => ({ label, count, negativeCount }))

  const parts = [
    toneOf("tích cực", bySentiment.positive, analyzed),
    toneOf("trung tính", bySentiment.neutral, analyzed),
    toneOf("tiêu cực", bySentiment.negative, analyzed),
  ].filter(Boolean)

  const modelNote =
    analysis.model && !/phobert/i.test(analysis.model)
      ? ` (bộ gán nhãn ${analysis.model}; gắn PhoBERT ONNX để chính xác hơn)`
      : ""
  let headline = `AI đã đọc ${analyzed} góp ý chữ${modelNote}. Phân bổ cảm xúc: ${parts.join(", ")}.`
  if (topAspects[0]) {
    headline += ` Chủ đề nhắc nhiều nhất là «${topAspects[0].label}» (${topAspects[0].count}/${analyzed} dòng).`
  }
  if (bySentiment.negative > 0) {
    headline += ` Có ${bySentiment.negative} góp ý mang sắc thái tiêu cực — phần dưới liệt kê nguyên văn và việc cần làm.`
  } else if (bySentiment.positive >= analyzed * 0.6) {
    headline += " Phần lớn khách đang khen; vẫn nên trả lời các điểm trung tính / chưa phản hồi."
  }

  const findings: InsightFinding[] = []
  const hot = [...aspectMap.values()]
    .filter((a) => a.negativeCount > 0)
    .sort((a, b) => b.negativeCount - a.negativeCount || b.count - a.count)
    .slice(0, 4)

  for (const a of hot) {
    const quotes = quotesFor(commented, byId, { label: a.label, sentiment: "NEGATIVE", limit: 3 })
    // Also include neutrals mentioning the aspect if few negatives
    if (quotes.length < 2) {
      for (const q of quotesFor(commented, byId, { label: a.label, limit: 3 })) {
        if (!quotes.includes(q)) quotes.push(q)
        if (quotes.length >= 3) break
      }
    }
    const pct = Math.round((a.negativeCount / a.count) * 100)
    findings.push({
      title: `${a.label}: ${a.negativeCount}/${a.count} góp ý tiêu cực (${pct}%)`,
      detail:
        quotes.length > 0
          ? `Khách đang nhắc «${a.label}» với sắc thái xấu. Dưới đây là nguyên văn (rút gọn) để quản lý nắm đúng vấn đề, không chỉ đếm số.`
          : `Khách gắn chủ đề «${a.label}» với cảm xúc tiêu cực nhưng câu chữ ngắn — vẫn nên kiểm tra ca gần đây.`,
      quotes,
      action: ASPECT_ACTION[a.label] ?? `Ưu tiên kiểm tra quy trình liên quan «${a.label}» và trả lời từng khách đã góp ý.`,
      tone: a.negativeCount >= 2 || pct >= 40 ? "danger" : "warn",
    })
  }

  // Negative comments with no aspect still matter
  const bareNeg = commented.filter((c) => byId[c.id]?.sentiment === "NEGATIVE" && (byId[c.id]?.aspectLabels.length ?? 0) === 0)
  if (bareNeg.length > 0 && findings.length < 4) {
    findings.push({
      title: `${bareNeg.length} góp ý tiêu cực chưa gắn chủ đề rõ`,
      detail: "AI chưa tách được khía cạnh (câu quá chung). Vẫn nên đọc và trả lời để giữ quan hệ với khách.",
      quotes: bareNeg.slice(0, 3).map((c) => clipQuote(c.text)),
      action: "Trả lời xin lỗi ngắn, hỏi khách muốn cải thiện món / phục vụ / không gian / tốc độ khâu nào.",
      tone: "warn",
    })
  }

  const unansweredLow = rows.filter((r) => r.rating <= 3 && !r.reply?.trim())
  if (unansweredLow.length > 0) {
    findings.push({
      title: `${unansweredLow.length} đánh giá ≤3 sao chưa có câu trả lời của quán`,
      detail: "Điểm thấp mà im lặng dễ làm khách nghĩ quán không lắng nghe — trả lời công khai trên app của họ.",
      quotes: unansweredLow
        .filter((r) => r.comment.trim())
        .slice(0, 3)
        .map((r) => clipQuote(`${r.rating}★ — ${r.comment}`)),
      action: "Soạn trả lời cho từng đơn ≤3 sao trong hôm nay; ghi nhận lý do vào sổ ca nếu cần đào tạo.",
      tone: "warn",
    })
  }

  const strengths: string[] = []
  const praise = quotesFor(commented, byId, { sentiment: "POSITIVE", limit: 4 })
  for (const q of praise) strengths.push(q)
  const praiseAspects = [...aspectMap.values()]
    .filter((a) => a.posIds.length > 0 && a.negativeCount === 0)
    .sort((a, b) => b.posIds.length - a.posIds.length)
    .slice(0, 2)
  for (const a of praiseAspects) {
    const qs = quotesFor(commented, byId, { label: a.label, sentiment: "POSITIVE", limit: 1 })
    if (qs[0]) strengths.push(`${a.label}: «${qs[0]}»`)
  }

  if (findings.length === 0 && bySentiment.positive >= analyzed * 0.6) {
    findings.push({
      title: "Khách đang khen nhiều — giữ nhịp hiện tại",
      detail: `Trong ${analyzed} góp ý chữ, ${bySentiment.positive} mang sắc thái tích cực. Dùng câu khen để đào tạo ca mới và trả lời lịch sự các đơn còn lại.`,
      quotes: praise.slice(0, 3),
      action: "Giữ chất lượng pha chế / phục vụ; trả lời nhanh các góp ý trung tính để chốt trải nghiệm tốt.",
      tone: "ok",
    })
  }

  if (withoutComment > 0) {
    findings.push({
      title: `${withoutComment} phản hồi chỉ có sao, không có chữ`,
      detail: "AI không đọc được các dòng không có góp ý chữ — chỉ dựa được vào số sao.",
      quotes: [],
      action: "Khi trả lời hoặc trên hóa đơn/QR, nhắc khách viết thêm 1 câu để lần sau phân tích sâu hơn.",
      tone: "ok",
    })
  }

  const focus = findings.map((f) => {
    const q = f.quotes[0] ? ` Ví dụ: «${f.quotes[0]}».` : ""
    return `${f.title} — ${f.action}${q}`
  })

  return {
    available: true,
    analyzed,
    withoutComment,
    model: analysis.model,
    bySentiment,
    topAspects,
    headline,
    focus,
    findings,
    strengths: [...new Set(strengths)].slice(0, 5),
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
