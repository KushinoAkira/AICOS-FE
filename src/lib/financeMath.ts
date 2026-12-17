import type { FinanceReport } from "./api/manage"

/** Share of `part` in `whole` as a percent with one decimal; null when there is no revenue to measure against. */
export function ratioPct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null
}

export const pctText = (v: number | null) => (v === null ? "—" : `${String(v).replace(".", ",")}%`)

export const WEEKDAY_LABEL = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"]

export interface WeekdayRow { label: string; days: number; orders: number; revenue: number; average: number; best: boolean; weakest: boolean }

/** Revenue of each weekday as an average per such day, so a period with five Mondays and four Tuesdays stays fair. */
export function weekdayRows(rows: FinanceReport["weekdays"]): WeekdayRow[] {
  const base = [...rows].sort((a, b) => a.weekday - b.weekday).map((r) => ({ label: WEEKDAY_LABEL[r.weekday - 1] ?? String(r.weekday), days: r.days, orders: r.orders, revenue: r.revenue, average: r.days > 0 ? Math.round(r.revenue / r.days) : 0 }))
  const present = base.filter((r) => r.days > 0)
  const max = Math.max(0, ...present.map((r) => r.average))
  const min = Math.min(...present.map((r) => r.average))
  const spread = present.length > 1 && max > min
  return base.map((r) => ({ ...r, best: spread && r.days > 0 && r.average === max, weakest: spread && r.days > 0 && r.average === min }))
}

export interface OpenWindow { from: number; to: number }

const hourOf = (t: string | null | undefined) => (t && /^\d{1,2}:\d{2}/.test(t) ? Number(t.split(":")[0]) : null)

/** The hours a shop is open as the first and last hour columns (closing 22:00 means the last column is 21h). Several branches: the widest span. Null when no hours are known. */
export function openWindow(branches: { openingTime: string | null; closingTime: string | null }[]): OpenWindow | null {
  const spans = branches.flatMap((b) => {
    const from = hourOf(b.openingTime)
    const close = hourOf(b.closingTime)
    if (from === null || close === null) return []
    const closeMinutes = Number((b.closingTime as string).split(":")[1])
    const to = closeMinutes > 0 ? close : close - 1
    return to >= from ? [{ from, to }] : []
  })
  if (spans.length === 0) return null
  return { from: Math.min(...spans.map((s) => s.from)), to: Math.max(...spans.map((s) => s.to)) }
}
