import { ApiError, http, downloadFile } from "./http"
import type { RefundApprover } from "../refundDecision"
import { itemsOf, type Raw } from "./be/util"

/** Older workforce images omit period/manager payroll routes — treat missing lists as empty so the page still shows draft summary. */
async function emptyIfMissing<T>(load: () => Promise<T[]>, fallback: T[] = []): Promise<T[]> {
  try {
    return await load()
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return fallback
    throw e
  }
}

/** Real backend, management side: reports, staff records, attendance, cash closing, payroll, tables, reconciliation, audit. */

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00`)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
export const today = () => addDays(new Date().toLocaleDateString("en-CA"), 0)

/** First and last day of a `yyyy-mm` month. */
export const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number)
  const last = new Date(y!, m!, 0).getDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` }
}

// ---------- reports
export interface RevenueTotals { orders: number; paidOrders: number; grossRevenue: number; refunded: number; netRevenue: number; averageOrderValue: number }
export interface BranchRevenue extends RevenueTotals { branchId: string; branchName: string; revenueShare: number }
export interface ChainReport { from: string; to: string; totals: RevenueTotals; branches: BranchRevenue[]; days: DayRevenue[] }
export interface MethodRevenue { method: string; orders: number; grossRevenue: number; refunded: number; netRevenue: number; share: number }
export interface HourCount { hour: number; orders: number }
export interface DayRevenue { date: string; orders: number; grossRevenue: number }
export interface ReportInsights {
  products: { productId: string; name: string; category: string; qty: number; revenue: number }[]
  categories: { category: string; qty: number; revenue: number; share: number }[]
  discount: { orders: number; amount: number; byCode: { code: string; orders: number; amount: number }[] }
  cancelled: { orders: number; rate: number; value: number; byReason: { reason: string; orders: number }[] }
}
export interface BranchReport {
  from: string; to: string; branchId: string; branchName: string; totals: RevenueTotals
  paymentMethods: MethodRevenue[]; orderTypes: { orderType: string; orders: number }[]; hours: HourCount[]; peakHours: HourCount[]; days: DayRevenue[]
}
export interface FinanceReport {
  from: string; to: string
  breakdown: { listRevenue: number; discount: number; netRevenue: number; paidOrders: number }
  /** Paid, then cancelled: the money went back outside the system and is not revenue. */
  paidThenCancelled: { orders: number; amount: number }
  /** weekday 1 = Monday ... 7 = Sunday; `days` is how many such days the period holds. */
  weekdays: { weekday: number; days: number; orders: number; revenue: number }[]
  orderTypes: { orderType: string; orders: number; revenue: number }[]
}
/** Payment method names from the report, as the shop reads them. */
export const PAYMENT_METHOD_LABEL: Record<string, string> = { Cash: "Tiền mặt", Online: "Trực tuyến", Mock: "Mock", VietQR: "VietQR", Momo: "Momo", ZaloPay: "ZaloPay" }

export const reportApi = {
  chain: (q: { from: string; to: string }) => http.get<ChainReport>("/reporting/chain", { query: q }),
  branch: (q: { from: string; to: string; branchId?: string }) => http.get<BranchReport>("/reporting/branch", { query: q }),
  insights: (q: { from: string; to: string; branchId?: string }) => http.get<ReportInsights>("/reporting/insights", { query: q }),
  /** Older reporting images have no finance route: the page then simply leaves those figures out. */
  finance: async (q: { from: string; to: string; branchId?: string }): Promise<FinanceReport | null> => {
    try {
      return await http.get<FinanceReport>("/reporting/finance", { query: q })
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    }
  },
  paymentMethods: (q: { from: string; to: string; branchId?: string }) => http.get<MethodRevenue[]>("/reporting/payment-methods", { query: q }),
  peakHours: (q: { from: string; to: string; branchId?: string }) => http.get<HourCount[]>("/reporting/peak-hours", { query: q }),
  exportChain: (q: { from: string; to: string }) => downloadFile("/reporting/chain/export", q, `bao-cao-chuoi-${q.from}-${q.to}.csv`),
  exportBranch: (q: { from: string; to: string; branchId?: string }) => downloadFile("/reporting/branch/export", q, `bao-cao-chi-nhanh-${q.from}-${q.to}.csv`),
}

