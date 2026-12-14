import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useSearchParams } from "react-router"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, ConfirmDialog, DataTable, Field, KpiCard, Modal, QueryBoundary, Select, StatusPill, type Column } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { attendanceApi, monthRange, payrollApi, payrollErrorMessage, today, type AdjustmentCategory, type AttendanceRow, type PaidLeaveDay, type PayrollAdjustment } from "../../lib/api/manage"
import { formatDate, formatSignedVND, formatTime, formatVND } from "../../lib/format"
import { ADJUSTMENT_LABEL, deductionsOf, incomeOf, payParts, signedAdjustment, workMeta } from "../../lib/payrollPeriod"

const CATEGORIES: AdjustmentCategory[] = ["Bonus", "Penalty", "Advance", "Allowance", "Other"]
const CATEGORY_HINT: Record<AdjustmentCategory, string> = {
  Bonus: "Nhập số dương, hệ thống cộng vào lương.",
  Penalty: "Nhập số dương, hệ thống trừ vào lương.",
  Advance: "Nhập số dương, hệ thống trừ vào lương (đã ứng trước).",
  Allowance: "Nhập số dương, hệ thống cộng vào lương.",
  Other: "Số dương là cộng, số âm là khoản trừ.",
}

/** One person's month: the pay, the shifts behind it, and the manager's adjustments. */
export default function ManagerPayrollDetail({ navigate }: { navigate: (p: Page) => void }) {
  const [params] = useSearchParams()
  const employeeId = params.get("employee") ?? ""
  const month = params.get("month") ?? today().slice(0, 7)
  const range = monthRange(month)
  const qc = useQueryClient()
  const { showToast } = useToast()
  const summary = useQuery({ queryKey: ["payroll", month], queryFn: () => payrollApi.summary(range) })
  const attendance = useQuery({ queryKey: ["attendance", employeeId, month], queryFn: () => attendanceApi.report({ ...range, employeeId }), enabled: !!employeeId })
  const adjustments = useQuery({ queryKey: ["payroll", "adjustments", employeeId, month], queryFn: () => payrollApi.adjustments({ ...range, employeeId }), enabled: !!employeeId })
  const leave = useQuery({ queryKey: ["payroll", "leave", employeeId, month], queryFn: () => payrollApi.paidLeave({ ...range, employeeId }), enabled: !!employeeId })
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<AdjustmentCategory>("Bonus")
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [leaveDate, setLeaveDate] = useState(range.from)
  const [leaveReason, setLeaveReason] = useState("")
  const [removingLeave, setRemovingLeave] = useState<PaidLeaveDay | null>(null)
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [workDate, setWorkDate] = useState(range.from)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<PayrollAdjustment | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["payroll"] }) }
  const add = useMutation({
    mutationFn: (signed: number) => payrollApi.addAdjustment({ employeeId, workDate, amount: signed, reason: reason.trim(), category }),
    onSuccess: () => { refresh(); setOpen(false); setAmount(""); setReason(""); showToast("Đã thêm khoản điều chỉnh.", "success") },
    onError: (e) => setError(payrollErrorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => payrollApi.removeAdjustment(id),
    onSuccess: () => { refresh(); setRemoving(null); showToast("Đã xóa điều chỉnh.", "success") },
    onError: (e) => { setRemoving(null); showToast(payrollErrorMessage(e), "error") },
  })
  const addLeave = useMutation({
    mutationFn: () => payrollApi.addPaidLeave({ employeeId, date: leaveDate, reason: leaveReason.trim() }),
    onSuccess: () => { refresh(); setLeaveOpen(false); setLeaveReason(""); showToast("Đã thêm ngày nghỉ phép có lương.", "success") },
    onError: (e) => setError(payrollErrorMessage(e)),
  })
  const removeLeave = useMutation({
    mutationFn: (id: string) => payrollApi.removePaidLeave(id),
    onSuccess: () => { refresh(); setRemovingLeave(null); showToast("Đã xóa ngày nghỉ phép.", "success") },
    onError: (e) => { setRemovingLeave(null); showToast(payrollErrorMessage(e), "error") },
  })
  const submit = () => {
    const signed = signedAdjustment(category, amount)
    if ("error" in signed) return setError(signed.error)
    if (reason.trim().length < 3) return setError("Nhập lý do điều chỉnh")
    setError(null)
    add.mutate(signed.amount)
  }
  const submitLeave = () => {
    if (!leaveDate) return setError("Chọn ngày nghỉ.")
    if (leaveReason.trim().length < 3) return setError("Nhập lý do nghỉ phép")
    setError(null)
    addLeave.mutate()
  }
  const line = summary.data?.lines.find((l) => l.employeeId === employeeId)
  const shiftColumns: Column<AttendanceRow>[] = [
    { key: "d", header: "Ca làm", sort: (r) => r.shift.workDate, render: (r) => <div><p className="font-medium text-text-primary">{formatDate(r.shift.workDate)}{r.shift.isReplacement && <span className="ml-2 align-middle"><StatusPill tone="info">Ca thay</StatusPill></span>}</p><p className="text-xs text-text-secondary">{r.shift.shiftName} · {r.shift.startTime.slice(0, 5)} - {r.shift.endTime.slice(0, 5)}</p></div> },
    { key: "i", header: "Chấm công", render: (r) => { const a = r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc, b = r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc; return <span className="tabular-nums">{a ? formatTime(a) : "—"} → {b ? formatTime(b) : "—"}</span> } },
    { key: "w", header: "Giờ làm", sort: (r) => r.workedHours, render: (r) => <span className="tabular-nums">{r.workedHours.toFixed(1)}</span> },
    { key: "r", header: "Duyệt", render: (r) => (r.shift.isAbsent ? <StatusPill tone="danger">Vắng</StatusPill> : r.shift.reviewStatus === "Approved" ? <StatusPill tone="success">Đã duyệt</StatusPill> : <StatusPill tone="pending">Chờ duyệt</StatusPill>) },
  ]
  const adjustColumns: Column<PayrollAdjustment>[] = [
    { key: "d", header: "Ngày", render: (a) => formatDate(a.workDate) },
    { key: "c", header: "Loại", render: (a) => ADJUSTMENT_LABEL[a.category ?? "Other"] },
    { key: "a", header: "Số tiền", render: (a) => formatSignedVND(a.amount) },
    { key: "r", header: "Lý do", render: (a) => a.reason },
    { key: "x", header: "", className: "text-right", render: (a) => <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setRemoving(a)}>Xóa</Button> },
  ]
  const leaveColumns: Column<PaidLeaveDay>[] = [
    { key: "d", header: "Ngày nghỉ", render: (d) => formatDate(d.date) },
    { key: "r", header: "Lý do", render: (d) => d.reason },
    { key: "x", header: "", className: "text-right", render: (d) => <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setRemovingLeave(d)}>Xóa</Button> },
  ]
  const fullTime = line?.contractType === "FullTime"
  return (
    <PageFrame
      page="manager-payroll-detail"
      navigate={navigate}
      uc="UC-32"
      title={line?.employeeName ?? "Chi tiết lương"}
      subtitle={`Tháng ${month.slice(5)}/${month.slice(0, 4)}${line ? ` · ${line.contractType === "FullTime" ? "Toàn thời gian" : "Bán thời gian"}` : ""}`}
      action={<div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => navigate("manager-payroll")}>Về bảng lương</Button>{fullTime && <Button variant="secondary" onClick={() => { setError(null); setLeaveOpen(true) }}>Thêm ngày phép có lương</Button>}<Button onClick={() => { setError(null); setOpen(true) }}>Thêm thưởng, phạt, tạm ứng</Button></div>}
    >
      <QueryBoundary query={summary}>
        {() => !line ? <Banner tone="warn">Tháng này chưa có dữ liệu lương của nhân sự này.</Banner> : (
          <div className="mb-8 space-y-4">
            <p className="text-sm text-text-secondary">{workMeta(line)}. Bản nháp (chưa chốt) tính từ chấm công đã duyệt; sau khi chốt tháng, số liệu được cố định.</p>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <KpiCard label="Thực nhận" value={formatVND(line.totalPay)} hint={deductionsOf(line) > incomeOf(line) ? "Khoản trừ lớn hơn thu nhập" : undefined} />
              <KpiCard label="Thu nhập" value={formatVND(incomeOf(line))} hint={`${line.paidDays ?? line.workedDays} ngày công hưởng lương`} />
              <KpiCard label="Khấu trừ" value={formatVND(deductionsOf(line))} />
              <KpiCard label="Tăng ca, ca thay" value={formatVND(line.overtimePay + line.replacementPay)} hint={`${line.overtimeHours.toFixed(1)} + ${line.replacementHours.toFixed(1)} giờ${line.absences ? ` · vắng ${line.absences} ca` : ""}`} />
            </div>
            <dl className="grid grid-cols-2 gap-x-8 gap-y-1 rounded-[16px] border border-border bg-surface p-5 text-sm md:grid-cols-4">
              {payParts(line).map((p) => (
                <div key={p.key} className="flex justify-between gap-3 border-b border-border/60 py-1.5">
                  <dt className="text-text-secondary">{p.label}</dt>
                  <dd className={`tabular-nums ${p.kind === "deduction" ? "text-state-danger" : "text-text-primary"}`}>{p.kind === "deduction" ? "−" : ""}{formatVND(p.amount)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </QueryBoundary>
      <h2 className="font-serif text-lg text-text-primary">Các ca trong tháng</h2>
      <p className="mb-3 text-sm text-text-secondary">Những ca làm nên số tiền ở trên. Chỉ ca đã duyệt mới được tính lương.</p>
      <QueryBoundary query={attendance}>{(r) => <DataTable rows={r.rows} rowKey={(x) => x.shift.id} columns={shiftColumns} emptyTitle="Tháng này chưa có ca" />}</QueryBoundary>
      <h2 className="mb-3 mt-8 font-serif text-lg text-text-primary">Thưởng, phạt, tạm ứng, phụ cấp</h2>
      <QueryBoundary query={adjustments}>{(rows) => <DataTable rows={rows} rowKey={(a) => a.id} columns={adjustColumns} emptyTitle="Chưa có khoản nào" />}</QueryBoundary>
      {fullTime && (
        <>
          <h2 className="mb-3 mt-8 font-serif text-lg text-text-primary">Ngày nghỉ phép có lương</h2>
          <QueryBoundary query={leave}>{(rows) => <DataTable rows={rows} rowKey={(d) => d.id} columns={leaveColumns} emptyTitle="Chưa có ngày nghỉ phép có lương" />}</QueryBoundary>
        </>
      )}

      <Modal open={open} title="Thêm thưởng, phạt, tạm ứng, phụ cấp" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Hủy</Button><Button loading={add.isPending} onClick={submit}>Lưu</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <Select label="Loại" value={category} onChange={(v) => setCategory(v as AdjustmentCategory)} options={CATEGORIES.map((c) => ({ value: c, label: ADJUSTMENT_LABEL[c] }))} />
          <Field label="Ngày" type="date" min={range.from} max={range.to} value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
          <Field label="Số tiền (₫)" hint={CATEGORY_HINT[category]} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ""))} />
          <Field label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </Modal>
      <Modal open={leaveOpen} title="Thêm ngày nghỉ phép có lương" onClose={() => setLeaveOpen(false)} footer={<><Button variant="secondary" onClick={() => setLeaveOpen(false)}>Hủy</Button><Button loading={addLeave.isPending} onClick={submitLeave}>Lưu</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <p className="text-sm text-text-secondary">Ngày này được tính là một ngày công hưởng lương dù không có chấm công. Tối đa bằng số ngày công chuẩn của tháng.</p>
          <Field label="Ngày nghỉ" type="date" min={range.from} max={range.to} value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} />
          <Field label="Lý do" value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} />
        </div>
      </Modal>
      <ConfirmDialog open={!!removingLeave} danger title="Xóa ngày nghỉ phép này?" message={`${removingLeave ? formatDate(removingLeave.date) : ""} · ${removingLeave?.reason ?? ""}`} confirmLabel="Xóa" onCancel={() => setRemovingLeave(null)} onConfirm={() => removingLeave && removeLeave.mutate(removingLeave.id)} />
      <ConfirmDialog open={!!removing} danger title="Xóa khoản này?" message={`${ADJUSTMENT_LABEL[removing?.category ?? "Other"]} ${formatSignedVND(removing?.amount ?? 0)} · ${removing?.reason ?? ""}`} confirmLabel="Xóa" onCancel={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)} />
    </PageFrame>
  )
}
