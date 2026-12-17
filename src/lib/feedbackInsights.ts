import type { Feedback, FeedbackAnalysis } from "./api/engage"
import {
  COMPLAINT_CUES,
  KB_VERSION,
  enrichWithKb,
  foldVi,
  severityLabel,
  severityTone,
  type KbEnrichedItem,
  type Severity,
} from "./feedbackKb"

export type AiSentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE"

export interface FeedbackItemInsight {
  feedbackId: string
  sentiment: AiSentiment
  confidence: number
  aspects: string[]
  aspectLabels: string[]
  overallLabel?: KbEnrichedItem["overallLabel"]
  issues?: { code: string; name: string; severity: Severity }[]
  maxSeverity?: Severity | null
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
  severity?: Severity
  issueCode?: string
}

export interface FeedbackInsightSummary {
  available: boolean
  analyzed: number
  withoutComment: number
  model?: string
  kbVersion?: string
  bySentiment: { positive: number; neutral: number; negative: number }
  mixedCount: number
  topAspects: AspectStat[]
  headline: string
  focus: string[]
  findings: InsightFinding[]
  strengths: string[]
  byId: Record<string, FeedbackItemInsight>
}

const SENTIMENT_LABEL: Record<AiSentiment, string> = {
  POSITIVE: "tích cực",
  NEUTRAL: "trung tính",
  NEGATIVE: "tiêu cực",
}

