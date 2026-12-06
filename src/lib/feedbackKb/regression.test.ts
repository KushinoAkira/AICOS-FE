import { describe, expect, it } from "vitest"
import { enrichWithKb } from "./enrich"

/** KB §22.9 regression set — must not invent dirty-space / slow-service issues from praise. */
describe("KB v2 regression (§22.9)", () => {
  const cases: {
    text: string
    sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE"
    aspects: string[]
    labels: string[]
    expectIssue?: string | null
    forbidIssues?: string[]
  }[] = [
    {
      text: "Gia hop ly, se gioi thieu ban be.",
      sentiment: "POSITIVE",
      aspects: ["price"],
      labels: ["Giá"],
      expectIssue: null,
      forbidIssues: ["OP007"],
    },
    {
      text: "Khong gian khong sach, ban con vet ban.",
      sentiment: "NEGATIVE",
      aspects: ["ambience"],
      labels: ["Không gian"],
      expectIssue: "OP007",
    },
    {
      text: "Khong gian sach se, thoang mat.",
      sentiment: "POSITIVE",
      aspects: ["ambience"],
      labels: ["Không gian"],
      forbidIssues: ["OP007"],
    },
    {
      text: "Phuc vu nhanh, se quay lai.",
      sentiment: "POSITIVE",
      aspects: ["speed"],
      labels: ["Tốc độ"],
      forbidIssues: ["OP005"],
    },
    {
      text: "Khong phai doi lau.",
      sentiment: "POSITIVE",
      aspects: ["speed"],
      labels: ["Tốc độ"],
      forbidIssues: ["OP005"],
    },
    {
      text: "Cho hoi lau nhung chat luong tot.",
      sentiment: "NEUTRAL",
      aspects: ["speed", "drink"],
      labels: ["Tốc độ", "Đồ uống"],
      // Mild wait may yield OP005 LOW — never CRITICAL/HIGH staffing leap alone
    },
    {
      text: "Quan dong nhung phuc vu nhanh.",
      sentiment: "POSITIVE",
      aspects: ["speed"],
      labels: ["Tốc độ"],
      forbidIssues: ["OP005"],
    },
    {
      text: "Quan dong.",
      sentiment: "NEUTRAL",
      aspects: [],
      labels: [],
      forbidIssues: ["OP005", "OP007"],
    },
    {
      text: "Ban sach, nhan vien than thien.",
      sentiment: "POSITIVE",
      aspects: ["ambience", "service"],
      labels: ["Không gian", "Phục vụ"],
      forbidIssues: ["OP007", "OP006"],
    },
  ]

  for (const c of cases) {
    it(c.text, () => {
      const r = enrichWithKb(c.text, {
        sentiment: c.sentiment,
        confidence: 0.85,
        aspects: c.aspects,
        aspectLabels: c.labels,
      })
      if (c.expectIssue) {
        expect(r.issues.some((i) => i.code === c.expectIssue)).toBe(true)
      }
      if (c.expectIssue === null) {
        expect(r.issues.filter((i) => i.code !== "OP_CRITICAL")).toHaveLength(0)
      }
      for (const bad of c.forbidIssues ?? []) {
        expect(r.issues.some((i) => i.code === bad)).toBe(false)
      }
      // «bạn bè» must never invent dirty-space aspect
      if (/ban be/i.test(c.text)) {
        expect(r.aspectCodes).not.toContain("CLEANLINESS")
      }
    })
  }

  it("softens mild wait recommendation (no instant staffing)", () => {
    const r = enrichWithKb("Cho hoi lau nhung chat luong tot.", {
      sentiment: "NEUTRAL",
      confidence: 0.7,
      aspects: ["speed", "drink"],
      aspectLabels: ["Tốc độ", "Đồ uống"],
    })
    const wait = r.issues.find((i) => i.code === "OP005")
    if (wait) {
      expect(wait.severity).toBe("LOW")
      expect(wait.recommendation).not.toMatch(/thêm người|bổ sung nhân/i)
    }
    expect(r.overallLabel).toBe("MIXED")
  })
})
