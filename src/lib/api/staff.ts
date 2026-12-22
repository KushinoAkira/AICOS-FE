import { env } from "../../config/env"
import { beLoyaltyApi, beNoticeApi, beStaffApi } from "./be/staff"
import { http } from "./http"

export type Period = "morning" | "afternoon"
export const PERIOD_LABEL: Record<Period, string> = { morning: "Ca sáng (07:00-14:30)", afternoon: "Ca chiều (14:30-22:00)" }

export interface Shift { id: string; date: string; period: Period; workShiftId?: string; shiftName?: string; startTime?: string; endTime?: string; userId: string; userName: string; branchId: string; checkInAtUtc: string | null; checkOutAtUtc: string | null; reviewed?: boolean; absent?: boolean
  /** An approved colleague works it instead: it is no longer this person's to work. */
  replaced?: boolean
  /** Where the shift stands: "requested" is a registration waiting for the manager, "rejected" was turned down. */
  status?: "requested" | "rejected" | "assigned" | "confirmed" | "declined" | "replaced"
  /** Why the manager rejected the registration. */
  rejectReason?: string }
/** The name and hours of the template the shift came from. */
export const shiftLabel = (s: Pick<Shift, "period" | "shiftName" | "startTime" | "endTime">) =>
  (s.shiftName ? `${s.shiftName} (${s.startTime}-${s.endTime})` : PERIOD_LABEL[s.period])

export interface Applicant { userId: string; name: string; branchName: string }
export interface Replacement { id: string; shift: Shift; reason: string; status: "open" | "filled" | "rejected"; applicants: Applicant[]; filledBy?: string; applied: boolean
  /** Why the manager turned the request down (status "rejected"). */
  rejectReason?: string
  /** How many colleagues signed up, waiting for the manager. */
  applications?: number }

/** The shift of a replacement has ended (it can no longer be taken). Times are shop time, as shown. */
export const replacementOver = (r: Replacement, now = new Date()) => new Date(`${r.shift.date}T${r.shift.endTime ?? "23:59"}:00`) <= now
export interface CashClosing { id: string; date: string; userName: string; expected: number; counted: number; variance: number; reason: string }

export interface LoyaltyVoucher {
  id: string; code: string; title: string; value: number; expiresAtUtc: string
  /** What it takes off, already worded: "Giảm 10%" or "Giảm 20.000 đ". */
  label?: string
  /** Smallest order it works on; 0 when there is none. */
  minOrder?: number
}
/** A voucher the member earns with orders: `counted` of `requiredOrders` so far; `claimedCode` once taken. */
export interface HuntVoucher {
  id: string; code: string; discountLabel: string; minOrder: number; expiresAtUtc: string
  requiredOrders: number; perOrder: number; countFromUtc: string; counted: number; claimed: boolean; claimedCode: string | null; canClaim: boolean
}
export interface LoyaltyMe { points: number; tier: string; nextTier: string | null; pointsToNext: number; /** Points the next tier starts at, for the progress bar. */ nextTierAt?: number; redeemPoints: number; vouchers: LoyaltyVoucher[]; history: { id: string; delta: number; reason: string; atUtc: string }[] }
/** A voucher the member earns with orders: `counted` of `requiredOrders` so far; `claimedCode` once taken. */
export interface HuntVoucher {
  id: string; code: string; discountLabel: string; minOrder: number; expiresAtUtc: string
  requiredOrders: number; perOrder: number; countFromUtc: string; counted: number; claimed: boolean; claimedCode: string | null; canClaim: boolean
}
export interface Notice { id: string; title: string; body: string; atUtc: string; read: boolean }

/**
 * The drawer the cashier takes over at the start of their running shift. `noShift`: no shift checked in yet. `opening`: what the previous
 * handover counted (who and when), `received`/`refunded`: cash that moved at the branch since then.
 */
export interface CashExpected {
  expected: number; closed: boolean; noShift?: boolean; shiftLabel?: string
  opening?: number; previousCashier?: string; previousAtUtc?: string; received?: number; refunded?: number
}

/** A colleague's shift on the branch calendar: name and role only. */
export interface TeamShift { id: string; workShiftId?: string; date: string; userName: string; role: "barista" | "cashier" | null; status: "requested" | "assigned" | "confirmed"; isMine: boolean }

