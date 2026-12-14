/** Pure rules of paying staff (payroll periods), shared by the manager's payroll page and the employee's payslips. */
import type { AdjustmentCategory, BankAccount, PayBreakdown, PayrollPeriod, PayrollPeriodStatus } from "./api/manage"

const today = () => new Date().toLocaleDateString("en-CA")

/** The period of the month, if any: the one that is not reopened, else the latest reopened one (to finalize it again). */
export function periodOf(periods: PayrollPeriod[], range: { from: string; to: string }): PayrollPeriod | null {
  const same = periods.filter((p) => p.from === range.from && p.to === range.to)
  return same.find((p) => p.status !== "Reopened") ?? same.sort((a, b) => b.finalizedAtUtc.localeCompare(a.finalizedAtUtc))[0] ?? null
}

/** Why the month cannot be finalized yet, or null. Mirrors `payroll.period_not_over` and `payroll.unreviewed_records`. */
export function finalizeBlocker(range: { to: string }, unreviewed: number, now = today()): string | null {
  if (range.to >= now) return "Chỉ chốt được khi tháng đã qua."
  if (unreviewed > 0) return `Còn ${unreviewed} ca chưa duyệt.`
  return null
}

/** Mirrors the Workforce service: the bank, the number and the name together (or none, to clear it); 6-30 letters or digits. */
export function bankAccountError(b: BankAccount): string | null {
  const parts = [b.bankName, b.accountNumber, b.accountName].filter((p) => !!p?.trim()).length
  if (parts !== 0 && parts !== 3) return "Nhập đủ ngân hàng, số tài khoản và tên chủ tài khoản (hoặc để trống cả ba để xóa)."
  if ((b.bankName ?? "").trim().length > 50) return "Tên ngân hàng tối đa 50 ký tự."
  if ((b.accountName ?? "").trim().length > 100) return "Tên chủ tài khoản tối đa 100 ký tự."
  const n = (b.accountNumber ?? "").trim()
  if (n && !/^[A-Za-z0-9]{6,30}$/.test(n)) return "Số tài khoản gồm 6-30 chữ hoặc số, không có khoảng trắng."
  return null
}

/**
 * Where a month stands: a draft (not finalized), finalized with some pay left, paid, or reopened to be corrected. The draft is the live
 * summary of the approved attendance; finalizing freezes it. A reopened period locks nothing until it is finalized again.
 */
export type MonthPayState = "open" | "finalized" | "paid" | "reopened"
export function monthPayState(periods: PayrollPeriod[], range: { from: string; to: string }): MonthPayState {
  const p = periodOf(periods, range)
  if (!p) return "open"
  if (p.status === "Reopened") return "reopened"
  return p.status === "Paid" ? "paid" : "finalized"
}

/** What the manager reads for each state. The draft is "Bản nháp (chưa chốt)"; the short form fits a month tile. */
export const MONTH_STATE_LABEL: Record<MonthPayState, { short: string; long: string }> = {
  open: { short: "Bản nháp", long: "Bản nháp (chưa chốt)" },
  finalized: { short: "Đã chốt", long: "Đã chốt" },
  paid: { short: "Đã trả", long: "Đã trả" },
  reopened: { short: "Đã mở lại", long: "Đã mở lại" },
}

/** The status of a frozen period, in Vietnamese. */
export const PERIOD_STATUS_LABEL: Record<PayrollPeriodStatus, string> = { Finalized: "Đã chốt", Paid: "Đã trả", Reopened: "Đã mở lại" }

// ---------- what a line is made of
/** Anything with the money of a payroll line: a live line, a frozen line, or a payslip. */
export type PayFigures = PayBreakdown & { basePay: number; overtimePay: number; replacementPay: number; adjustments: number }

/** A part of the pay: income adds to it, a deduction is subtracted. `amount` is always positive. */
export interface PayPart { key: string; label: string; amount: number; kind: "income" | "deduction" }

/**
 * Older workforce images (and lines frozen before the redesign) have no breakdown: their adjustment becomes a bonus when positive and a
 * penalty when negative, which is what the redesign's migration does too.
 */
function breakdownOf(l: PayFigures) {
  const known = l.allowance !== undefined || l.bonus !== undefined || l.penalty !== undefined || l.advance !== undefined || l.insuranceDeduction !== undefined
  return known
    ? { allowance: l.allowance ?? 0, bonus: l.bonus ?? 0, insurance: l.insuranceDeduction ?? 0, penalty: l.penalty ?? 0, advance: l.advance ?? 0 }
    : { allowance: 0, bonus: Math.max(0, l.adjustments), insurance: 0, penalty: Math.max(0, -l.adjustments), advance: 0 }
}

