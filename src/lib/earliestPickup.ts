export interface PickupHours {
  open: string
  close: string
  slotMinutes: number
  cutoffMinutes: number
}

const atTime = (day: Date, hhmm: string) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)))
const pad = (n: number) => String(n).padStart(2, "0")

/**
 * The first pickup slot still open. The backend closes a slot `cutoffMinutes` before it starts and takes only slot starts counted from
 * opening time, so the answer is always one of those starts. Past the last slot of the day it is the opening slot of tomorrow.
 */
export function earliestPickup(now: Date, h: PickupHours): { day: "today" | "tomorrow"; time: string } {
  // Broken settings fall back to the usual opening time and slot length instead of producing "NaN:NaN".
  const opening = /^\d{2}:\d{2}$/.test(h.open) ? h.open : "07:00"
  const open = atTime(now, opening)
  const slotMs = (h.slotMinutes > 0 ? h.slotMinutes : 15) * 60_000
  const steps = Math.floor((now.getTime() + h.cutoffMinutes * 60_000 - open.getTime()) / slotMs) + 1
  const start = new Date(open.getTime() + Math.max(0, steps) * slotMs)
  if (start.getTime() + slotMs > atTime(now, h.close).getTime()) return { day: "tomorrow", time: opening }
  return { day: "today", time: `${pad(start.getHours())}:${pad(start.getMinutes())}` }
}