const S = "/api/v1/staff"
const mockStaffApi = {
  shifts: (from: string) => http.get<Shift[]>(`${S}/shifts?from=${from}`),
  /** Everybody's registered and approved shifts of the branch for the 7 days from `from`. */
  team: (from: string) => http.get<TeamShift[]>(`${S}/team-shifts?from=${from}`),
  assign: (b: { date: string; period: Period; userId: string; workShiftId?: string }) => http.post<Shift>(`${S}/shifts`, b),
  unassign: (id: string) => http.delete<{ ok: true }>(`${S}/shifts/${id}`),
  myShifts: () => http.get<Shift[]>(`${S}/my-shifts`),
  checkIn: (id: string) => http.post<Shift>(`${S}/shifts/${id}/check-in`, {}),
  checkOut: (id: string) => http.post<Shift>(`${S}/shifts/${id}/check-out`, {}),
  replacements: () => http.get<Replacement[]>(`${S}/replacements`),
  openReplacement: (b: { shiftId: string; reason: string }) => http.post<Replacement>(`${S}/replacements`, b),
  apply: (id: string) => http.post<Replacement>(`${S}/replacements/${id}/apply`, {}),
  /** The requester takes back their own request while nobody is approved. */
  retract: (id: string) => http.post<Replacement>(`${S}/replacements/${id}/retract`, {}),
  /** The manager turns the request down and says why. */
  reject: (id: string, reason: string) => http.post<Replacement>(`${S}/replacements/${id}/reject`, { reason }),
  /** The manager puts somebody of the branch on the shift (whether or not they registered for it). */
  approve: (id: string, userId: string) => http.post<Replacement>(`${S}/replacements/${id}/approve`, { userId }),
  /** The employee registers for a shift template on a date; it waits for the manager to approve. */
  registerShift: (b: { workShiftId: string; date: string }) => http.post<Shift>(`${S}/shifts/register`, b),
  /** The employee takes back a registration that has not been decided. */
  withdrawShift: (id: string) => http.delete<{ ok: true }>(`${S}/shifts/${id}/registration`),
  /** Manager: registrations waiting for a decision, from the given date on. */
  pendingShifts: (from: string) => http.get<Shift[]>(`${S}/shifts/pending?from=${from}`),
  approveShift: (id: string) => http.post<Shift>(`${S}/shifts/${id}/approve`, {}),
  rejectShift: (id: string, reason: string) => http.post<Shift>(`${S}/shifts/${id}/reject`, { reason }),
  /** Manager: move a shift (or a registration) to another template and/or date. */
  editShift: (id: string, b: { workShiftId: string; date: string }) => http.put<Shift>(`${S}/shifts/${id}`, b),
  cashExpected: () => http.get<CashExpected>(`${S}/cash/expected`),
  cashClosings: () => http.get<CashClosing[]>(`${S}/cash/closings`),
  closeCash: (b: { counted: number; reason: string }) => http.post<CashClosing>(`${S}/cash/close`, b),
}
const mockLoyaltyApi = {
  me: () => http.get<LoyaltyMe>("/api/v1/loyalty/me"),
  redeem: () => http.post<LoyaltyMe>("/api/v1/loyalty/redeem", {}),
  hunts: () => http.get<HuntVoucher[]>("/api/v1/loyalty/hunts"),
  claim: (id: string) => http.post<{ code: string }>(`/api/v1/loyalty/hunts/${id}/claim`, {}),
}
const mockNoticeApi = {
  mine: () => http.get<Notice[]>("/api/v1/notifications/mine"),
  readAll: () => http.post<{ ok: true }>("/api/v1/notifications/read-all", {}),
}

/** Mock data in demo mode, the real gateway otherwise. */
export const staffApi: typeof mockStaffApi = env.useMock ? mockStaffApi : beStaffApi
export const loyaltyApi: typeof mockLoyaltyApi = env.useMock ? mockLoyaltyApi : beLoyaltyApi
export const noticeApi: typeof mockNoticeApi = env.useMock ? mockNoticeApi : beNoticeApi
