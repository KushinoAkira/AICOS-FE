/**
 * KB §22 — Evidence-based classification & false-positive prevention.
 * Dictionary cues only create candidates; context decides issues.
 */
import { foldVi, includesCue } from "./dictionary"
import type { IssueCode, Severity } from "./issues"
import type { AspectCode } from "./taxonomy"

export type ReviewStatus = "AUTO_APPROVED" | "NEEDS_REVIEW" | "REJECTED"

/** Positive / negation phrases that block a related issue (KB §22.5). */
const ISSUE_BLOCKERS: Partial<Record<IssueCode, string[]>> = {
  OP005: ["phuc vu nhanh", "ra mon nhanh", "khong phai doi", "khong phai cho", "khong doi lau", "khong cho lau"],
  OP006: ["nhiet tinh", "than thien", "de thuong", "chu dao"],
  OP007: ["sach se", "ban sach", "khong ban", "ve sinh tot", "thoang mat"],
  OP001: ["ngon", "chuan vi", "vua mieng", "dam da"],
  OP008: ["dung mon", "dung roi", "chinh xac"],
}

/** Mild waiting cues → LOW severity, no staffing leap (KB §22.4 / §22.10). */
const MILD_WAIT_CUES = ["cho hoi", "hoi lau", "hoi cham", "doi hoi"]

export function hasPositiveContextBlock(folded: string, issueCode: IssueCode): boolean {
  const blockers = ISSUE_BLOCKERS[issueCode] ?? []
  return blockers.some((b) => includesCue(folded, b))
}

/** Soften severity from cue strength; never invent HIGH from a soft phrase alone. */
export function severityForIssue(
  issueCode: IssueCode,
  defaultSeverity: Severity,
  folded: string,
  evidenceCue: string,
): Severity {
  if (issueCode === "OP005" && MILD_WAIT_CUES.some((c) => folded.includes(c) || evidenceCue.includes(c.trim()))) {
    return "LOW"
  }
  if (issueCode === "OP005" && /hoi|kha /.test(evidenceCue)) return "LOW"
  return defaultSeverity
}

/** Soft recommendation when evidence is mild — no staffing causation from one line. */
export function softenRecommendation(issueCode: IssueCode, severity: Severity, base: string): string {
  if (issueCode === "OP005" && (severity === "LOW" || severity === "MEDIUM")) {
    return "Theo dõi thêm thời gian xử lý đơn / pha chế trước khi kết luận thiếu nhân sự; trả lời khách nếu điểm ≤3 sao."
  }
  return base
}

export function reviewStatusFor(opts: {
  issueCount: number
  maxSeverity: Severity | null
  mixed: boolean
  confidence: number
}): ReviewStatus {
  if (opts.maxSeverity === "CRITICAL") return "NEEDS_REVIEW"
  if (opts.mixed && opts.issueCount > 0) return "NEEDS_REVIEW"
  if (opts.confidence > 0 && opts.confidence < 0.55) return "NEEDS_REVIEW"
  return "AUTO_APPROVED"
}

/** Clause split on common Vietnamese contrast connectors (KB §22.2). */
export function splitClauses(text: string): string[] {
  return text
    .split(/\s*(?:,|\.|!|\?|;|\n| nhưng | tuy nhiên | mặc dù | song | còn | và )\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

export function foldedOf(text: string): string {
  return ` ${foldVi(text)} `
}

/** Aspects that praise-only feedback may keep; never invent CLEANLINESS from «bạn bè». */
export function allowAspectFromPositiveCue(code: AspectCode, polarity: "pos" | "neg"): boolean {
  if (polarity === "pos") return true
  return false
}