// ---------- staff records
export type ContractType = "FullTime" | "PartTime"
export interface Employee { id: string; branchId: string; userId: string; fullName: string; role: string; position: string | null; hireDate: string | null; contractType: ContractType; status: "Active" | "Inactive"; baseSalary?: number | null; hourlyRate?: number | null }
/** Pay of one employee: a monthly base salary (full-time) or an hourly rate (part-time); null falls back to the brand pay rules. */
export interface EmployeePay { baseSalary: number | null; hourlyRate: number | null }
export const employeeApi = {
  list: async () => itemsOf(await http.get<Employee[]>("/workforce/employees")),
  create: (b: { userId: string; branchId: string | null; fullName: string; position: string | null; hireDate: string | null; contractType: ContractType } & Partial<EmployeePay>) => http.post<Employee>("/workforce/employees", b),
  update: (id: string, b: { fullName: string; position: string | null; hireDate: string | null; contractType: ContractType } & Partial<EmployeePay>) => http.put<Employee>(`/workforce/employees/${id}`, b),
  setStatus: (id: string, status: Employee["status"]) => http.patch<Employee>(`/workforce/employees/${id}/status`, { status }),
}

// ---------- attendance
export interface AssignmentRow {
  id: string; branchId: string; employeeId: string; employeeName: string; shiftName: string; workDate: string; startTime: string; endTime: string
  isReplacement: boolean; checkInAtUtc: string | null; checkOutAtUtc: string | null; reviewStatus: "Unreviewed" | "Approved"; isAbsent: boolean
  adjustedCheckInAtUtc: string | null; adjustedCheckOutAtUtc: string | null; reviewNote: string | null; workedHours: number
  /** Set by the manager over the automatic status: Late, LeftEarly, ExcusedAbsence, UnexcusedAbsence, Other. */
  managerStatus?: string | null
  managerNote?: string | null
}
export type AttendanceState = "Upcoming" | "InProgress" | "Worked" | "MissingCheckOut" | "NoShow" | string
export interface AttendanceRow { shift: AssignmentRow; state: AttendanceState; isLate: boolean; lateMinutes: number; leftEarly: boolean; scheduledHours: number; workedHours: number }
export interface AttendanceSummary { employeeId: string; employeeName: string; contractType: ContractType; shifts: number; scheduledHours: number; workedHours: number; lateCount: number; absences: number; noShows: number; pendingReview: number }
/** A shift template of the branch: what a row of the schedule is. */
export interface WorkShift { id: string; branchId: string; name: string; startTime: string; endTime: string; hours: number; isActive: boolean; baristasNeeded: number; cashiersNeeded: number }
export const workShiftApi = {
  list: () => http.get<WorkShift[]>("/workforce/work-shifts"),
  save: (id: string | null, b: { name: string; startTime: string; endTime: string; baristasNeeded?: number; cashiersNeeded?: number }) => (id ? http.put<WorkShift>(`/workforce/work-shifts/${id}`, b) : http.post<WorkShift>("/workforce/work-shifts", b)),
  setActive: (id: string, isActive: boolean) => http.patch<WorkShift>(`/workforce/work-shifts/${id}/status`, { isActive }),
  /** Only a paused template that no coming shift uses; one with past shifts is hidden and kept for attendance and payroll. */
  remove: (id: string) => http.delete<void>(`/workforce/work-shifts/${id}`),
}

