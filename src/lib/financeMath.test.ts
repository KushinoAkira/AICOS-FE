import { describe, expect, it } from "vitest"
import { openWindow, pctText, ratioPct, weekdayRows } from "./financeMath"

describe("financeMath", () => {
  it("measures a cost against revenue", () => {
    expect(ratioPct(25_000, 100_000)).toBe(25)
    expect(ratioPct(1, 3)).toBe(33.3)
    expect(ratioPct(5, 0)).toBeNull()
    expect(pctText(33.3)).toBe("33,3%")
    expect(pctText(null)).toBe("—")
  })

  it("averages a weekday over the days of the period and marks the best and weakest", () => {
    const rows = weekdayRows([
      { weekday: 2, days: 1, orders: 3, revenue: 100_000 },
      { weekday: 1, days: 2, orders: 8, revenue: 600_000 },
      { weekday: 3, days: 0, orders: 0, revenue: 0 },
    ])
    expect(rows.map((r) => r.label)).toEqual(["Thứ 2", "Thứ 3", "Thứ 4"])
    expect(rows[0]).toMatchObject({ average: 300_000, best: true, weakest: false })
    expect(rows[1]).toMatchObject({ average: 100_000, best: false, weakest: true })
    expect(rows[2]).toMatchObject({ average: 0, best: false, weakest: false })
  })

  it("marks nothing when every day is equal", () => {
    const rows = weekdayRows([{ weekday: 1, days: 1, orders: 1, revenue: 10 }, { weekday: 2, days: 1, orders: 1, revenue: 10 }])
    expect(rows.some((r) => r.best || r.weakest)).toBe(false)
  })
})

describe("openWindow", () => {
  it("turns opening hours into hour columns and takes the widest span of several branches", () => {
    expect(openWindow([{ openingTime: "07:00", closingTime: "22:00" }])).toEqual({ from: 7, to: 21 })
    expect(openWindow([{ openingTime: "07:00", closingTime: "22:00" }, { openingTime: "06:30", closingTime: "23:30" }])).toEqual({ from: 6, to: 23 })
    expect(openWindow([{ openingTime: null, closingTime: null }])).toBeNull()
  })
})
