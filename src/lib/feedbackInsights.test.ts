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
    expect(summary.focus.length).toBeGreaterThan(0)
  })

  it("aggregates sentiment and negative aspects into focus", () => {
    const rows = [
      row({ id: "1", comment: "Latte ngon" }),
      row({ id: "2", comment: "Chờ lâu quá" }),
      row({ id: "3", comment: "" }),
    ]
    const commented = commentsForAnalyze(rows)
    const summary = summarizeFeedbackAnalysis(
      rows,
      {
        available: true,
        model: "phobert-base-v2 int8",
        items: [
          { sentiment: "POSITIVE", confidence: 0.9, aspects: ["drink"], aspectLabels: ["Đồ uống"] },
          { sentiment: "NEGATIVE", confidence: 0.85, aspects: ["speed"], aspectLabels: ["Tốc độ"] },
        ],
      },
      commented,
    )
    expect(summary.available).toBe(true)
    expect(summary.analyzed).toBe(2)
    expect(summary.withoutComment).toBe(1)
    expect(summary.bySentiment).toEqual({ positive: 1, neutral: 0, negative: 1 })
    expect(summary.topAspects.map((a) => a.label).sort()).toEqual(["Tốc độ", "Đồ uống"].sort())
    expect(summary.topAspects[0]?.label).toBe("Tốc độ") // tie-break: more negative first
    expect(summary.byId["2"]?.sentiment).toBe("NEGATIVE")
    expect(summary.focus.some((f) => f.includes("Tốc độ"))).toBe(true)
    expect(summary.headline).toContain("2 góp ý")
  })
})
