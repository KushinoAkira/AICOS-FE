import { describe, expect, it } from "vitest"
import type { Feedback } from "./api/engage"
import { commentsForAnalyze, summarizeFeedbackAnalysis } from "./feedbackInsights"

const row = (partial: Partial<Feedback> & Pick<Feedback, "id" | "comment">): Feedback => ({
  orderId: "o1",
  orderCode: "A1",
  rating: 4,
  createdAtUtc: "2026-12-01T00:00:00Z",
  ...partial,
})

describe("commentsForAnalyze", () => {
  it("keeps only non-empty comments and respects limit", () => {
    const rows = [
      row({ id: "1", comment: "Ngon" }),
      row({ id: "2", comment: "   " }),
      row({ id: "3", comment: "Chậm" }),
      row({ id: "4", comment: "Ổn" }),
    ]
    expect(commentsForAnalyze(rows, 2).map((c) => c.id)).toEqual(["1", "3"])
  })
})

describe("summarizeFeedbackAnalysis", () => {
  it("falls back to a star-based brief when the model is unavailable", () => {
    const rows = [
      row({ id: "1", comment: "Ngon", rating: 5 }),
      row({ id: "2", comment: "Chậm", rating: 2 }),
    ]
    const summary = summarizeFeedbackAnalysis(
      rows,
      { available: false, items: [] },
      commentsForAnalyze(rows),
    )
    expect(summary.available).toBe(false)
    expect(summary.analyzed).toBe(0)
    expect(summary.headline).toMatch(/sao|TB/i)
    expect(summary.findings.length).toBeGreaterThan(0)
    expect(summary.focus.length).toBeGreaterThan(0)
  })

  it("builds detailed findings with customer quotes and actions", () => {
    const rows = [
      row({ id: "1", comment: "Latte ngon, vị đậm đà" }),
      row({ id: "2", comment: "Chờ gần 30 phút mới có nước" }),
      row({ id: "3", comment: "Giá quá đắt so với ly nhỏ" }),
      row({ id: "4", comment: "" }),
    ]
    const commented = commentsForAnalyze(rows)
    const summary = summarizeFeedbackAnalysis(
      rows,
      {
        available: true,
        model: "rules-vi-v1",
        items: [
          { sentiment: "POSITIVE", confidence: 0.9, aspects: ["drink"], aspectLabels: ["Đồ uống"] },
          { sentiment: "NEGATIVE", confidence: 0.85, aspects: ["speed"], aspectLabels: ["Tốc độ"] },
          { sentiment: "NEGATIVE", confidence: 0.8, aspects: ["price"], aspectLabels: ["Giá"] },
        ],
      },
      commented,
    )
    expect(summary.available).toBe(true)
    expect(summary.analyzed).toBe(3)
    expect(summary.withoutComment).toBe(1)
    expect(summary.bySentiment).toEqual({ positive: 1, neutral: 0, negative: 2 })
    expect(
      summary.findings.some((f) => /Tốc độ|Thời gian chờ|OP005|chờ|30 phút/i.test(f.title + f.quotes.join(" "))),
    ).toBe(true)
    expect(summary.findings.some((f) => /Giá|PRICE|đắt/i.test(f.title + f.quotes.join(" ")))).toBe(true)
    const speed = summary.findings.find((f) =>
      /Tốc độ|Thời gian chờ|OP005|chờ/i.test(f.title + f.quotes.join(" ")),
    )
    expect(speed?.quotes.some((q) => /30 phút|chờ/i.test(q))).toBe(true)
    expect(speed?.action.length).toBeGreaterThan(20)
    expect(summary.strengths.length).toBeGreaterThan(0)
    expect(summary.headline).toContain("3 góp ý")
    expect(summary.headline).toMatch(/tiêu cực|nguyên văn|KB/i)
  })

  it("surfaces soft NEUTRAL complaints like noise as aspect findings", () => {
    const rows = [
      row({ id: "1", comment: "Lan nay on hon lan truoc.", rating: 3 }),
      row({ id: "2", comment: "Banh ngon, cafe ok.", rating: 5 }),
    ]
    const commented = commentsForAnalyze(rows)
    const summary = summarizeFeedbackAnalysis(
      rows,
      {
        available: true,
        model: "phobert-base-v2 int8",
        items: [
          { sentiment: "NEUTRAL", confidence: 0.7, aspects: ["ambience"], aspectLabels: ["Không gian"] },
          { sentiment: "POSITIVE", confidence: 0.9, aspects: ["drink"], aspectLabels: ["Đồ uống"] },
        ],
      },
      commented,
    )
    expect(summary.bySentiment.negative).toBe(0)
    expect(summary.kbVersion).toMatch(/kb/i)
    const space = summary.findings.find(
      (f) => f.title.includes("Không gian") || f.title.includes("cửa hàng") || /STORE|ồn|ambience/i.test(f.title + f.detail),
    )
    expect(space || summary.findings.some((f) => f.quotes.some((q) => /on hon/i.test(q)))).toBeTruthy()
    expect(summary.findings.some((f) => f.quotes.some((q) => /on hon|ồn/i.test(q)))).toBe(true)
  })

  it("emits operational issue findings from KB (slow service)", () => {
    const rows = [row({ id: "1", comment: "Cho lau qua, doi gan 20 phut.", rating: 2 })]
    const commented = commentsForAnalyze(rows)
    const summary = summarizeFeedbackAnalysis(
      rows,
      {
        available: true,
        model: "phobert-base-v2 int8",
        items: [{ sentiment: "NEGATIVE", confidence: 0.9, aspects: ["speed"], aspectLabels: ["Tốc độ"] }],
      },
      commented,
    )
    expect(summary.findings.some((f) => f.issueCode === "OP005" || /OP005|chờ|chậm/i.test(f.title))).toBe(true)
    expect(summary.findings.some((f) => f.severity === "HIGH" || f.severity === "CRITICAL")).toBe(true)
  })

  it("does not put praise like phục vụ nhanh into waiting-time complaint quotes", () => {
    const rows = [
      row({ id: "1", comment: "Cho hoi lau nhung chat luong tot.", rating: 3 }),
      row({ id: "2", comment: "Phuc vu nhanh, se quay lai.", rating: 5 }),
    ]
    const commented = commentsForAnalyze(rows)
    const summary = summarizeFeedbackAnalysis(
      rows,
      {
        available: true,
        model: "phobert-base-v2 int8",
        items: [
          { sentiment: "NEUTRAL", confidence: 0.7, aspects: ["speed"], aspectLabels: ["Tốc độ"] },
          { sentiment: "POSITIVE", confidence: 0.9, aspects: ["speed"], aspectLabels: ["Tốc độ"] },
        ],
      },
      commented,
    )
    const wait = summary.findings.find((f) => /chờ|Tốc độ|OP005/i.test(f.title))
    expect(wait).toBeTruthy()
    expect(wait?.quotes.some((q) => /nhanh|quay lai/i.test(q))).toBe(false)
    expect(wait?.quotes.some((q) => /cho hoi lau|chờ/i.test(q))).toBe(true)
  })
})
