import { describe, expect, it } from "vitest"
import { enrichWithKb } from "./enrich"

describe("enrichWithKb", () => {
  it("marks mixed when drink praise and wait complaint coexist", () => {
    const r = enrichWithKb("Nuoc kha ngon nhung phuc vu cham, phai doi gan 20 phut.", {
      sentiment: "NEUTRAL",
      confidence: 0.6,
      aspects: ["drink", "speed"],
      aspectLabels: ["Đồ uống", "Tốc độ"],
    })
    expect(r.overallLabel).toBe("MIXED")
    expect(r.aspectCodes).toEqual(expect.arrayContaining(["PRODUCT_QUALITY", "WAITING_TIME"]))
    expect(r.issues.some((i) => i.code === "OP005")).toBe(true)
    expect(r.maxSeverity).toBe("HIGH")
  })

  it("surfaces noise as STORE_AMBIENCE concern even when PhoBERT is NEUTRAL", () => {
    const r = enrichWithKb("Lan nay on hon lan truoc.", {
      sentiment: "NEUTRAL",
      confidence: 0.7,
      aspects: ["ambience"],
      aspectLabels: ["Không gian"],
    })
    expect(r.aspectCodes).toContain("STORE_AMBIENCE")
    expect(r.recommendation.toLowerCase()).toMatch(/ồn|nhiệt|chỗ ngồi|nhạc/)
  })

  it("escalates food-safety cues to CRITICAL with human review", () => {
    const r = enrichWithKb("Co di vat trong ly ca phe.", {
      sentiment: "NEGATIVE",
      confidence: 0.9,
      aspects: ["drink"],
      aspectLabels: ["Đồ uống"],
    })
    expect(r.issues.some((i) => i.severity === "CRITICAL" && i.requiresHumanReview)).toBe(true)
  })

  it("does not treat «giới thiệu bạn bè» as dirty-space OP007", () => {
    const r = enrichWithKb("Gia hop ly, se gioi thieu ban be.", {
      sentiment: "POSITIVE",
      confidence: 0.95,
      aspects: ["price"],
      aspectLabels: ["Giá"],
    })
    expect(r.issues.some((i) => i.code === "OP007")).toBe(false)
    expect(r.aspectCodes).not.toContain("CLEANLINESS")
    expect(r.overallLabel).toBe("POSITIVE")
  })
})
