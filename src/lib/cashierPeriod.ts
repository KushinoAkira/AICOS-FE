/**
 * The branch business day of the cashier screens.
 *
 * The backend reports by branch day in Vietnam time (UTC+7), independent of the device timezone — the
 * same rule the mobile app uses. A "day" therefore runs from 00:00 +07:00 to the next 00:00 +07:00,
 * and the reporting endpoint refuses a range longer than 93 days.
 */
import { addDays, dayKey, todayKey } from "./dates"

/** The backend refuses a reporting range of more than 93 days. */
export const MAX_RANGE_DAYS = 93

/** Today in Vietnam time (the device clock may be anywhere). */
export function vietnamTodayKey(): string {
  const now = new Date(Date.now() + 7 * 3600_000)
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`
}

/** The UTC instants of one Vietnam business day (from 00:00 to the next 00:00, +07:00). */
export function vietnamDayBounds(key: string): { from: string; to: string } {
  const from = new Date(`${key}T00:00:00+07:00`)
  const to = new Date(`${key}T00:00:00+07:00`)
  to.setUTCDate(to.getUTCDate() + 1)
  return { from: from.toISOString(), to: to.toISOString() }
}

/** The UTC instants of a closed range of Vietnam business days. */
export function vietnamRangeBounds(fromKey: string, toKey: string): { from: string; to: string } {
  const from = new Date(`${fromKey}T00:00:00+07:00`)
  const to = new Date(`${toKey}T00:00:00+07:00`)
  to.setUTCDate(to.getUTCDate() + 1)
  return { from: from.toISOString(), to: to.toISOString() }
}

/** The number of days a closed range covers (inclusive of both ends). */
export function rangeDays(fromKey: string, toKey: string): number {
  const from = new Date(`${fromKey}T12:00:00Z`).getTime()
  const to = new Date(`${toKey}T12:00:00Z`).getTime()
  return Math.round((to - from) / 86_400_000) + 1
}

/** True when the range fits the backend's 93-day rule. */
export const rangeFits = (fromKey: string, toKey: string) => rangeDays(fromKey, toKey) <= MAX_RANGE_DAYS

/** The preset ranges of the cashier screens. */
export type CashierPreset = "today" | "yesterday" | "week" | "month" | "custom"

export interface CashierRange {
  fromKey: string
  toKey: string
  preset: CashierPreset
  label: string
}

/** The range of a preset, anchored on the current Vietnam day. */
export function presetRange(preset: Exclude<CashierPreset, "custom">, today = vietnamTodayKey()): CashierRange {
  switch (preset) {
    case "yesterday": {
      const day = addDays(today, -1)
      return { fromKey: day, toKey: day, preset, label: "Hôm qua" }
    }
    case "week": {
      const from = addDays(today, -6)
      return { fromKey: from, toKey: today, preset, label: "7 ngày qua" }
    }
    case "month": {
      const from = addDays(today, -29)
      return { fromKey: from, toKey: today, preset, label: "30 ngày qua" }
    }
    default:
      return { fromKey: today, toKey: today, preset: "today", label: "Hôm nay" }
  }
}

/** "01/12/2026 – 07/12/2026" */
export function rangeLabel(fromKey: string, toKey: string): string {
  const show = (k: string) => {
    const [y, m, d] = k.split("-")
    return `${d}/${m}/${y}`
  }
  return fromKey === toKey ? show(fromKey) : `${show(fromKey)} – ${show(toKey)}`
}

/** A range that always fits the backend rule (used for the live "today" tile). */
export const todayRange = (today = vietnamTodayKey()): CashierRange => ({
  fromKey: today,
  toKey: today,
  preset: "today",
  label: "Hôm nay",
})

/** The device's own calendar day — used where the branch is not involved (attendance). */
export { dayKey, todayKey }
