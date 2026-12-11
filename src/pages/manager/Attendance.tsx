import { useState } from "react"
import { DateTimeField24 } from "../../components/TimeField24"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, Checkbox, ConfirmDialog, DataTable, Field, KpiCard, Modal, QueryBoundary, Select, StatusPill, type Column } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { addDays, attendanceApi, payrollErrorMessage, today, type AttendanceRow, type AttendanceSummary } from "../../lib/api/manage"
import { formatDate, formatTime } from "../../lib/format"

const STATE_TEXT: Record<string, string> = { Upcoming: "Sắp tới", InProgress: "Đang làm", Worked: "Đã làm", MissingCheckOut: "Thiếu giờ ra", NoShow: "Không đến", Absent: "Vắng", Declined: "Đã báo nghỉ", Replaced: "Có người làm thay" }
/** Shifts nobody works under this name any more (an approved colleague took it, or the employee declined it): nothing to review. */
const notReviewable = (state: string) => state === "Replaced" || state === "Declined"

/** What the manager can set by hand. Empty keeps the automatic status, which follows check-in and check-out. */
const MANAGER_STATUS: Record<string, string> = { "": "Tự động (theo chấm công)", Late: "Đi trễ", LeftEarly: "Về sớm", ExcusedAbsence: "Vắng có phép", UnexcusedAbsence: "Vắng không phép", Other: "Khác" }

/** The automatic status in words: a shift that has started without a check-in reads "Chưa vào ca", one that ended reads "Không đến". */
function autoStatus(r: AttendanceRow): string {
  const inAt = r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc
  if (r.state === "InProgress" && !inAt) return "Chưa vào ca"
  if (r.state === "NoShow") return "Không đến"
  return STATE_TEXT[r.state] ?? r.state
}

/** Needs the manager now (started or ended, not reviewed) first, then shifts still to come, then the ones already handled. */
function orderOf(r: AttendanceRow): number {
  if (notReviewable(r.state) || r.shift.reviewStatus === "Approved") return 2
  if (r.state === "Upcoming") return 1
  return 0
}

/** `2026-11-02T08:15` in the browser's local time, for a date-time input. */
const checkedIn = (r: AttendanceRow) => r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc

/** The shift ended with a check-in and no check-out: the employee forgot to end it. */
const missingCheckOut = (r: AttendanceRow) => r.state === "MissingCheckOut" && !!checkedIn(r) && !(r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc)
/** The scheduled end of the shift, as an instant (shop time, as everywhere else on this page). */
const shiftEnd = (r: AttendanceRow) => new Date(`${r.shift.workDate}T${r.shift.endTime.slice(0, 5)}:00`).toISOString()