export type StaffSupportStatus = "Open" | "Filled" | "Cancelled"
export type StaffSupportAssignmentStatus = "Assigned" | "Withdrawn"
export interface StaffSupportAssignment {
  id: string
  offeringBranchId: string
  offeringBranchName: string
  employeeId: string
  employeeName: string
  role: string
  shiftAssignmentId: string | null
  status: StaffSupportAssignmentStatus
}
/** A peak-time ask from one branch. Other branches send their own staff; the shift is worked at the branch that asked. */
export interface StaffSupportRequest {
  id: string
  branchId: string
  branchName: string
  workDate: string
  startTime: string
  endTime: string
  shiftName: string
  workShiftId: string
  headcount: number
  filledCount: number
  reason: string
  /** The role the branch is short of. Empty on requests made before the role was asked for: those take either. */
  role?: "Barista" | "Cashier" | null
  status: StaffSupportStatus
  createdAtUtc: string
  assignments: StaffSupportAssignment[]
}
export const staffSupportApi = {
  list: () => http.get<StaffSupportRequest[]>("/workforce/staff-support-requests"),
  create: (b: { workShiftId: string; workDate: string; headcount: number; reason: string; role: "Barista" | "Cashier" }) => http.post<StaffSupportRequest>("/workforce/staff-support-requests", b),
  assign: (id: string, employeeId: string) => http.post<StaffSupportRequest>(`/workforce/staff-support-requests/${id}/assign`, { employeeId }),
  withdraw: (id: string, assignmentId: string) => http.post<StaffSupportRequest>(`/workforce/staff-support-requests/${id}/assignments/${assignmentId}/withdraw`, {}),
  cancel: (id: string) => http.post<StaffSupportRequest>(`/workforce/staff-support-requests/${id}/cancel`, {}),
}

export const attendanceApi = {
  report: (q: { from: string; to: string; employeeId?: string; reviewStatus?: string }) => http.get<{ from: string; to: string; rows: AttendanceRow[]; summary: AttendanceSummary[] }>("/workforce/attendance/report", { query: q }),
  approve: (id: string, note?: string) => http.post<Raw>(`/workforce/attendance/${id}/approve`, { note: note ?? null }),
  approveRange: (b: { from: string; to: string }) => http.post<{ approved: number; needsAttention: number }>("/workforce/attendance/approve-range", b),
  adjust: (id: string, b: { checkInAt: string | null; checkOutAt: string | null; reason: string }) => http.post<Raw>(`/workforce/attendance/${id}/adjust`, b),
  absent: (id: string, reason: string) => http.post<Raw>(`/workforce/attendance/${id}/absent`, { reason }),
  /** Empty status goes back to the automatic status (from check-in and check-out). */
  setStatus: (id: string, b: { status: string; note: string }) => http.post<Raw>(`/workforce/attendance/${id}/status`, { status: b.status || null, note: b.note.trim() || null }),
}

// ---------- cash closing
export interface CashClosing {
  id: string; branchId: string; employeeName: string; workDate: string; startTime: string; endTime: string; expectedAmount: number; countedAmount: number; difference: number
  cashierNote: string | null; status: "PendingReview" | "Confirmed"; managerNote: string | null; submittedAtUtc: string; confirmedAtUtc: string | null
  /** What the previous handover left in the drawer (0 for the first one of the day). */
  openingAmount?: number
}
export interface CashClosingDetails {
  closing: CashClosing; cashReceived: number; cashRefunded: number
  cashTransactions: { orderId: string | null; amount: number; occurredAtUtc: string; isRefund: boolean }[]
  orderExceptions: Raw[]; unresolvedExceptions: number
}
export const cashClosingApi = {
  list: async () => itemsOf(await http.get<CashClosing[]>("/workforce/cash-closings")),
  details: (id: string) => http.get<CashClosingDetails>(`/workforce/cash-closings/${id}/details`),
  confirm: (id: string, b: { note: string | null; acknowledgeExceptions: boolean }) => http.post<CashClosing>(`/workforce/cash-closings/${id}/confirm`, b),
}

// ---------- payroll
/**
 * The salary components of a line (live, frozen or on a payslip). Older workforce images leave them out: read them through `payrollPeriod.ts`
 * (`payParts`, `incomeOf`, `deductionsOf`), which treats a missing field as 0. Every amount is positive; deductions are subtracted.
 */
