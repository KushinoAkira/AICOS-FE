/** AICOS F&B Knowledge Base — post-process PhoBERT output (KB v2 + §22). */
export { KB_VERSION, ASPECT_NAME, type AspectCode } from "./taxonomy"
export { foldVi, matchCues, looksCritical, COMPLAINT_CUES, includesCue } from "./dictionary"
export {
  ISSUES,
  ASPECT_RECOMMENDATION,
  severityLabel,
  severityTone,
  type Severity,
  type IssueCode,
} from "./issues"
export { enrichWithKb, type KbEnrichedItem, type KbIssueHit } from "./enrich"
export { reviewStatusFor, type ReviewStatus } from "./validate"
