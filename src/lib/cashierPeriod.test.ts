import { describe, expect, it } from "vitest"
import {
  MAX_RANGE_DAYS,
  rangeDays,
  rangeFits,
  presetRange,
  vietnamDayBounds,
} from "./cashierPeriod"

describe("cashierPeriod", () => {
  it("counts the range inclusively and enforces the 93-day limit", () => {
    expect(rangeDays("2026-01-01", "2026-01-01")).toBe(1)
    expect(rangeDays("2026-01-01", "2026-04-03")).toBe(MAX_RANGE_DAYS)
    expect(rangeFits("2026-01-01", "2026-04-03")).toBe(true)
    expect(rangeFits("2026-01-01", "2026-04-04")).toBe(false)
  })

  it("uses Vietnam midnight bounds as UTC instants", () => {
    expect(vietnamDayBounds("2026-06-10")).toEqual({
      from: "2026-06-09T17:00:00.000Z",
      to: "2026-06-10T17:00:00.000Z",
    })
  })

  it("builds anchored preset ranges without reading the system clock", () => {
    expect(presetRange("week", "2026-06-10")).toEqual({
      fromKey: "2026-06-04",
      toKey: "2026-06-10",
      preset: "week",
      label: "7 ngày qua",
    })
    expect(presetRange("yesterday", "2026-06-10").fromKey).toBe("2026-06-09")
  })
})
