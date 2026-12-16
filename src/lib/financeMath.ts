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
