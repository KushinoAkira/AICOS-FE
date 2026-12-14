import type { DayRevenue } from "./api/manage"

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