export interface PayBreakdown {
  /** Working days paid: attendance days plus paid leave days, without double counting. */
  paidDays?: number; paidLeaveDays?: number
  allowance?: number; bonus?: number; attendanceBonus?: number; advance?: number
}
export interface PayrollLine extends PayBreakdown {
  employeeId: string; employeeName: string; branchId: string; contractType: ContractType; workedDays: number; regularHours: number; replacementHours: number
  absences: number; unreviewedRecords: number; basePay: number; replacementPay: number; adjustments: number
  /** Net pay: income minus deductions, never below 0. */
  totalPay: number
  totalIncome?: number; totalDeductions?: number
}
export interface PayrollSummary {
  from: string; to: string
  rules: { isConfigured: boolean; fullTimeDayRate?: number | null; partTimeHourRate?: number | null; replacementHourRate?: number | null; standardWorkingDays?: number | null; fullTimeAllowance?: number | null; allowanceProrated?: boolean | null }
  lines: PayrollLine[]
  totals: { basePay: number; replacementPay: number; adjustments: number; totalPay: number; unreviewedRecords: number; allowance?: number; bonus?: number; attendanceBonus?: number; advance?: number; totalIncome?: number; totalDeductions?: number }
}
/** Bonus, Allowance and Other are positive amounts, Advance negative. Penalty only comes from old rows. */
export type AdjustmentCategory = "Bonus" | "Penalty" | "Advance" | "Allowance" | "Other"
export interface PayrollAdjustment { id: string; employeeId: string; employeeName: string; workDate: string; amount: number; reason: string; createdAtUtc: string; category?: AdjustmentCategory }
export interface PaidLeaveDay { id: string; employeeId: string; employeeName: string; date: string; reason: string; createdAtUtc: string }
export const payrollApi = {
  /** `branchId`: only read for the brand admin (a manager always gets their own branch). */
  summary: (q: { from: string; to: string; branchId?: string }) => http.get<PayrollSummary>("/workforce/payroll/summary", { query: q }),
  exportSummary: (q: { from: string; to: string; branchId?: string }) => downloadFile("/workforce/payroll/export", { ...q, format: "xlsx" }, `bang-luong-${q.from}.xlsx`),
  exportRecords: (q: { from: string; to: string; branchId?: string }) => downloadFile("/workforce/payroll/records/export", { ...q, format: "xlsx" }, `cham-cong-${q.from}.xlsx`),
  adjustments: async (q: { from: string; to: string; employeeId?: string }) => itemsOf(await http.get<PayrollAdjustment[]>("/workforce/payroll/adjustments", { query: q })),
  addAdjustment: (b: { employeeId: string; workDate: string; amount: number; reason: string; category?: AdjustmentCategory }) => http.post<PayrollAdjustment>("/workforce/payroll/adjustments", b),
  removeAdjustment: (id: string) => http.delete<void>(`/workforce/payroll/adjustments/${id}`),
  /** Paid leave days of full-time staff: counted as paid working days. */
  paidLeave: async (q: { from: string; to: string; employeeId?: string }) => emptyIfMissing(async () => itemsOf(await http.get<PaidLeaveDay[]>("/workforce/payroll/paid-leave", { query: q }))),
  addPaidLeave: (b: { employeeId: string; date: string; reason: string }) => http.post<PaidLeaveDay>("/workforce/payroll/paid-leave", b),
  removePaidLeave: (id: string) => http.delete<void>(`/workforce/payroll/paid-leave/${id}`),
}

