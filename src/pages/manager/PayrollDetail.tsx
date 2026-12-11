import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useSearchParams } from "react-router"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, ConfirmDialog, DataTable, Field, KpiCard, Modal, QueryBoundary, StatusPill, type Column } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { attendanceApi, monthRange, payrollApi, payrollErrorMessage, today, type AttendanceRow, type PayrollAdjustment, type PayrollLine, type PayrollSummary } from "../../lib/api/manage"
import { formatDate, formatSignedVND, formatTime, formatVND } from "../../lib/format"

type PayRules = PayrollSummary["rules"]
/** How this person's pay was worked out, with the brand's rates, so the manager can check each line. */
function PayFormula({ line, rules, shortDays }: { line: PayrollLine; rules: PayRules; shortDays: { date: string; hours: number }[] }) {
  const full = line.contractType === "FullTime"
  const day = rules.fullTimeDayRate ?? 0, hour = rules.partTimeHourRate ?? 0, repl = rules.replacementHourRate ?? 0
  const after = rules.overtimeAfterHours ?? 0, mult = rules.overtimeMultiplier ?? 1
  const rows: { label: string; calc: string; value: number }[] = [
    full
      ? { label: "Lương cơ bản", calc: `${line.workedDays} ngày công × ${formatVND(day)}/ngày`, value: line.basePay }
      : { label: "Lương cơ bản", calc: `${line.regularHours.toFixed(1)} giờ × ${formatVND(hour)}/giờ`, value: line.basePay },
    full
      ? { label: "Tăng ca", calc: `${line.overtimeHours.toFixed(1)} giờ × (${formatVND(day)} ÷ ${after} giờ) × ${mult}`, value: line.overtimePay }
      : { label: "Tăng ca", calc: `${line.overtimeHours.toFixed(1)} giờ × ${formatVND(hour)}/giờ × ${mult}`, value: line.overtimePay },
    { label: "Ca thay", calc: `${line.replacementHours.toFixed(1)} giờ × ${formatVND(repl)}/giờ`, value: line.replacementPay },
    { label: "Điều chỉnh", calc: "Thưởng hoặc khoản trừ quản lý nhập", value: line.adjustments },
  ]
  return (
    <section className="mb-8 rounded-[16px] border border-border bg-surface p-5">
      <h2 className="font-serif text-lg text-text-primary">Cách tính lương · {full ? "Toàn thời gian (theo ngày công)" : "Bán thời gian (theo giờ)"}</h2>
      <dl className="mt-3 divide-y divide-border text-sm [&>div:last-child]:divide-y-0">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <dt className="text-text-secondary"><b className="text-text-primary">{r.label}</b> · {r.calc}</dt>
            <dd className="tabular-nums text-text-primary">{formatSignedVND(r.value)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between border-t-2 border-border-strong pt-3 text-text-primary"><dt className="font-medium">Thực lĩnh</dt><dd className="font-serif text-xl tabular-nums">{formatVND(line.totalPay)}</dd></div>
      </dl>
      {full && shortDays.length > 0 && (
        <div className="mt-3 rounded-[12px] bg-pending-bg px-3 py-2 text-sm text-[#8A5A2B]">
          <b>{shortDays.length} ngày làm chưa đủ {after} giờ nhưng vẫn tính nguyên ngày công:</b> {shortDays.map((d) => `${formatDate(d.date)} (${d.hours.toFixed(1)} giờ)`).join(", ")}. Nếu cần trừ, dùng "Thêm điều chỉnh" với số âm.
        </div>
      )}
      <p className="mt-3 text-xs text-text-secondary">
        Chỉ tính các ca đã duyệt chấm công, ca vắng không tính. Giờ làm vượt {after} giờ trong một ngày được tính tăng ca. {full ? "Nhân viên toàn thời gian nhận lương theo ngày công, mỗi ngày có làm là một ngày công." : "Nhân viên bán thời gian nhận lương theo số giờ làm."} Ca làm thay luôn tính theo giá ca thay, bất kể loại hợp đồng.
      </p>
    </section>
  )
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
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [workDate, setWorkDate] = useState(range.from)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<PayrollAdjustment | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["payroll"] }) }
  const add = useMutation({
    mutationFn: () => payrollApi.addAdjustment({ employeeId, workDate, amount: Number(amount), reason: reason.trim() }),
    onSuccess: () => { refresh(); setOpen(false); setAmount(""); setReason(""); showToast("Đã thêm điều chỉnh.", "success") },
    onError: (e) => setError(payrollErrorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => payrollApi.removeAdjustment(id),
    onSuccess: () => { refresh(); setRemoving(null); showToast("Đã xóa điều chỉnh.", "success") },
    onError: (e) => { setRemoving(null); showToast(payrollErrorMessage(e), "error") },
  })
  const submit = () => {
    if (!/^-?\d+$/.test(amount) || Number(amount) === 0) return setError("Nhập số tiền khác 0. Số âm là khoản trừ.")
    if (reason.trim().length < 3) return setError("Nhập lý do điều chỉnh")
    setError(null)
    add.mutate()
  }
  const line = summary.data?.lines.find((l) => l.employeeId === employeeId)
  /** Normal (not replacement) working days of this person below the day's hours: a full-time day is still paid whole. */
  const shortDays = (threshold: number) => {
    const byDate = new Map<string, number>()
    for (const r of attendance.data?.rows ?? []) {
      if (r.shift.isReplacement || r.shift.isAbsent || r.workedHours <= 0 || r.shift.reviewStatus !== "Approved") continue
      byDate.set(r.shift.workDate, (byDate.get(r.shift.workDate) ?? 0) + r.workedHours)
    }
    return [...byDate].filter(([, h]) => h < threshold).map(([date, hours]) => ({ date, hours })).sort((a, b) => a.date.localeCompare(b.date))
  }
  const shiftColumns: Column<AttendanceRow>[] = [
    { key: "d", header: "Ca làm", sort: (r) => r.shift.workDate, render: (r) => <div><p className="font-medium text-text-primary">{formatDate(r.shift.workDate)}{r.shift.isReplacement && <span className="ml-2 align-middle"><StatusPill tone="info">Ca thay</StatusPill></span>}</p><p className="text-xs text-text-secondary">{r.shift.shiftName} · {r.shift.startTime.slice(0, 5)} - {r.shift.endTime.slice(0, 5)}</p></div> },
    { key: "i", header: "Chấm công", render: (r) => { const a = r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc, b = r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc; return <span className="tabular-nums">{a ? formatTime(a) : "—"} → {b ? formatTime(b) : "—"}</span> } },
    { key: "w", header: "Giờ làm", sort: (r) => r.workedHours, render: (r) => <span className="tabular-nums">{r.workedHours.toFixed(1)}</span> },
    { key: "r", header: "Duyệt", render: (r) => (r.shift.isAbsent ? <StatusPill tone="danger">Vắng</StatusPill> : r.shift.reviewStatus === "Approved" ? <StatusPill tone="success">Đã duyệt</StatusPill> : <StatusPill tone="pending">Chờ duyệt</StatusPill>) },
  ]
  const adjustColumns: Column<PayrollAdjustment>[] = [
    { key: "d", header: "Ngày", render: (a) => formatDate(a.workDate) },
    { key: "a", header: "Số tiền", render: (a) => formatSignedVND(a.amount) },
    { key: "r", header: "Lý do", render: (a) => a.reason },
    { key: "x", header: "", className: "text-right", render: (a) => <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setRemoving(a)}>Xóa</Button> },
  ]
  return (
    <PageFrame
      page="manager-payroll-detail"
      navigate={navigate}
      uc="UC-32"
      title={line?.employeeName ?? "Chi tiết lương"}
      subtitle={`Tháng ${month.slice(5)}/${month.slice(0, 4)}${line ? ` · ${line.contractType === "FullTime" ? "Toàn thời gian" : "Bán thời gian"}` : ""}`}
      action={<div className="flex gap-2"><Button variant="secondary" onClick={() => navigate("manager-payroll")}>Về bảng lương</Button><Button onClick={() => setOpen(true)}>Thêm điều chỉnh</Button></div>}
    >
      <QueryBoundary query={summary}>
        {() => !line ? <Banner tone="warn">Tháng này chưa có dữ liệu lương của nhân sự này.</Banner> : (
          <div className="mb-8 grid grid-cols-2 gap-4 xl:grid-cols-4">
            <KpiCard label="Thực lĩnh" value={formatVND(line.totalPay)} />
            <KpiCard label="Lương cơ bản" value={formatVND(line.basePay)} hint={`${line.workedDays} ngày · ${line.regularHours.toFixed(1)} giờ`} />
            <KpiCard label="Tăng ca, ca thay" value={formatVND(line.overtimePay + line.replacementPay)} hint={`${line.overtimeHours.toFixed(1)} + ${line.replacementHours.toFixed(1)} giờ`} />
            <KpiCard label="Điều chỉnh" value={formatSignedVND(line.adjustments)} hint={line.absences ? `Vắng ${line.absences} ca` : undefined} />
          </div>
        )}
      </QueryBoundary>
      <QueryBoundary query={summary}>
        {(sum) => line && sum.rules.isConfigured ? <PayFormula line={line} rules={sum.rules} shortDays={shortDays(sum.rules.overtimeAfterHours ?? 0)} /> : null}
      </QueryBoundary>
      <h2 className="font-serif text-lg text-text-primary">Các ca trong tháng</h2>
      <p className="mb-3 text-sm text-text-secondary">Những ca làm nên số tiền ở trên. Chỉ ca đã duyệt mới được tính lương.</p>
      <QueryBoundary query={attendance}>{(r) => <DataTable rows={r.rows} rowKey={(x) => x.shift.id} columns={shiftColumns} emptyTitle="Tháng này chưa có ca" />}</QueryBoundary>
      <h2 className="mt-8 font-serif text-lg text-text-primary">Thưởng và khoản trừ</h2>
      <p className="mb-3 text-sm text-text-secondary">Số dương là thưởng, số âm là khoản trừ. Mỗi khoản đều có lý do để đối chiếu sau này.</p>
      <QueryBoundary query={adjustments}>{(rows) => <DataTable rows={rows} rowKey={(a) => a.id} columns={adjustColumns} emptyTitle="Chưa có điều chỉnh" />}</QueryBoundary>

      <Modal open={open} title="Thêm điều chỉnh" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Hủy</Button><Button loading={add.isPending} onClick={submit}>Lưu</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <Field label="Ngày" type="date" min={range.from} max={range.to} value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
          <Field label="Số tiền (₫)" hint="Số âm là khoản trừ." value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ""))} />
          <Field label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </Modal>
      <ConfirmDialog open={!!removing} danger title="Xóa điều chỉnh này?" message={`${formatSignedVND(removing?.amount ?? 0)} · ${removing?.reason ?? ""}`} confirmLabel="Xóa" onCancel={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)} />
    </PageFrame>
  )
}
