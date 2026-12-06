import { foldVi, includesCue, looksCritical, matchCues, type CueHit } from "./dictionary"
import {
  ASPECT_RECOMMENDATION,
  ISSUES,
  type IssueCode,
  type Severity,
} from "./issues"
import {
  ASPECT_NAME,
  KB_VERSION,
  PHOBERT_TO_KB,
  type AspectCode,
  labelOf,
} from "./taxonomy"
import {
  hasPositiveContextBlock,
  reviewStatusFor,
  severityForIssue,
  softenRecommendation,
  type ReviewStatus,
} from "./validate"

type AiSentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE"

export { KB_VERSION }

export interface KbIssueHit {
  code: IssueCode
  name: string
  severity: Severity
  evidence: string
  recommendation: string
  requiresHumanReview: boolean
  reviewStatus: ReviewStatus
}

export interface KbAspectHit {
  aspect: AspectCode
  label: string
  sentiment: AiSentiment
  evidence: string
}

export interface KbEnrichedItem {
  sentiment: AiSentiment
  /** Business overall: MIXED when cues conflict across aspects. */
  overallLabel: "POSITIVE" | "NEGATIVE" | "NEUTRAL" | "MIXED"
  confidence: number
  aspectCodes: AspectCode[]
  aspectLabels: string[]
  /** Clause-level aspect hits with evidence snippets (KB §22.2). */
  analysis: KbAspectHit[]
  issues: KbIssueHit[]
  maxSeverity: Severity | null
  recommendation: string
  reviewStatus: ReviewStatus
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)]
}

function bumpSeverity(a: Severity, b: Severity): Severity {
  const rank: Record<Severity, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 }
  return rank[b] > rank[a] ? b : a
}

function mapPhoBertAspects(aspects: string[], labels: string[]): AspectCode[] {
  const out: AspectCode[] = []
  for (const a of [...aspects, ...labels]) {
    const code = PHOBERT_TO_KB[a]
    if (code) out.push(code)
  }
  return uniq(out)
}

function refineFromCues(codes: AspectCode[], hits: CueHit[], sentiment: AiSentiment): AspectCode[] {
  const next = [...codes]
  for (const h of hits) {
    // KB §22.1: do not add negative cleanliness/etc. aspects onto clear praise.
    if (sentiment === "POSITIVE" && h.polarity === "neg") continue
    if (!next.includes(h.code)) next.push(h.code)
  }
  return uniq(next)
}

function buildAnalysis(hits: CueHit[], text: string): KbAspectHit[] {
  const byCode = new Map<AspectCode, KbAspectHit>()
  for (const h of hits) {
    const sentiment: AiSentiment = h.polarity === "pos" ? "POSITIVE" : "NEGATIVE"
    const prev = byCode.get(h.code)
    if (!prev) {
      byCode.set(h.code, {
        aspect: h.code,
        label: labelOf(h.code),
        sentiment,
        evidence: h.cue,
      })
      continue
    }
    // Prefer keeping NEGATIVE evidence if both polarities appear (mixed clause).
    if (prev.sentiment === "POSITIVE" && sentiment === "NEGATIVE") {
      byCode.set(h.code, { ...prev, sentiment, evidence: h.cue })
    }
  }
  if (byCode.size === 0 && text.trim()) {
    return []
  }
  return [...byCode.values()]
}