// ---------- payroll periods: finalize (the pay freezes and the days lock), pay, reopen
export type PayrollPeriodStatus = "Finalized" | "Paid" | "Reopened"
export type PayoutMethod = "BankTransfer" | "Cash"
export interface PayrollPeriodLine extends PayBreakdown {
  employeeId: string; employeeName: string; contractType: ContractType; workedDays: number; regularHours: number; replacementHours: number
  basePay: number; replacementPay: number; adjustments: number; grossPay: number; netPay: number
  bankName: string | null; bankAccountNumber: string | null; bankAccountName: string | null
  isPaid: boolean; paidAtUtc: string | null; payoutMethod: PayoutMethod | null; payoutReference: string | null
  /** When the employee confirmed the money arrived; null while the payer's transfer is still unconfirmed. */
  receivedAtUtc?: string | null
}
/** `NoBankAccount`: cannot be transferred. `DeductionsExceedPay`: nothing to pay. */
export interface PayrollWarning { employeeId: string; employeeName: string; code: "NoBankAccount" | "DeductionsExceedPay" | string; message: string }
/** Staff: baristas and cashiers of a branch, paid by its manager. Managers: the branch managers of the brand, paid by the brand admin. */
export type PayrollKind = "Staff" | "Managers"
export interface PayrollPeriod {
  id: string; branchId: string; kind?: PayrollKind; from: string; to: string; status: PayrollPeriodStatus; finalizedAtUtc: string; finalizedBy: string | null
  reopenedAtUtc: string | null; reopenReason: string | null; totalNet: number; totalPaid: number; employees: number; paid: number
  /** Only on a single period (GET /periods/{id}, finalize, pay, reopen); the list leaves them out. */
  lines: PayrollPeriodLine[] | null
  warnings: PayrollWarning[]
}
export interface BankAccount { bankName: string | null; accountNumber: string | null; accountName: string | null }
export const payrollPeriodApi = {
  /** Staff periods; `branchId` is only read for the brand admin. */
  list: (branchId?: string) =>
    emptyIfMissing(async () => itemsOf(await http.get<PayrollPeriod[]>("/workforce/payroll/periods", { query: { branchId } }))),
  get: (id: string) => http.get<PayrollPeriod>(`/workforce/payroll/periods/${id}`),
  finalize: (b: { from: string; to: string }) => http.post<PayrollPeriod>("/workforce/payroll/periods", b),
  recordPayout: (id: string, b: { employeeIds: string[]; method: PayoutMethod; reference: string | null }) => http.post<PayrollPeriod>(`/workforce/payroll/periods/${id}/payments`, b),
  reopen: (id: string, reason: string) => http.post<PayrollPeriod>(`/workforce/payroll/periods/${id}/reopen`, { reason }),
  bankTransfer: (p: PayrollPeriod) => downloadFile(`/workforce/payroll/periods/${p.id}/bank-transfer`, {}, `chuyen-khoan-luong-${p.from}-${p.to}.csv`),
  /** All three parts, or all null to clear the account. */
  setBankAccount: (employeeId: string, b: BankAccount) => http.put<unknown>(`/workforce/employees/${employeeId}/bank-account`, b),
}

// ---------- the brand admin pays the branch managers a monthly salary
export interface ManagerSalary {
  employeeId: string; userId: string; fullName: string; branchId: string; monthlySalary: number; status: "Active" | "Inactive"
  bankName: string | null; bankAccountNumber: string | null; bankAccountName: string | null
}
export const managerPayrollApi = {
  managers: () => emptyIfMissing(async () => itemsOf(await http.get<ManagerSalary[]>("/workforce/payroll/managers"))),
  setSalary: (userId: string, monthlySalary: number) => http.put<ManagerSalary>(`/workforce/payroll/managers/${userId}/salary`, { monthlySalary }),
  periods: () => emptyIfMissing(async () => itemsOf(await http.get<PayrollPeriod[]>("/workforce/payroll/manager-periods"))),
  /** `month` is yyyy-MM; a bonus is positive, a deduction negative. */
  finalize: (b: { month: string; adjustments: { employeeId: string; amount: number }[] }) => http.post<PayrollPeriod>("/workforce/payroll/manager-periods", b),
}

// ---------- the signed-in employee's own pay
export interface Payslip extends PayBreakdown {
  periodId: string; branchId: string; kind?: PayrollKind; from: string; to: string; periodStatus: PayrollPeriodStatus; workedDays: number; regularHours: number
  replacementHours: number; basePay: number; replacementPay: number; adjustments: number; grossPay: number; netPay: number
  bankName: string | null; bankAccountHint: string | null; isPaid: boolean; paidAtUtc: string | null; payoutMethod: PayoutMethod | null; payoutReference: string | null
  /** Who recorded the payment; absent on older servers and for accounts without an employee profile. */
  paidByName?: string | null
  /** Toàn thời gian hay bán thời gian; absent on older servers. */
  contractType?: ContractType
  /** Tên chi nhánh đã trả kỳ lương này; absent on older servers. */
  branchName?: string | null
  /** When the employee confirmed receiving the money; null until then (the payer's `paidAtUtc` is the transfer). */
  receivedAtUtc?: string | null
}
export const myPayApi = {
  /** The employee confirms this period's money arrived. Only after the payer recorded the transfer. */
  confirmReceived: (periodId: string) => http.post<unknown>(`/workforce/payroll/payslips/${periodId}/received`, {}),
  payslips: () => emptyIfMissing(async () => itemsOf(await http.get<Payslip[]>("/workforce/payroll/payslips/mine"))),
  async bankAccount(): Promise<BankAccount> {
    const me = await http.get<{ bankName?: string | null; bankAccountNumber?: string | null; bankAccountName?: string | null }>("/workforce/employees/me")
    return { bankName: me.bankName ?? null, accountNumber: me.bankAccountNumber ?? null, accountName: me.bankAccountName ?? null }
  },
  setBankAccount: (b: BankAccount) => http.put<unknown>("/workforce/employees/me/bank-account", b),
}

