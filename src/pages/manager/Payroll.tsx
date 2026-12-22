import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useSearchParams } from "react-router"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { PayrollBoard, rowsOfPeriod, type PayRow, type ShiftLine } from "../../components/payroll/PayrollBoard"
import { Banner, Button, Modal, QueryBoundary, Select } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { ApiError } from "../../lib/api/http"
import { branchesApi } from "../../lib/api/identity"
import { attendanceApi, monthRange, payrollApi, payrollErrorMessage, payrollPeriodApi, today, type PayrollLine, type PayrollPeriod, type PayrollPeriodLine } from "../../lib/api/manage"
import { formatDate, formatTime, formatVND } from "../../lib/format"
import { deductionsOf, finalizeBlocker, incomeOf, monthLabel, monthPayState, payParts, periodOf, recentMonths, workMeta } from "../../lib/payrollPeriod"
import { PAGE_PATHS } from "../../router/pages"

/**
 * UC-32 and paying staff: the branch manager counts the month from approved attendance, finalizes it and pays the baristas and cashiers.
 * The brand admin opens the same page per branch to check it, without paying (managers pay their staff; the brand admin pays the managers).
 */
type PayBasis = Pick<PayrollLine, "contractType" | "basePay" | "regularHours" | "replacementHours" | "replacementPay" | "workedDays" | "paidDays">

