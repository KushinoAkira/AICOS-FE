import type { DayRevenue } from "./api/manage"
import type { Order } from "./api/orders"

export type Granularity = "day" | "week" | "month"

const DAY_MS = 86_400_000
const parse = (day: string) => new Date(`${day}T00:00:00Z`)
const fmt = (d: Date) => d.toISOString().slice(0, 10)
const shift = (day: string, n: number) => fmt(new Date(parse(day).getTime() + n * DAY_MS))

/** Number of days from `from` to `to`, both included. */
export const daysInRange = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / DAY_MS) + 1

/** The period of the same length that ends the day before `from`. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const n = daysInRange(from, to)
  return { from: shift(from, -n), to: shift(from, -1) }
}

/** Percent change of `cur` against `prev`; null when there is nothing to compare with. */
export function pctChange(cur: number, prev: number): number | null {
  if (prev === 0) return cur === 0 ? 0 : null
  return Math.round(((cur - prev) / prev) * 1000) / 10
}

/** "+12,5%", "-3%", "mới" (nothing before) as shown next to a figure. */
export function changeText(cur: number, prev: number): string {
  const p = pctChange(cur, prev)
  if (p === null) return "mới"
  return `${p > 0 ? "+" : ""}${String(p).replace(".", ",")}%`
}

export interface Bucket { key: string; label: string; orders: number; revenue: number }

const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`

/** Days of the period (missing days as zero) added up by day, week (Monday first) or month. */
export function bucketDays(days: DayRevenue[], from: string, to: string, g: Granularity): Bucket[] {
  const byDay = new Map(days.map((d) => [d.date, d]))
  const out = new Map<string, Bucket>()
  for (let day = from; day <= to; day = shift(day, 1)) {
    let key = day
    let label = dm(day)
    if (g === "week") {
      const wd = (parse(day).getUTCDay() + 6) % 7
      key = shift(day, -wd)
      label = `Tuần ${dm(key)}`
    } else if (g === "month") {
      key = day.slice(0, 7)
      label = `${day.slice(5, 7)}/${day.slice(0, 4)}`
    }
    const b = out.get(key) ?? { key, label, orders: 0, revenue: 0 }
    const d = byDay.get(day)
    b.orders += d?.orders ?? 0
    b.revenue += d?.grossRevenue ?? 0
    out.set(key, b)
  }
  return [...out.values()]
}

export interface OrderStats {
  /** Orders that were really sold (not cancelled). */
  sold: number
  products: { name: string; category: string; qty: number; revenue: number }[]
  categories: { category: string; qty: number; revenue: number; share: number }[]
  discount: { orders: number; amount: number; byCode: { code: string; orders: number; amount: number }[] }
  cancelled: { orders: number; rate: number; value: number; byReason: { reason: string; orders: number }[] }
}

const CANCELLED = new Set(["Cancelled", "Unfulfillable", "NoShow"])
export const NO_CATEGORY = "Khác"

/** Best sellers, categories, discounts and cancellations of the period, added up from its orders. */
export function orderStats(orders: Order[], categoryOf: Map<string, string>): OrderStats {
  const sold = orders.filter((o) => !CANCELLED.has(o.status))
  const cancelledOrders = orders.filter((o) => CANCELLED.has(o.status))

  const products = new Map<string, { name: string; category: string; qty: number; revenue: number }>()
  for (const o of sold) {
    for (const l of o.lines) {
      const category = categoryOf.get(l.productId) || NO_CATEGORY
      const p = products.get(l.productId || l.name) ?? { name: l.name, category, qty: 0, revenue: 0 }
      p.qty += l.qty
      p.revenue += l.qty * l.unitPrice
      products.set(l.productId || l.name, p)
    }
  }
  const productRows = [...products.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)

  const cats = new Map<string, { category: string; qty: number; revenue: number }>()
  for (const p of productRows) {
    const c = cats.get(p.category) ?? { category: p.category, qty: 0, revenue: 0 }
    c.qty += p.qty
    c.revenue += p.revenue
    cats.set(p.category, c)
  }
  const catTotal = [...cats.values()].reduce((s, c) => s + c.revenue, 0)
  const categories = [...cats.values()].sort((a, b) => b.revenue - a.revenue).map((c) => ({ ...c, share: catTotal === 0 ? 0 : Math.round((c.revenue / catTotal) * 1000) / 10 }))

  const withDiscount = sold.filter((o) => (o.discountAmount ?? 0) > 0)
  const codes = new Map<string, { code: string; orders: number; amount: number }>()
  for (const o of withDiscount) {
    const code = o.promotionCode || "Không rõ mã"
    const c = codes.get(code) ?? { code, orders: 0, amount: 0 }
    c.orders += 1
    c.amount += o.discountAmount ?? 0
    codes.set(code, c)
  }

  const reasons = new Map<string, number>()
  for (const o of cancelledOrders) {
    const r = (o.reason ?? "").trim() || "Không ghi lý do"
    reasons.set(r, (reasons.get(r) ?? 0) + 1)
  }

  return {
    sold: sold.length,
    products: productRows,
    categories,
    discount: {
      orders: withDiscount.length,
      amount: withDiscount.reduce((s, o) => s + (o.discountAmount ?? 0), 0),
      byCode: [...codes.values()].sort((a, b) => b.amount - a.amount),
    },
    cancelled: {
      orders: cancelledOrders.length,
      rate: orders.length === 0 ? 0 : Math.round((cancelledOrders.length / orders.length) * 1000) / 10,
      value: cancelledOrders.reduce((s, o) => s + o.total, 0),
      byReason: [...reasons.entries()].map(([reason, n]) => ({ reason, orders: n })).sort((a, b) => b.orders - a.orders),
    },
  }
}