const PAYROLL_ERRORS: Record<string, string> = {
  "payroll.period_locked": "Ngày này thuộc kỳ lương đã chốt. Mở lại kỳ lương trước khi sửa chấm công hoặc điều chỉnh.",
  "payroll.period_not_over": "Chỉ chốt được những ngày đã qua: kỳ lương phải kết thúc trước hôm nay.",
  "payroll.period_overlap": "Một phần các ngày này đã nằm trong kỳ lương đã chốt của chi nhánh.",
  "payroll.unreviewed_records": "Còn ca chưa duyệt trong kỳ. Duyệt, sửa hoặc đánh vắng các ca đó trước khi chốt.",
  "payroll.already_paid": "Có người trong danh sách đã được trả lương kỳ này. Danh sách đã được tải lại.",
  "payroll.nothing_to_pay": "Không có khoản lương nào để trả cho người đã chọn.",
  "payroll.period_paid": "Kỳ lương đã trả xong nên không mở lại được.",
  "payroll.period_reopened": "Kỳ lương đang mở lại để sửa. Chốt lại trước khi trả lương.",
  "payroll.rules_missing": "Thương hiệu chưa cấu hình quy tắc lương.",
  "payroll.manager_pays_staff": "Lương nhân viên do quản lý chi nhánh chốt và trả. Chủ thương hiệu chỉ xem.",
  "payroll.paid_leave_full_time_only": "Ngày nghỉ phép có lương chỉ áp dụng cho nhân viên toàn thời gian.",
  "payroll.paid_leave_duplicate": "Nhân viên này đã có ngày nghỉ phép có lương vào ngày đó.",
  "payroll.manager_adjustment": "Thưởng hoặc trừ lương của quản lý được nhập khi chủ thương hiệu chốt lương quản lý.",
  "payroll.no_managers": "Chưa quản lý nào có mức lương tháng. Nhập mức lương trước khi chốt.",
}
/** Vietnamese for the Workforce service's payroll refusals; anything else keeps the server's message. */
export function payrollErrorMessage(e: { message: string; code?: string }): string {
  return (e.code && PAYROLL_ERRORS[e.code]) || e.message
}

// ---------- tables and areas
export interface Area { id: string; branchId: string; name: string; sortOrder: number; tableCount: number }
/** What the plan of the brand allows; null is unlimited. */
export interface PlanLimits { hasPlan: boolean; planName: string | null; maxBranches: number | null; maxStaffAccounts: number | null; maxTablesPerBranch: number | null }
export const planLimitsApi = { get: () => http.get<PlanLimits>("/identity/subscription/limits") }

export interface DiningTable { id: string; branchId: string; areaId: string; areaName: string; tableCode: string; capacity: number; positionX: number | null; positionY: number | null; status: "Available" | "Occupied" | "OutOfService"; qrToken: string; qrIssuedAtUtc: string }
/** One table to create: the area by id (generate) or by name (CSV, where a new name creates it). */
export interface TableBatchRow { areaId?: string; areaName?: string; tableCode: string; capacity: number; positionX?: number; positionY?: number }

/** Non-table places on the floor plan (UC-25). Matches BE FacilityKind. */
export type FacilityKind = "Wc" | "Bar" | "Cashier" | "Stairs" | "Entrance" | "AirConditioned" | "Outdoor" | "Balcony"
export interface TableFacility {
  id: string
  branchId: string
  areaId: string
  type: FacilityKind | string
  positionX: number
  positionY: number
  width: number
  height: number
  note: string | null
}