export default function ManagerPayroll({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const routerNavigate = useNavigate()
  const { showToast } = useToast()
  const { role } = useAuth()
  const isOwner = role === "brandAdmin"
  const [params, setParams] = useSearchParams()
  const branches = useQuery({ queryKey: ["branches", "active"], queryFn: () => branchesApi.listActive(), enabled: isOwner })
  const branchId = isOwner ? params.get("branch") ?? branches.data?.[0]?.id : undefined
  const ready = !isOwner || !!branchId

  const thisMonth = today().slice(0, 7)
  const [month, setMonth] = useState(() => recentMonths(thisMonth, 2)[0])
  const range = monthRange(month)
  const summary = useQuery({ queryKey: ["payroll", month, branchId], queryFn: () => payrollApi.summary({ ...range, branchId }), retry: false, enabled: ready })
  const periods = useQuery({ queryKey: ["payroll-periods", branchId], queryFn: () => payrollPeriodApi.list(branchId), enabled: ready })
  const current = periods.data ? periodOf(periods.data, range) : null
  const live = current && current.status !== "Reopened" ? current : null
  const detail = useQuery({ queryKey: ["payroll-periods", "one", live?.id], queryFn: () => payrollPeriodApi.get(live!.id), enabled: !!live })
  // The shifts behind each person's pay (the Branch Manager's own branch; the server scopes it).
  const attendance = useQuery({ queryKey: ["attendance", "month", month], queryFn: () => attendanceApi.report(range), enabled: ready && !isOwner })
  /** What each approved shift is worth, worked out from the person's own pay line so the shifts add up to it. */
  const shiftsOf = (employeeId: string, basis?: PayBasis): ShiftLine[] => {
    const rows = (attendance.data?.rows ?? [])
      .filter((r) => r.shift.employeeId === employeeId)
      .sort((a, b) => a.shift.workDate.localeCompare(b.shift.workDate) || a.shift.startTime.localeCompare(b.shift.startTime))
    const fullTime = basis?.contractType === "FullTime"
    const hourRate = basis && basis.regularHours > 0 ? basis.basePay / basis.regularHours : 0
    const replacementRate = basis && basis.replacementHours > 0 ? basis.replacementPay / basis.replacementHours : 0
    const dayPay = basis ? basis.basePay / Math.max(1, basis.paidDays ?? basis.workedDays) : 0
    const paidDates = new Set<string>()
    return rows.map((r) => {
      const inAt = r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc
      const outAt = r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc
      const state = r.shift.isAbsent ? "absent" : r.shift.reviewStatus === "Approved" ? "approved" : "unreviewed"
      let pay: number | undefined
      let sameDay = false
      if (basis && state === "approved" && r.workedHours > 0) {
        if (r.shift.isReplacement) pay = Math.round(r.workedHours * replacementRate)
        else if (fullTime) {
          sameDay = paidDates.has(r.shift.workDate)
          paidDates.add(r.shift.workDate)
          pay = sameDay ? 0 : Math.round(dayPay)
        } else pay = Math.round(r.workedHours * hourRate)
      }
      return {
        id: r.shift.id, date: r.shift.workDate, name: r.shift.shiftName,
        time: `${r.shift.startTime.slice(0, 5)} - ${r.shift.endTime.slice(0, 5)}`,
        attended: inAt && outAt ? `${formatTime(inAt)} - ${formatTime(outAt)}` : "",
        hours: r.workedHours, replacement: r.shift.isReplacement, state, pay, sameDay,
      }
    })
  }
  const noRules = summary.error instanceof ApiError && summary.error.code === "payroll.rules_missing"

  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const changed = (p: PayrollPeriod) => {
    qc.setQueryData(["payroll-periods", "one", p.id], p)
    void qc.invalidateQueries({ queryKey: ["payroll-periods"] })
    void qc.invalidateQueries({ queryKey: ["payroll"] })
  }
  const finalize = useMutation({
    mutationFn: () => payrollPeriodApi.finalize(range),
    onSuccess: (p) => { changed(p); setConfirming(false); showToast(`Đã chốt ${monthLabel(month).toLowerCase()}: ${formatVND(p.totalNet)} cho ${p.employees} người.`, "success") },
    onError: (e: Error & { code?: string }) => setError(payrollErrorMessage(e)),
  })
  const exportPay = useMutation({ mutationFn: () => payrollApi.exportSummary({ ...range, branchId }), onError: (e) => showToast(e.message, "error") })
  const exportWork = useMutation({ mutationFn: () => payrollApi.exportRecords({ ...range, branchId }), onError: (e) => showToast(e.message, "error") })

  const openDetail = (employeeId: string) => isOwner ? undefined : () => routerNavigate(`${PAGE_PATHS["manager-payroll-detail"]}?employee=${employeeId}&month=${month}`)
  const draftRow = (l: PayrollLine): PayRow => ({
    id: l.employeeId, name: l.employeeName, meta: workMeta(l), base: l.basePay, extra: l.replacementPay, adjustments: l.adjustments,
    income: incomeOf(l), deductions: deductionsOf(l), parts: payParts(l), shifts: shiftsOf(l.employeeId, l), gross: incomeOf(l) - deductionsOf(l), net: l.totalPay, waiting: l.unreviewedRecords, onOpen: openDetail(l.employeeId),
  })
  const unreviewed = summary.data?.totals.unreviewedRecords ?? 0
  const months = recentMonths(thisMonth, 6).map((m) => ({ month: m, state: periods.data ? monthPayState(periods.data, monthRange(m)) : ("open" as const) }))

  return (
    <PageFrame
      page="manager-payroll"
      navigate={navigate}
      uc="UC-32"
      eyebrow={isOwner ? "Thanh toán và gói" : "Nhân sự"}
      title={isOwner ? "Lương nhân viên" : "Bảng lương"}
      action={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={exportWork.isPending} disabled={!ready} onClick={() => exportWork.mutate()}>Xuất chấm công</Button>
          <Button variant="secondary" loading={exportPay.isPending} disabled={!ready} onClick={() => exportPay.mutate()}>Xuất bảng lương</Button>
        </div>
      }
    >
      {isOwner && (
        <div className="mb-6 max-w-xs">
          <Select
            label="Chi nhánh"
            value={branchId ?? ""}
            onChange={(v) => setParams({ branch: v }, { replace: true })}
            options={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
          />
        </div>
      )}
      {noRules ? (
        <Banner tone="warn">Thương hiệu chưa cấu hình quy tắc lương nên chưa tính được lương. {isOwner ? <>Vào <button className="underline" onClick={() => navigate("brand-pay-rules")}>Cấu hình lương</button> để nhập quy tắc tính lương.</> : "Chủ thương hiệu vào mục Cấu hình lương để nhập mức lương theo ngày và theo giờ."}</Banner>
      ) : !ready ? null : (
        <QueryBoundary query={summary}>
          {(s) => (
            <QueryBoundary query={periods}>
              {() => {
                const finalized = live ? detail.data ?? null : null
                if (live && !finalized) return <p className="py-10 text-center text-sm text-text-secondary">Đang tải tháng đã chốt…</p>
                const periodLines = finalized?.lines ?? []
                const rows = finalized ? rowsOfPeriod(finalized, (l: PayrollPeriodLine) => workMeta(l), (l) => openDetail(l.employeeId)).map((r) => ({ ...r, shifts: shiftsOf(r.id, periodLines.find((l) => l.employeeId === r.id)) })) : s.lines.map(draftRow)
                return (
                  <PayrollBoard
                    months={months} month={month} onMonth={setMonth}
                    period={finalized} reopened={current?.status === "Reopened" ? current : null} rows={rows}
                    readOnly={isOwner ? "Bạn đang xem lương nhân viên của chi nhánh. Quản lý chi nhánh là người chốt tháng và trả lương; lương của quản lý bạn trả ở mục Lương quản lý." : undefined}
                    blocker={finalizeBlocker(range, unreviewed)}
                    onFinalize={() => { setError(null); setConfirming(true) }}
                    onChanged={changed}
                    who="nhân viên"
                    emptyText="Tháng này chưa có ai có công."
                    notice={!finalized && unreviewed > 0 && (
                      <Banner tone="warn" action={!isOwner && <Button variant="secondary" className="shrink-0 px-3 py-1.5 text-xs" onClick={() => navigate("branch-attendance")}>Duyệt chấm công</Button>}>
                        Còn {unreviewed} ca chưa duyệt. Duyệt hết rồi mới chốt được tháng này.
                      </Banner>
                    )}
                  />
                )
              }}
            </QueryBoundary>
          )}
        </QueryBoundary>
      )}

      <Modal
        open={confirming}
        title={`Chốt lương ${monthLabel(month).toLowerCase()}`}
        onClose={() => setConfirming(false)}
        footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>Hủy</Button><Button loading={finalize.isPending} onClick={() => finalize.mutate()}>Chốt lương</Button></>}
      >
        <div className="space-y-3 text-sm text-text-secondary">
          {error && <Banner>{error}</Banner>}
          <p>Chốt lương từ <b className="text-text-primary">{formatDate(range.from)}</b> đến <b className="text-text-primary">{formatDate(range.to)}</b>, tổng <b className="text-text-primary">{formatVND(summary.data?.totals.totalPay ?? 0)}</b>.</p>
          <p>Sau khi chốt, số tiền được cố định (kể cả phụ cấp, thưởng, thưởng chuyên cần, tạm ứng); chấm công, ngày phép có lương và điều chỉnh của tháng này bị khóa. Tài khoản nhận lương lấy theo thông tin hiện tại của từng người.</p>
        </div>
      </Modal>
    </PageFrame>
  )
}
