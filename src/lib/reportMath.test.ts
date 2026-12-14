import { describe, expect, it } from "vitest"
import type { DayRevenue } from "./api/manage"
import type { Order } from "./api/orders"
import { bucketDays, changeText, daysInRange, orderStats, pctChange, previousRange } from "./reportMath"

const order = (o: Partial<Order> & { lines?: Order["lines"] }): Order => ({
  id: "o", code: "C", tableId: "", tableCode: "", channel: "dine-in", status: "Completed" as Order["status"], paymentStatus: "Paid" as Order["paymentStatus"],
  lines: [], total: 0, createdAtUtc: "2026-12-01T00:00:00Z", source: "pos", paidAmount: 0, refundedAmount: 0, ...o,
}) as Order

const line = (productId: string, name: string, qty: number, unitPrice: number) => ({ productId, name, size: "", sugar: "", ice: "", qty, unitPrice, note: "" })

describe("previousRange", () => {
  it("returns the same-length period right before", () => {
    expect(previousRange("2026-12-08", "2026-12-14")).toEqual({ from: "2026-12-01", to: "2026-12-07" })
  })
  it("handles a single day and month borders", () => {
    expect(previousRange("2026-12-01", "2026-12-01")).toEqual({ from: "2026-11-30", to: "2026-11-30" })
    expect(previousRange("2026-03-01", "2026-03-31")).toEqual({ from: "2026-01-29", to: "2026-02-28" })
  })
  it("counts days inclusive", () => {
    expect(daysInRange("2026-12-01", "2026-12-14")).toBe(14)
  })
})

describe("pctChange / changeText", () => {
  it("computes percent with one decimal", () => {
    expect(pctChange(125, 100)).toBe(25)
    expect(pctChange(97, 100)).toBe(-3)
    expect(pctChange(1125, 1000)).toBe(12.5)
  })
  it("handles a zero previous period", () => {
    expect(pctChange(0, 0)).toBe(0)
    expect(pctChange(10, 0)).toBeNull()
  })
  it("formats text with sign and comma", () => {
    expect(changeText(1125, 1000)).toBe("+12,5%")
    expect(changeText(97, 100)).toBe("-3%")
    expect(changeText(0, 0)).toBe("0%")
    expect(changeText(10, 0)).toBe("mới")
  })
})

describe("bucketDays", () => {
  const days: DayRevenue[] = [
    { date: "2026-12-01", orders: 2, grossRevenue: 100 },
    { date: "2026-12-02", orders: 1, grossRevenue: 50 },
    { date: "2026-12-07", orders: 3, grossRevenue: 300 },
    { date: "2026-12-08", orders: 4, grossRevenue: 400 },
  ]
  it("by day fills missing days with zero", () => {
    const b = bucketDays(days, "2026-12-01", "2026-12-04", "day")
    expect(b.map((x) => x.key)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"])
    expect(b[2]).toMatchObject({ orders: 0, revenue: 0, label: "03/12" })
  })
  it("by week starts on Monday", () => {
    const b = bucketDays(days, "2026-12-01", "2026-12-13", "week")
    expect(b.map((x) => x.key)).toEqual(["2026-11-30", "2026-12-07"])
    expect(b[0]).toMatchObject({ orders: 3, revenue: 150, label: "Tuần 30/11" })
    expect(b[1]).toMatchObject({ orders: 7, revenue: 700 })
  })
  it("by month groups across months", () => {
    const b = bucketDays([...days, { date: "2027-01-02", orders: 1, grossRevenue: 10 }], "2026-12-01", "2027-01-05", "month")
    expect(b.map((x) => x.key)).toEqual(["2026-12", "2027-01"])
    expect(b[0]).toMatchObject({ orders: 10, revenue: 850, label: "12/2026" })
    expect(b[1]).toMatchObject({ orders: 1, revenue: 10 })
  })
})

describe("orderStats", () => {
  const cats = new Map([["p1", "Cà phê"], ["p2", "Trà"]])
  const orders = [
    order({ id: "1", total: 90, discountAmount: 10, promotionCode: "SALE", lines: [line("p1", "Latte", 2, 50)] }),
    order({ id: "2", total: 60, lines: [line("p1", "Latte", 1, 50), line("p2", "Trà đào", 1, 10)] }),
    order({ id: "3", total: 70, status: "Cancelled" as Order["status"], reason: "Hết hàng", lines: [line("p3", "Bánh", 1, 70)] }),
    order({ id: "4", total: 20, status: "NoShow" as Order["status"], lines: [] }),
  ]
  const s = orderStats(orders, cats)

  it("excludes cancelled orders from sold and products", () => {
    expect(s.sold).toBe(2)
    expect(s.products.map((p) => p.name)).toEqual(["Latte", "Trà đào"])
    expect(s.products[0]).toMatchObject({ qty: 3, revenue: 150, category: "Cà phê" })
  })
  it("sums cancellations with rate, value and reasons", () => {
    expect(s.cancelled.orders).toBe(2)
    expect(s.cancelled.rate).toBe(50)
    expect(s.cancelled.value).toBe(90)
    expect(s.cancelled.byReason).toEqual([{ reason: "Hết hàng", orders: 1 }, { reason: "Không ghi lý do", orders: 1 }])
  })
  it("sums discounts per code", () => {
    expect(s.discount).toEqual({ orders: 1, amount: 10, byCode: [{ code: "SALE", orders: 1, amount: 10 }] })
  })
  it("groups categories with revenue share and falls back for unknown", () => {
    expect(s.categories.map((c) => c.category)).toEqual(["Cà phê", "Trà"])
    expect(s.categories[0]).toMatchObject({ qty: 3, revenue: 150, share: 93.8 })
    const u = orderStats([order({ lines: [line("zz", "X", 1, 5)] })], new Map())
    expect(u.categories[0]!.category).toBe("Khác")
  })
  it("is safe on empty input", () => {
    const e = orderStats([], cats)
    expect(e.sold).toBe(0)
    expect(e.cancelled.rate).toBe(0)
    expect(e.categories).toEqual([])
  })
})