const toLocalInput = (iso: string | null) => {
  if (!iso) return ""
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** UC-29 Review Attendance: compare shifts with what happened, correct mistakes, and approve records for payroll (BR-54). */
export default function ManagerAttendance({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const [to, setTo] = useState(today())
  const [from, setFrom] = useState(addDays(today(), -6))
  const [onlyPending, setOnlyPending] = useState(false)
  const report = useQuery({ queryKey: ["attendance", from, to, onlyPending], queryFn: () => attendanceApi.report({ from, to, reviewStatus: onlyPending ? "Unreviewed" : undefined }) })
  const [adjusting, setAdjusting] = useState<AttendanceRow | null>(null)
  const [checkIn, setCheckIn] = useState("")
  const [checkOut, setCheckOut] = useState("")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [absent, setAbsent] = useState<AttendanceRow | null>(null)
  const [absentReason, setAbsentReason] = useState("")
  const [running, setRunning] = useState<AttendanceRow | null>(null)
  const monthStart = `${today().slice(0, 7)}-01`
  const ranges = [
    { label: "Hôm nay", from: today(), to: today() },
    { label: "7 ngày qua", from: addDays(today(), -6), to: today() },
    { label: "Tháng này", from: monthStart, to: today() },
  ]
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["attendance"] }); void qc.invalidateQueries({ queryKey: ["payroll"] }) }
  const fail = (e: Error) => showToast(payrollErrorMessage(e), "error")
  const approve = useMutation({ mutationFn: (id: string) => attendanceApi.approve(id), onSuccess: () => { refresh(); setRunning(null); showToast("Đã duyệt.", "success") }, onError: (e) => { setRunning(null); fail(e) } })
  const approveAll = useMutation({
    mutationFn: () => attendanceApi.approveRange({ from, to }),
    onSuccess: (r) => { refresh(); showToast(`Đã duyệt ${r.approved} ca.${r.needsAttention ? ` ${r.needsAttention} ca cần xem lại.` : ""}`, "success") },
    onError: fail,
  })
  const adjust = useMutation({
    mutationFn: () => attendanceApi.adjust(adjusting?.shift.id ?? "", { checkInAt: checkIn ? new Date(checkIn).toISOString() : null, checkOutAt: checkOut ? new Date(checkOut).toISOString() : null, reason: reason.trim() }),
    onSuccess: () => { refresh(); setAdjusting(null); showToast("Đã sửa giờ công.", "success") },
    onError: (e) => setError(payrollErrorMessage(e)),
  })
  const markAbsent = useMutation({
    mutationFn: () => attendanceApi.absent(absent?.shift.id ?? "", absentReason.trim()),
    onSuccess: () => { refresh(); setAbsent(null); setAbsentReason(""); showToast("Đã ghi vắng.", "success") },
    onError: fail,
  })
  /** Sets the missing check-out to the end of the shift; the correction and its reason are kept in the audit log. */
  const closeOut = useMutation({
    mutationFn: async (rows: AttendanceRow[]) => { for (const r of rows) await attendanceApi.adjust(r.shift.id, { checkInAt: null, checkOutAt: shiftEnd(r), reason: "Quên kết thúc ca, chốt theo giờ hết ca" }) },
    onSuccess: (_, rows) => { refresh(); showToast(`Đã chốt giờ ra theo giờ hết ca cho ${rows.length} ca.`, "success") },
    onError: (e: Error) => { refresh(); fail(e) },
  })
  const [editing, setEditing] = useState<AttendanceRow | null>(null)
  const [status, setStatus] = useState("")
  const [note, setNote] = useState("")
  const saveStatus = useMutation({
    mutationFn: () => attendanceApi.setStatus(editing?.shift.id ?? "", { status, note }),
    onSuccess: () => { refresh(); setEditing(null); showToast(status ? "Đã cập nhật tình trạng." : "Đã trả về tình trạng tự động.", "success") },
    onError: fail,
  })
  const openStatus = (r: AttendanceRow) => { setEditing(r); setStatus(r.shift.managerStatus ?? ""); setNote(r.shift.managerNote ?? "") }
  const openAdjust = (r: AttendanceRow) => {
    setAdjusting(r)
    setError(null)
    setReason("")
    setCheckIn(toLocalInput(r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc))
    setCheckOut(toLocalInput(r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc))
  }
  const submitAdjust = () => {
    if (reason.trim().length < 3) return setError("Nhập lý do sửa giờ công")
    setError(null)
    adjust.mutate()
  }
  /** A shift still running: approving it sets the check-out to now, so the manager confirms first. */
  const isRunning = (r: AttendanceRow) => r.state === "InProgress" && !!checkedIn(r) && !(r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc)
  const summaryColumns: Column<AttendanceSummary>[] = [
    { key: "n", header: "Nhân sự", sort: (x) => x.employeeName, render: (x) => <span className="font-medium text-text-primary">{x.employeeName}</span> },
    { key: "c", header: "Hợp đồng", render: (x) => (x.contractType === "FullTime" ? "Toàn thời gian" : "Bán thời gian") },
    { key: "s", header: "Số ca", sort: (x) => x.shifts, render: (x) => x.shifts },
    { key: "h", header: "Giờ làm / giờ xếp", render: (x) => `${x.workedHours.toFixed(1)} / ${x.scheduledHours.toFixed(1)}` },
    { key: "l", header: "Đi trễ", sort: (x) => x.lateCount, render: (x) => x.lateCount },
    { key: "a", header: "Vắng", sort: (x) => x.absences, render: (x) => x.absences },
    { key: "z", header: "Không đến", sort: (x) => x.noShows, render: (x) => x.noShows },
    { key: "p", header: "Chờ duyệt", sort: (x) => x.pendingReview, render: (x) => x.pendingReview },
  ]
  const columns: Column<AttendanceRow>[] = [
    { key: "d", header: "Ca làm", sort: (r) => r.shift.workDate, render: (r) => <div><p className="font-medium text-text-primary">{formatDate(r.shift.workDate)}</p><p className="text-xs text-text-secondary">{r.shift.startTime.slice(0, 5)} - {r.shift.endTime.slice(0, 5)}</p></div> },
    { key: "n", header: "Nhân sự", sort: (r) => r.shift.employeeName, render: (r) => <span className="inline-flex flex-wrap items-center gap-1.5 font-medium text-text-primary">{r.shift.employeeName}{r.shift.isReplacement && <StatusPill tone="info">Ca thay</StatusPill>}</span> },
    { key: "i", header: "Chấm công", render: (r) => { const a = r.shift.adjustedCheckInAtUtc ?? r.shift.checkInAtUtc, b = r.shift.adjustedCheckOutAtUtc ?? r.shift.checkOutAtUtc; return <div><p className="tabular-nums text-text-primary">{a ? formatTime(a) : "—"} → {b ? formatTime(b) : "—"}</p><p className="text-xs text-text-secondary">{r.workedHours > 0 ? `${r.workedHours.toFixed(1)} giờ` : "Chưa có giờ làm"}</p></div> } },
    {
      key: "f", header: "Tình trạng", render: (r) => {
        const manual = r.shift.managerStatus ? MANAGER_STATUS[r.shift.managerStatus] ?? r.shift.managerStatus : null
        return (
          <div className="min-w-[150px]">
            <div className="flex flex-wrap items-center gap-1">
              {manual
                ? <StatusPill tone={r.shift.managerStatus?.endsWith("Absence") ? "danger" : "pending"}>{manual}</StatusPill>
                : <span>{r.shift.isAbsent ? "Vắng" : autoStatus(r)}</span>}
              {!manual && r.isLate && <span className="text-xs text-state-warning">trễ {r.lateMinutes} phút</span>}
              {!manual && r.leftEarly && <span className="text-xs text-state-warning">về sớm</span>}
              {!notReviewable(r.state) && r.state !== "Upcoming" && (
                <button type="button" onClick={() => openStatus(r)} aria-label={`Chỉnh tình trạng ca của ${r.shift.employeeName}`} className="rounded-full px-1.5 text-xs text-clay hover:underline">Chỉnh ▾</button>
              )}
            </div>
            {manual && <p className="text-[11px] text-text-secondary">Tự động: {autoStatus(r)}</p>}
            {(r.shift.managerNote || r.shift.reviewNote) && <p className="mt-0.5 max-w-[240px] text-xs italic text-text-secondary">Ghi chú: {r.shift.managerNote ?? r.shift.reviewNote}</p>}
          </div>
        )
      },
    },
    { key: "r", header: "Duyệt", render: (r) => notReviewable(r.state) ? <span className="text-xs text-text-secondary">Không cần duyệt</span> : <StatusPill tone={r.shift.reviewStatus === "Approved" ? "success" : "pending"}>{r.shift.reviewStatus === "Approved" ? "Đã duyệt" : "Chờ duyệt"}</StatusPill> },
    {
      key: "a", header: "", className: "text-right", render: (r) => notReviewable(r.state) ? null : (
        <div className="flex justify-end gap-2">
          {r.shift.reviewStatus !== "Approved" && <Button className="px-3 py-1.5 text-xs" loading={approve.isPending && approve.variables === r.shift.id} disabled={!checkedIn(r) && (r.state === "Upcoming" || r.state === "InProgress")} disabledReason="Nhân viên chưa vào ca" onClick={() => (isRunning(r) ? setRunning(r) : approve.mutate(r.shift.id))}>Duyệt</Button>}
          {missingCheckOut(r) && <Button variant="ghost" className="px-3 py-1.5 text-xs" loading={closeOut.isPending} onClick={() => closeOut.mutate([r])}>Chốt giờ hết ca</Button>}
          {r.state !== "Upcoming" && <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => openAdjust(r)}>Sửa giờ</Button>}
          {!r.shift.checkInAtUtc && !r.shift.isAbsent && r.state !== "Upcoming" && <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setAbsent(r)}>Ghi vắng</Button>}
        </div>
      ),
    },
  ]
  return (
    <PageFrame page="branch-attendance" navigate={navigate} uc="UC-29" eyebrow="Nhân sự" title="Chấm công" subtitle="Giờ công chỉ vào bảng lương sau khi bạn duyệt." action={<Button loading={approveAll.isPending} onClick={() => approveAll.mutate()}>Duyệt tất cả ca hợp lệ</Button>}>
      <div className="mb-6 rounded-[16px] border border-border bg-surface p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40"><Field label="Từ ngày" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><Field label="Đến ngày" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="mb-3 flex flex-wrap gap-2">
            {ranges.map((x) => {
              const active = x.from === from && x.to === to
              return <Button key={x.label} variant={active ? "primary" : "secondary"} className="px-3 py-1.5 text-xs" onClick={() => { setFrom(x.from); setTo(x.to) }}>{x.label}</Button>
            })}
          </div>
          <label className="mb-3 ml-auto flex items-center gap-2 text-sm text-text-primary"><Checkbox checked={onlyPending} onChange={setOnlyPending} /> Chỉ ca chờ duyệt</label>
        </div>
      </div>
      <p className="mb-3 text-xs text-text-secondary">Ca cần duyệt nằm trên cùng, ca đã duyệt hoặc không cần duyệt xếp xuống dưới. Tình trạng tự đổi theo việc nhân viên bấm Vào ca / Kết thúc ca; chỉ bấm "Chỉnh" khi cần ghi khác (đi trễ, về sớm, vắng có phép…) kèm ghi chú.</p>
      <QueryBoundary query={report}>
        {(r) => {
          const forgot = r.rows.filter(missingCheckOut)
          const waiting = r.rows.filter((x) => !notReviewable(x.state) && x.state !== "Upcoming" && x.shift.reviewStatus !== "Approved").length
          const late = r.summary.reduce((n, x) => n + x.lateCount, 0)
          const away = r.summary.reduce((n, x) => n + x.absences + x.noShows, 0)
          return (
            <>
              <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
                <KpiCard label="Ca trong kỳ" value={r.rows.length} hint={`${r.summary.length} nhân sự`} />
                <KpiCard label="Chờ duyệt" value={waiting} tone={waiting ? "warn" : "neutral"} hint={waiting ? "Cần duyệt trước khi chốt lương" : "Đã duyệt hết"} />
                <KpiCard label="Đi trễ" value={late} hint="Số lần trong kỳ" />
                <KpiCard label="Vắng, không đến" value={away} tone={away ? "danger" : "neutral"} hint={away ? "Không được tính công" : undefined} />
              </div>
              {r.summary.length > 0 && (
                <div className="mb-8">
                  <h2 className="font-serif text-lg text-text-primary">Tổng hợp theo nhân sự</h2>
                  <p className="mb-3 text-sm text-text-secondary">Giờ làm so với giờ được xếp, và số lần đi trễ, vắng của từng người.</p>
                  <DataTable rows={r.summary} rowKey={(x) => x.employeeId} columns={summaryColumns} emptyTitle="Chưa có dữ liệu" />
                </div>
              )}
              {forgot.length > 0 && (
                <div className="mb-4">
                  <Banner tone="warn" action={<Button variant="secondary" className="shrink-0 px-3 py-1.5 text-xs" loading={closeOut.isPending} onClick={() => closeOut.mutate(forgot)}>Chốt giờ hết ca cho tất cả</Button>}>
                    {forgot.length} ca có giờ vào nhưng quên kết thúc ca. Chốt theo giờ hết ca hoặc dùng Sửa giờ nếu họ về sớm hơn.
                  </Banner>
                </div>
              )}
              <h2 className="font-serif text-lg text-text-primary">Chi tiết từng ca</h2>
              <p className="mb-3 text-sm text-text-secondary">Ca cần duyệt nằm trên cùng. Giờ công chỉ vào bảng lương sau khi bạn duyệt.</p>
              <DataTable rows={[...r.rows].sort((a, b) => orderOf(a) - orderOf(b))} rowKey={(x) => x.shift.id} columns={columns} emptyTitle={onlyPending ? "Không có ca nào chờ duyệt" : "Không có ca trong khoảng này"} />
            </>
          )
        }}
      </QueryBoundary>
      <Modal open={!!editing} title={`Tình trạng ca: ${editing?.shift.employeeName ?? ""}`} onClose={() => setEditing(null)} footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button loading={saveStatus.isPending} onClick={() => saveStatus.mutate()}>Lưu</Button></>}>
        {editing && (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary">{formatDate(editing.shift.workDate)} · {editing.shift.startTime.slice(0, 5)}-{editing.shift.endTime.slice(0, 5)} · Tự động đang là <b className="text-text-primary">{autoStatus(editing)}</b></p>
            <Select
              label="Tình trạng"
              value={status}
              onChange={setStatus}
              options={Object.entries(MANAGER_STATUS).map(([v, l]) => ({ value: v, label: l }))}
            />
            {status.endsWith("Absence") && <Banner tone="warn">Vắng thì ca này không được tính công (giống Ghi vắng). Chỉ chọn được khi nhân viên chưa vào ca.</Banner>}
            <label className="block text-sm font-medium text-text-primary">Ghi chú
              <textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: xin về sớm 30 phút vì có việc gia đình" className="mt-1.5 w-full rounded-[10px] border border-border p-3 text-sm font-normal" />
            </label>
            <p className="text-xs text-text-secondary">Chọn "Tự động" để tình trạng quay lại theo việc nhân viên bấm Vào ca / Kết thúc ca.</p>
          </div>
        )}
      </Modal>

      <Modal open={!!adjusting} title={`Sửa giờ công: ${adjusting?.shift.employeeName ?? ""}`} onClose={() => setAdjusting(null)} footer={<><Button variant="secondary" onClick={() => setAdjusting(null)}>Hủy</Button><Button loading={adjust.isPending} onClick={submitAdjust}>Lưu</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <DateTimeField24 label="Giờ vào" value={checkIn} onChange={setCheckIn} />
          <DateTimeField24 label="Giờ ra" value={checkOut} onChange={setCheckOut} />
          <Field label="Lý do" hint="Được lưu trong nhật ký." value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </Modal>
      <ConfirmDialog open={!!running} title={`Duyệt ca đang diễn ra của ${running?.shift.employeeName ?? ""}?`} message="Giờ ra được chốt tại thời điểm này và công tính đến lúc duyệt. Nhân viên sẽ không bấm Kết thúc ca nữa. Có thể chỉnh lại bằng Sửa giờ." confirmLabel="Duyệt" onCancel={() => setRunning(null)} onConfirm={() => running && approve.mutate(running.shift.id)} />
      <ConfirmDialog open={!!absent} danger requireReason reason={absentReason} onReason={setAbsentReason} title={`Ghi vắng ${absent?.shift.employeeName ?? ""}?`} message="Ca này sẽ không được tính công." confirmLabel="Ghi vắng" onCancel={() => setAbsent(null)} onConfirm={() => markAbsent.mutate()} />
    </PageFrame>
  )
}