/** A Brand Admin names the branch; a manager always works on their own. */
export const tableApi = {
  list: async (branchId?: string) => itemsOf(await http.get<DiningTable[]>("/tables/dining-tables", { query: { branchId } })),
  areas: async (branchId?: string) => itemsOf(await http.get<Area[]>("/tables/areas", { query: { branchId } })),
  addArea: (name: string, branchId?: string, sortOrder = 0) =>
    http.post<Area>("/tables/areas", { branchId, name, sortOrder }),
  updateArea: (id: string, body: { name: string; sortOrder: number }) =>
    http.put<Area>(`/tables/areas/${id}`, body),
  cloneFloorPlan: (fromBranchId: string, toBranchIds: string[]) => http.post<{ branches: { branchId: string; tables: number; areasCreated: number }[] }>("/tables/floor-plan/clone", { fromBranchId, toBranchIds }),
  saveLayout: (positions: { tableId: string; positionX: number; positionY: number }[], branchId?: string) => http.put<{ moved: number }>("/tables/floor-plan/layout", { branchId, positions }),
  batch: (rows: TableBatchRow[], branchId?: string) => http.post<{ created: number; areasCreated: number; tables: DiningTable[] }>("/tables/dining-tables/batch", { branchId, rows }),
  removeArea: (id: string) => http.delete<void>(`/tables/areas/${id}`),
  facilities: async (branchId?: string, areaId?: string) =>
    itemsOf(await http.get<TableFacility[]>("/tables/facilities", { query: { branchId, areaId } })),
  addFacility: (b: {
    branchId?: string
    areaId: string
    type: FacilityKind
    positionX: number
    positionY: number
    width?: number
    height?: number
    note?: string | null
  }) => http.post<TableFacility>("/tables/facilities", b),
  updateFacility: (id: string, b: {
    areaId: string
    type: FacilityKind | string
    positionX: number
    positionY: number
    width: number
    height: number
    note?: string | null
  }) => http.put<TableFacility>(`/tables/facilities/${id}`, b),
  removeFacility: (id: string) => http.delete<void>(`/tables/facilities/${id}`),
  create: (b: {
    branchId?: string
    areaId: string
    tableCode: string
    capacity: number
    positionX?: number
    positionY?: number
  }) => http.post<DiningTable>("/tables/dining-tables", b),
  update: (id: string, b: { areaId: string; tableCode: string; capacity: number }) => http.put<DiningTable>(`/tables/dining-tables/${id}`, b),
  setStatus: (id: string, status: DiningTable["status"]) => http.patch<DiningTable>(`/tables/dining-tables/${id}/status`, { status }),
  regenerateQr: (id: string) => http.post<DiningTable>(`/tables/dining-tables/${id}/qr/regenerate`, {}),
  remove: (id: string) => http.delete<void>(`/tables/dining-tables/${id}`),
}