/** PhoBERT leaves many soft complaints (ồn, chờ hơi lâu…) as NEUTRAL — still surface them. */
function isAspectConcern(sentiment: AiSentiment, rating: number, text: string): boolean {
  if (sentiment === "NEGATIVE") return true
  if (sentiment === "POSITIVE") return false
  if (rating <= 3) return true
  const folded = ` ${foldVi(text)} `
  return COMPLAINT_CUES.some((c) => folded.includes(c))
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

function emptySummary(
  partial: Partial<FeedbackInsightSummary> &
    Pick<FeedbackInsightSummary, "headline" | "findings" | "focus" | "withoutComment">,
): FeedbackInsightSummary {
  return {
    available: false,
    analyzed: 0,
    model: undefined,
    kbVersion: KB_VERSION,
    bySentiment: { positive: 0, neutral: 0, negative: 0 },
    mixedCount: 0,
    topAspects: [],
    strengths: [],
    byId: {},
    ...partial,
  }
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
    findings.push({
      title: `Điểm thấp theo sao (${negative} đơn 1 sao, ${neutral} đơn 2–3 sao)`,
      detail:
        "Mô hình đọc chữ chưa sẵn sàng nên báo cáo dựa trên số sao. Các dòng có chữ ở mức ≤3 sao cần đọc tay và trả lời trước.",
      quotes: lowRows.slice(0, 3).map((r) => clipQuote(`${r.rating}★ — ${r.comment}`)),
      action: "Mở từng đánh giá ≤3 sao, xin lỗi ngắn và hỏi rõ món / ca / thời điểm để xử lý.",
      tone: negative > 0 ? "danger" : "warn",
      severity: negative > 0 ? "HIGH" : "MEDIUM",
    })
  }
  if (unansweredLow > 0) {
    findings.push({
      title: `${unansweredLow} đánh giá ≤3 sao chưa được quán trả lời`,
      detail: "Khách đã để điểm thấp nhưng chưa thấy phản hồi — dễ mất lòng và ảnh hưởng đánh giá sau này.",
      quotes: [],
      action: "Trả lời hết các đơn ≤3 sao trong ngày; ghi nhận lý do để bàn với ca trưởng.",
      tone: "warn",
      severity: "MEDIUM",
      issueCode: "OP012",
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

  return emptySummary({ headline, findings, focus, withoutComment })
}

/** Pure aggregation from analyze API + the feedback list that was sent (+ F&B KB post-process). */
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
  let mixedCount = 0
  const ratingById = new Map(rows.map((r) => [r.id, r.rating]))
  const aspectMap = new Map<
    string,
    AspectStat & { negIds: string[]; posIds: string[]; concernIds: string[]; recommendation?: string }
  >()
  const issueBuckets = new Map<
    string,
    { code: string; name: string; severity: Severity; ids: string[]; recommendation: string }
  >()

  const n = Math.min(commented.length, analysis.items.length)
  for (let i = 0; i < n; i++) {
    const row = commented[i]!
    const raw = analysis.items[i]!
    const enriched = enrichWithKb(row.text, {
      sentiment: raw.sentiment,
      confidence: raw.confidence,
      aspects: raw.aspects ?? [],
      aspectLabels: raw.aspectLabels,
    })
    const sentiment = enriched.sentiment
    if (sentiment === "POSITIVE") bySentiment.positive += 1
    else if (sentiment === "NEGATIVE") bySentiment.negative += 1
    else bySentiment.neutral += 1
    if (enriched.overallLabel === "MIXED") mixedCount += 1

    const rating = ratingById.get(row.id) ?? 3
    const concern = isAspectConcern(sentiment, rating, row.text)
    const labels = enriched.aspectLabels.length
      ? enriched.aspectLabels
      : raw.aspectLabels?.length
        ? raw.aspectLabels
        : (raw.aspects ?? [])

    for (const label of labels) {
      const key = label.trim()
      if (!key) continue
      const cur = aspectMap.get(key) ?? {
        label: key,
        count: 0,
        negativeCount: 0,
        negIds: [],
        posIds: [],
        concernIds: [],
        recommendation: enriched.recommendation,
      }
      cur.count += 1
      if (sentiment === "NEGATIVE") {
        cur.negativeCount += 1
        cur.negIds.push(row.id)
      } else if (sentiment === "POSITIVE") {
        cur.posIds.push(row.id)
      }
      if (concern) cur.concernIds.push(row.id)
      if (!cur.recommendation) cur.recommendation = enriched.recommendation
      aspectMap.set(key, cur)
    }

    for (const iss of enriched.issues) {
      if (sentiment === "POSITIVE" && iss.severity !== "CRITICAL") continue
      const b = issueBuckets.get(iss.code) ?? {
        code: iss.code,
        name: iss.name,
        severity: iss.severity,
        ids: [],
        recommendation: iss.recommendation,
      }
      b.ids.push(row.id)
      issueBuckets.set(iss.code, b)
    }

    byId[row.id] = {
      feedbackId: row.id,
      sentiment,
      confidence: enriched.confidence,
      aspects: enriched.aspectCodes,
      aspectLabels: labels,
      overallLabel: enriched.overallLabel,
      issues: enriched.issues.map((x) => ({ code: x.code, name: x.name, severity: x.severity })),
      maxSeverity: enriched.maxSeverity,
    }
  }

  const analyzed = n
  const topAspects = [...aspectMap.values()]
    .sort((a, b) => b.count - a.count || b.negativeCount - a.negativeCount)
    .slice(0, 6)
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
  let headline = `AI đã đọc ${analyzed} góp ý chữ${modelNote} (KB ${KB_VERSION}). Phân bổ cảm xúc: ${parts.join(", ")}.`
  if (mixedCount > 0) {
    headline += ` ${mixedCount} dòng có sắc thái kết hợp (ví dụ ngon nhưng chờ lâu).`
  }
  if (topAspects[0]) {
    headline += ` Chủ đề nhắc nhiều nhất là «${topAspects[0].label}» (${topAspects[0].count}/${analyzed} dòng).`
  }
  const concernAspects = [...aspectMap.values()].filter((a) => a.concernIds.length > 0)
  const concernTotal = concernAspects.reduce((s, a) => s + a.concernIds.length, 0)
  if (bySentiment.negative > 0) {
    headline += ` Có ${bySentiment.negative} góp ý mang sắc thái tiêu cực — phần dưới liệt kê nguyên văn và việc cần làm.`
  } else if (concernTotal > 0) {
    headline += ` Có ${concernAspects.length} chủ đề khách nhắc theo hướng cần cải thiện (ồn, chờ, giá…) dù AI gắn trung tính — xem nguyên văn bên dưới.`
  } else if (bySentiment.positive >= analyzed * 0.6) {
    headline += " Phần lớn khách đang khen; vẫn nên trả lời các điểm trung tính / chưa phản hồi."
  }

  const findings: InsightFinding[] = []

  // Critical / operational issues first (evidence-based)
  const rankedIssues = [...issueBuckets.values()].sort((a, b) => {
    const rank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 }
    return rank[b.severity] - rank[a.severity] || b.ids.length - a.ids.length
  })
  for (const iss of rankedIssues.slice(0, 4)) {
    const quotes: string[] = []
    for (const id of iss.ids) {
      const row = commented.find((c) => c.id === id)
      if (row) quotes.push(clipQuote(row.text))
      if (quotes.length >= 3) break
    }
    findings.push({
      title: `${iss.code} · ${iss.name} (${iss.ids.length} góp ý · mức ${severityLabel(iss.severity)})`,
      detail:
        iss.severity === "CRITICAL"
          ? "Cảnh báo cần người xác minh — AI không tự kết luận sự cố sức khỏe / an toàn thực phẩm."
          : `KB gắn mã vận hành ${iss.code} từ bằng chứng trong góp ý (không suy diễn nguyên nhân nếu chưa đủ dữ liệu).`,
      quotes,
      action: iss.recommendation,
      tone: severityTone(iss.severity),
      severity: iss.severity,
      issueCode: iss.code,
    })
  }

  const hot = [...aspectMap.values()]
    .filter((a) => a.concernIds.length > 0)
    .sort(
      (a, b) =>
        b.concernIds.length - a.concernIds.length ||
        b.negativeCount - a.negativeCount ||
        b.count - a.count,
    )
    .slice(0, 4)

  for (const a of hot) {
    if (findings.length >= 6) break
    // Skip if an issue finding already covers the same quotes heavily
    const concernSet = new Set(a.concernIds)
    const quotes: string[] = []
    for (const row of commented) {
      if (!concernSet.has(row.id)) continue
      const insight = byId[row.id]
      if (!insight) continue
      // Never pad complaint findings with praise (e.g. «phục vụ nhanh, sẽ quay lại»).
      if (insight.sentiment === "POSITIVE") continue
      if (!insight.aspectLabels.includes(a.label) && !insight.aspects.includes(a.label)) continue
      quotes.push(clipQuote(row.text))
      if (quotes.length >= 3) break
    }
    const hard = a.negativeCount
    const soft = a.concernIds.length - hard
    const title =
      hard > 0
        ? `${a.label}: ${hard}/${a.count} góp ý tiêu cực` +
          (soft > 0 ? `, thêm ${soft} dòng trung tính cần xem` : ` (${Math.round((hard / a.count) * 100)}%)`)
        : `${a.label}: ${a.concernIds.length} góp ý cần xem (phàn nàn nhẹ / AI gắn trung tính)`
    const sev: Severity = hard >= 2 ? "HIGH" : "MEDIUM"
    findings.push({
      title,
      detail:
        quotes.length > 0
          ? `Khách nhắc «${a.label}». PhoBERT + KB đối chiếu từ điển F&B; nguyên văn bên dưới để quản lý xử lý có bằng chứng.`
          : `Khách gắn chủ đề «${a.label}» nhưng câu chữ ngắn — vẫn nên kiểm tra ca gần đây.`,
      quotes,
      action: a.recommendation ?? `Ưu tiên kiểm tra quy trình liên quan «${a.label}» và trả lời từng khách đã góp ý.`,
      tone: severityTone(sev),
      severity: sev,
    })
  }

  const bareNeg = commented.filter(
    (c) => byId[c.id]?.sentiment === "NEGATIVE" && (byId[c.id]?.aspectLabels.length ?? 0) === 0,
  )
  if (bareNeg.length > 0 && findings.length < 6) {
    findings.push({
      title: `${bareNeg.length} góp ý tiêu cực chưa gắn chủ đề rõ`,
      detail: "AI/KB chưa tách được khía cạnh (câu quá chung). Vẫn nên đọc và trả lời.",
      quotes: bareNeg.slice(0, 3).map((c) => clipQuote(c.text)),
      action: "Trả lời xin lỗi ngắn, hỏi khách muốn cải thiện món / phục vụ / không gian / tốc độ khâu nào.",
      tone: "warn",
      severity: "MEDIUM",
    })
  }

  const unansweredLow = rows.filter((r) => r.rating <= 3 && !r.reply?.trim())
  if (unansweredLow.length > 0) {
    findings.push({
      title: `${unansweredLow.length} đánh giá ≤3 sao chưa có câu trả lời của quán`,
      detail: "Điểm thấp mà im lặng dễ làm khách nghĩ quán không lắng nghe — trả lời công khai trên ứng dụng của họ.",
      quotes: unansweredLow
        .filter((r) => r.comment.trim())
        .slice(0, 3)
        .map((r) => clipQuote(`${r.rating}★ — ${r.comment}`)),
      action: "Soạn trả lời cho từng đơn ≤3 sao trong hôm nay; ghi nhận lý do vào sổ ca nếu cần đào tạo.",
      tone: "warn",
      severity: "MEDIUM",
      issueCode: "OP012",
    })
  }

  const strengths: string[] = []
  const praise = quotesFor(commented, byId, { sentiment: "POSITIVE", limit: 4 })
  for (const q of praise) strengths.push(q)
  const praiseAspects = [...aspectMap.values()]
    .filter((a) => a.posIds.length > 0 && a.negativeCount === 0 && a.concernIds.length === 0)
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
      severity: "LOW",
    })
  }

  if (withoutComment > 0) {
    findings.push({
      title: `${withoutComment} phản hồi chỉ có sao, không có chữ`,
      detail: "AI không đọc được các dòng không có góp ý chữ — chỉ dựa được vào số sao.",
      quotes: [],
      action: "Khi trả lời hoặc trên hóa đơn/QR, nhắc khách viết thêm 1 câu để lần sau phân tích sâu hơn.",
      tone: "ok",
      severity: "LOW",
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
    kbVersion: KB_VERSION,
    bySentiment,
    mixedCount,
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
