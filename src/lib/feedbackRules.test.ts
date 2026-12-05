import { describe, expect, it } from "vitest"
import { rulesAnalyzeFeedback } from "./feedbackRules"

describe("rulesAnalyzeFeedback", () => {
  it("tags tasty drinks as positive", () => {
    const [item] = rulesAnalyzeFeedback(["Cà phê sữa rất ngon, vị đậm đà"]).items
    expect(item?.sentiment).toBe("POSITIVE")
    expect(item?.aspects).toContain("drink")
  })

  it("tags high price as negative price aspect", () => {
    const [item] = rulesAnalyzeFeedback(["Giá hơi cao"]).items
    expect(item?.sentiment).toBe("NEGATIVE")
    expect(item?.aspects).toContain("price")
    expect(item?.aspectLabels).toContain("Giá")
  })

  it("marks available with rules model id", () => {
    const r = rulesAnalyzeFeedback(["ok"])
    expect(r.available).toBe(true)
    expect(r.model).toBe("rules-vi-v1")
  })
})