// ---------- reconciliation and refunds
export interface Discrepancy { code: string; message: string; paymentId: string | null; orderId: string | null; amount: number | null }
export interface ReconciliationReport {
  from: string; to: string; paymentCount: number; paidCount: number; gross: number; refunded: number; net: number; refundsPendingApproval: number
  byMethod: { method: string; count: number; gross: number; refunded: number; net: number }[]
  byStatus: Record<string, number>
  discrepancies: Discrepancy[]
}
export interface Refund {
  id: string; paymentId: string; branchId: string; orderId: string; amount: number; kind: string; reason: string; status: string; withinPolicy: boolean
  /** Who asked for it: that person cannot approve it (unless brand admin). */
  requestedBy: string | null
  decidedBy: string | null; decidedAtUtc: string | null; decisionNote: string | null; createdAtUtc: string
  /** Set when the customer asked for the money on their bank account: the brand admin transfers it by hand, then approves with the reference. */
  bankName?: string | null; bankAccountNumber?: string | null; bankAccountHolder?: string | null
  providerReference?: string | null
}
export const reconciliationApi = {
  report: (q: { from: string; to: string }) => http.get<ReconciliationReport>("/payments/reconciliation", { query: q }),
  auto: (q: { from: string; to: string }) => http.get<{ orders: number; matched: number; discrepancies: Discrepancy[] }>("/payments/reconciliation/auto", { query: q }),
  /** The branch manager gets the refunds of their own branch only (the server filters by the token). */
  /** `status`: only that state (PendingApproval for the waiting ones). `from`/`to`: asked in those shop days (the history). */
  refunds: async (q: { status?: string; from?: string; to?: string } = {}) =>
    itemsOf(await http.get<Refund[]>("/payments/refunds", { query: { limit: 200, ...Object.fromEntries(Object.entries(q).filter(([, v]) => !!v)) } })),
  /** Order codes (the ones customers see) for refunds whose page has no order list; an order that cannot be read is left out. */
  async orderCodes(ids: string[]): Promise<Record<string, string>> {
    const rows = await Promise.all(ids.map(async (id) => {
      try { const o = await http.get<{ orderCode?: string; code?: string }>(`/orders/${id}`); return [id, o.orderCode ?? o.code ?? ""] as const } catch { return [id, ""] as const }
    }))
    return Object.fromEntries(rows.filter(([, code]) => code))
  },
  /** Who the brand lets decide refund exceptions (cancellation policy). */
  async approver(): Promise<RefundApprover> {
    const p = await http.get<{ exceptionApprover?: string }>("/payments/policies/cancellation")
    return p.exceptionApprover === "BrandAdmin" ? "BrandAdmin" : "BranchManager"
  },
  /** `reference`: the bank transaction reference, required for a refund to the customer's bank account. */
  approveRefund: (id: string, note: string, reference?: string) => http.post<Refund>(`/payments/refunds/${id}/approve`, { note, reference: reference || null }),
  rejectRefund: (id: string, note: string) => http.post<Refund>(`/payments/refunds/${id}/reject`, { note }),
  /** A refund waiting for a manual transfer (payOS has no refund API): the money was sent back; `reference` is the bank transaction reference. */
  transferRefund: (id: string, reference: string, note: string) => http.post<Refund>(`/payments/refunds/${id}/transferred`, { reference, note: note || null }),
}

// ---------- audit
export interface AuditEntry { id: string; actorName: string | null; actorRole: string | null; action: string; entityType: string; entityId: string | null; before: unknown; after: unknown; occurredAtUtc: string }
export const auditApi = {
  list: (q: { page: number; pageSize: number; action?: string; entityType?: string; from?: string; to?: string }) =>
    http.get<{ items: AuditEntry[]; page: number; pageSize: number; totalCount: number }>("/identity/audit-logs", { query: q }),
}

// ---------- the brand's own invoices
export interface Invoice { id: string; amount: number; paidAtUtc: string; method: string; reference: string | null; periodStartUtc: string }
export const invoiceApi = {
  list: async () => itemsOf(await http.get<Invoice[]>("/identity/subscription/payments")),
}

/** One device a person is signed in on. Only the person's own sessions are ever returned. */
export interface DeviceSession {
  id: string
  device: string | null
  ipAddress: string | null
  createdAtUtc: string
  lastActiveAtUtc: string
  isCurrent: boolean
}

export const sessionApi = {
  list: () => http.get<DeviceSession[]>("/identity/auth/sessions"),
  revoke: (id: string) => http.delete<void>(`/identity/auth/sessions/${id}`),
  revokeOthers: () => http.post<{ revoked: number }>("/identity/auth/sessions/revoke-others", {}),
}

export interface StaffNotice {
  id: string
  kind: string
  title: string
  body: string
  createdAtUtc: string
  isRead: boolean
}

const STAFF_NOTICES = "/customers/staff/notifications"

export const staffNoticeApi = {
  list: async (unreadOnly: boolean) => itemsOf(await http.get<StaffNotice[]>(STAFF_NOTICES, { query: { pageSize: 50, unreadOnly: unreadOnly || undefined } })) as StaffNotice[],
  unread: async () => (await http.get<{ unread: number }>(`${STAFF_NOTICES}/unread-count`)).unread,
  read: (id: string) => http.post<void>(`${STAFF_NOTICES}/${id}/read`, {}),
  readAll: () => http.post<{ unread: number }>(`${STAFF_NOTICES}/read-all`, {}),
}