function detectIssues(
  folded: string,
  codes: AspectCode[],
  critical: boolean,
  sentiment: AiSentiment,
): KbIssueHit[] {
  const hits: KbIssueHit[] = []
  if (critical) {
    hits.push({
      code: "OP_CRITICAL",
      name: "Cảnh báo an toàn thực phẩm / sức khỏe",
      severity: "CRITICAL",
      evidence: "Phản ánh có dấu hiệu dị vật / sức khỏe — cần người xác minh, AI không kết luận sự cố.",
      recommendation: "Chuyển quản lý / ca trưởng xác minh ngay; tạm dừng món liên quan nếu cần.",
      requiresHumanReview: true,
      reviewStatus: "NEEDS_REVIEW",
    })
  }
  // Praise must not become operational complaints (KB §22.3 example: bạn bè ≠ bẩn).
  if (sentiment === "POSITIVE" && !critical) return hits

  for (const def of ISSUES) {
    if (def.cues.length === 0) continue
    const cue = def.cues.find((c) => includesCue(folded, c))
    if (!cue) continue
    if (def.aspects.length && !def.aspects.some((a) => codes.includes(a))) {
      if (!codes.includes(def.aspects[0]!)) continue
    }
    // KB §22.5 context validation
    if (hasPositiveContextBlock(folded, def.code)) continue

    const severity = severityForIssue(def.code, def.defaultSeverity, folded, cue)
    const recommendation = softenRecommendation(def.code, severity, def.recommendation)
    hits.push({
      code: def.code,
      name: def.name,
      severity,
      evidence: cue.trim(),
      recommendation,
      requiresHumanReview: severity === "CRITICAL" || severity === "HIGH",
      reviewStatus: severity === "CRITICAL" || severity === "HIGH" ? "NEEDS_REVIEW" : "AUTO_APPROVED",
    })
  }
  return hits
}

function pickRecommendation(codes: AspectCode[], issues: KbIssueHit[]): string {
  if (issues[0]) return issues[0].recommendation
  for (const c of codes) {
    const r = ASPECT_RECOMMENDATION[c]
    if (r) return r
  }
  return ASPECT_RECOMMENDATION.OVERALL!
}

function overallFrom(sentiment: AiSentiment, hits: CueHit[]): KbEnrichedItem["overallLabel"] {
  const hasPos = hits.some((h) => h.polarity === "pos")
  const hasNeg = hits.some((h) => h.polarity === "neg")
  if (hasPos && hasNeg) return "MIXED"
  if (sentiment === "POSITIVE" && hasNeg) return "MIXED"
  if (sentiment === "NEGATIVE" && hasPos) return "MIXED"
  return sentiment
}

/** Post-process one PhoBERT / rules item with AICOS F&B Knowledge Base v2. */
export function enrichWithKb(
  text: string,
  item: {
    sentiment: AiSentiment
    confidence: number
    aspects: string[]
    aspectLabels?: string[]
  },
): KbEnrichedItem {
  const hits = matchCues(text)
  const folded = ` ${foldVi(text)} `
  const critical = looksCritical(text)
  let codes = mapPhoBertAspects(item.aspects ?? [], item.aspectLabels ?? [])
  codes = refineFromCues(codes, hits, item.sentiment)
  if (codes.length === 0 && hits.length) {
    codes = uniq(
      hits
        .filter((h) => !(item.sentiment === "POSITIVE" && h.polarity === "neg"))
        .map((h) => h.code),
    )
  }

  const analysis = buildAnalysis(
    hits.filter((h) => !(item.sentiment === "POSITIVE" && h.polarity === "neg")),
    text,
  )
  const issues = detectIssues(folded, codes, critical, item.sentiment)
  let maxSeverity: Severity | null = null
  for (const iss of issues) {
    maxSeverity = maxSeverity ? bumpSeverity(maxSeverity, iss.severity) : iss.severity
  }
  // KB §22.4: no severity without an operational issue
  if (issues.length === 0) maxSeverity = null

  const overallLabel = overallFrom(item.sentiment, hits.filter((h) => !(item.sentiment === "POSITIVE" && h.polarity === "neg")))
  const status = reviewStatusFor({
    issueCount: issues.length,
    maxSeverity,
    mixed: overallLabel === "MIXED",
    confidence: item.confidence,
  })

  return {
    sentiment: item.sentiment,
    overallLabel,
    confidence: item.confidence,
    aspectCodes: codes,
    aspectLabels: codes.map(labelOf),
    analysis,
    issues,
    maxSeverity,
    recommendation: pickRecommendation(codes, issues),
    reviewStatus: status,
  }
}

export function kbAspectTitle(code: AspectCode): string {
  return ASPECT_NAME[code]
}
