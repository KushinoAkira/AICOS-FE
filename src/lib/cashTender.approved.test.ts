import { describe, expect, it } from "vitest"
import { change, shortfall, suggestedAmounts } from "./cashTender"

describe("approved test cases: cash tender", () => {
  it("TC-027 boundaries around the amount due", () => {
    expect([shortfall(45_000, 45_000), change(45_000, 45_000)]).toEqual([0, 0])
    expect([shortfall(44_999, 45_000), change(44_999, 45_000)]).toEqual([1, 0])
    expect([shortfall(45_001, 45_000), change(45_001, 45_000)]).toEqual([0, 1])
  })

  it("TC-028 change is never negative and no suggestion for a non-positive total", () => {
    expect(change(40_000, 45_000)).toBe(0)
    expect(suggestedAmounts(0)).toEqual([])
    expect(suggestedAmounts(-1)).toEqual([])
  })
})