/** Every part of the pay that is not zero, income first, in the order of a payslip. The base pay is always listed. */
export function payParts(l: PayFigures): PayPart[] {
  const b = breakdownOf(l)
  const parts: PayPart[] = [
    { key: "base", label: "Lương theo công", amount: l.basePay, kind: "income" },
    { key: "overtime", label: "Tăng ca", amount: l.overtimePay, kind: "income" },
    { key: "replacement", label: "Ca thay thế", amount: l.replacementPay, kind: "income" },
    { key: "allowance", label: "Phụ cấp", amount: b.allowance, kind: "income" },
    { key: "bonus", label: "Thưởng", amount: b.bonus, kind: "income" },
    { key: "insurance", label: "Bảo hiểm", amount: b.insurance, kind: "deduction" },
    { key: "penalty", label: "Phạt", amount: b.penalty, kind: "deduction" },
    { key: "advance", label: "Tạm ứng", amount: b.advance, kind: "deduction" },
  ]
  return parts.filter((p) => p.key === "base" || p.amount !== 0)
}

export const incomeOf = (l: PayFigures) => payParts(l).filter((p) => p.kind === "income").reduce((s, p) => s + p.amount, 0)
export const deductionsOf = (l: PayFigures) => payParts(l).filter((p) => p.kind === "deduction").reduce((s, p) => s + p.amount, 0)
/** What is paid: income minus deductions, never below 0 (the server floors it the same way). */
export const netOf = (l: PayFigures) => Math.max(0, incomeOf(l) - deductionsOf(l))

// ---------- a line in a few words
const hoursText = (h: number) => (Number.isInteger(h) ? `${h}` : h.toFixed(1))
export const contractLabel = (c: string) => (c === "FullTime" ? "Toàn thời gian" : "Bán thời gian")

/** "Toàn thời gian · 26 ngày công (1 phép) · 192 giờ · 6 giờ tăng ca": the days counted for pay and the hours behind them. */
export function workMeta(l: { contractType: string; workedDays: number; regularHours: number; overtimeHours?: number; replacementHours?: number; paidDays?: number; paidLeaveDays?: number }): string {
  return [
    contractLabel(l.contractType),
    `${l.paidDays ?? l.workedDays} ngày công${l.paidLeaveDays ? ` (${l.paidLeaveDays} phép)` : ""}`,
    `${hoursText(l.regularHours)} giờ`,
    l.overtimeHours ? `${hoursText(l.overtimeHours)} giờ tăng ca` : null,
    l.replacementHours ? `${hoursText(l.replacementHours)} giờ ca thay` : null,
  ].filter(Boolean).join(" · ")
}

// ---------- adjustments
export const ADJUSTMENT_LABEL: Record<AdjustmentCategory, string> = { Bonus: "Thưởng", Penalty: "Phạt", Advance: "Tạm ứng", Allowance: "Phụ cấp", Other: "Khác" }

/**
 * The signed amount the server wants for what the manager typed. Bonus and allowance add, penalty and advance deduct, so the manager
 * types a plain positive number and the sign follows the category; "Khác" keeps the typed sign (negative deducts). Mirrors the server's
 * check, which refuses a bonus below zero or a penalty above it.
 */
export function signedAdjustment(category: AdjustmentCategory, typed: string): { amount: number } | { error: string } {
  const text = typed.trim()
  if (!/^-?\d+$/.test(text) || Number(text) === 0) return { error: "Nhập số tiền khác 0 (số nguyên, đơn vị đồng)." }
  const n = Number(text)
  if (Math.abs(n) > 50_000_000) return { error: "Mỗi khoản điều chỉnh tối đa 50.000.000 ₫." }
  if (category === "Other") return { amount: n }
  if (n < 0) return { error: `Nhập số dương, hệ thống tự ${category === "Bonus" || category === "Allowance" ? "cộng" : "trừ"} theo loại "${ADJUSTMENT_LABEL[category]}".` }
  return { amount: category === "Penalty" || category === "Advance" ? -n : n }
}

// ---------- pay of an employee
/**
 * The base salary (full-time) or hourly rate (part-time) typed on an employee profile: empty means "use the brand pay rules" (null).
 * Whole dong, above 0, at most what the server accepts.
 */
export function parseEmployeePay(contract: "FullTime" | "PartTime", typed: string): { value: number | null } | { error: string } {
  const text = typed.replace(/[.\s]/g, "")
  if (!text) return { value: null }
  if (!/^\d+$/.test(text) || Number(text) === 0) return { error: contract === "FullTime" ? "Lương cơ bản là số nguyên lớn hơn 0 (₫/tháng)." : "Đơn giá giờ là số nguyên lớn hơn 0 (₫/giờ)." }
  const n = Number(text)
  const max = contract === "FullTime" ? 1_000_000_000 : 10_000_000
  if (n > max) return { error: `Tối đa ${new Intl.NumberFormat("vi-VN").format(max)} ₫.` }
  return { value: n }
}

/** The `count` months up to `current` (yyyy-MM), oldest first. */
export function recentMonths(current: string, count: number): string[] {
  const [y, m] = current.split("-").map(Number)
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
  })
}

/** "2026-10" -> "Tháng 10/2026". */
export const monthLabel = (month: string) => `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`
