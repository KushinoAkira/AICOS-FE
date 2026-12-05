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
    expect(summary.findings.some((f) => f.title.includes("Tốc độ"))).toBe(true)
    expect(summary.findings.some((f) => f.title.includes("Giá"))).toBe(true)
    const speed = summary.findings.find((f) => f.title.includes("Tốc độ"))
    expect(speed?.quotes.some((q) => /30 phút|chờ/i.test(q))).toBe(true)
    expect(speed?.action.length).toBeGreaterThan(20)
    expect(summary.strengths.length).toBeGreaterThan(0)
    expect(summary.headline).toContain("3 góp ý")
    expect(summary.headline).toMatch(/tiêu cực|nguyên văn/i)
  })
})
