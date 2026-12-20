import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, EmptyState, Field, Modal, QueryBoundary, Select } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { ApiError } from "../../lib/api/http"
import { usersApi } from "../../lib/api/identity"
import { employeeApi, workShiftApi, type WorkShift } from "../../lib/api/manage"
import { shiftLabel, staffApi, type Shift } from "../../lib/api/staff"
import { addDays, dayLabel, mondayOf, todayKey } from "../../lib/dates"
import { normalizeRole } from "../../router/roles"

const hhmm = (time: string) => time.slice(0, 5)
const timeOf = (s: WorkShift) => `${hhmm(s.startTime)}-${hhmm(s.endTime)}`
const ROLE_LABEL: Record<string, string> = { barista: "Pha chế", cashier: "Thu ngân" }
const ROLE_CHIP: Record<string, string> = {
  barista: "bg-amber-100 text-amber-900",
  cashier: "bg-sky-100 text-sky-900",
}
const splitDay = (d: string) => { const [weekday, date] = dayLabel(d).split(", "); return { weekday, date: date ?? "" } }

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** The server's refusals in the words of the schedule screen. */
function scheduleError(e: Error): string {
  const code = e instanceof ApiError ? e.code : undefined
  if (code === "shift.has_replacement") return "Ca này đã được duyệt cho người khác làm thay nên không bỏ được. Xem ở trang Ca thay."
  if (code === "shift.already_started") return "Nhân viên đã vào ca hoặc ca đã được duyệt chấm công nên không bỏ được."
  if (code === "shift.overlap") return "Nhân viên đã có ca trùng giờ trong ngày này."
  if (code === "shift.weekly_hours_exceeded") return "Ca này làm nhân viên vượt số giờ tối đa trong tuần."
  if (code === "shift.over") return "Ca này đã kết thúc nên không duyệt được."
  if (code === "shift.invalid_status") return "Ca này đã được xử lý hoặc đã vào ca nên không thể thay đổi."
  return e.message
}

/** Weekly schedule for the branch (UC-45), one row per shift template. Templates are managed on the "Quản lý ca" page. */
export default function BranchSchedule({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const [week, setWeek] = useState(mondayOf(todayKey()))
  const shifts = useQuery({ queryKey: ["shifts", week], queryFn: () => staffApi.shifts(week) })
  const templates = useQuery({ queryKey: ["work-shifts"], queryFn: workShiftApi.list })
  const users = useQuery({ queryKey: ["users"], queryFn: () => usersApi.list({ pageSize: 200 }) })
  const employees = useQuery({ queryKey: ["employees"], queryFn: employeeApi.list })
  const contractOf = (userId: string) => { const e = (employees.data ?? []).find((x) => x.userId === userId); return e ? (e.contractType === "FullTime" ? "Toàn thời gian" : "Bán thời gian") : null }
  const staff = (users.data?.items ?? []).filter((u) => { const r = normalizeRole(u); return r === "barista" || r === "cashier" })
  const roleOf = (userId: string) => { const u = (users.data?.items ?? []).find((x) => x.id === userId); return u ? normalizeRole(u) : null }
  const pending = useQuery({ queryKey: ["shifts", "pending"], queryFn: () => staffApi.pendingShifts(todayKey()), refetchInterval: 15000 })
  const [editShift, setEditShift] = useState<Shift | null>(null)
  const [editDate, setEditDate] = useState("")
  const [editTemplate, setEditTemplate] = useState("")
  const [rejecting, setRejecting] = useState<Shift | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [cell, setCell] = useState<{ date: string; template: WorkShift } | null>(null)
  const [userId, setUserId] = useState("")
  const [error, setError] = useState<string | null>(null)
  const refresh = () => void qc.invalidateQueries({ queryKey: ["shifts"] })
  const assign = useMutation({
    mutationFn: () => staffApi.assign({ date: cell!.date, period: minutesOf(cell!.template.startTime) < 720 ? "morning" : "afternoon", userId, workShiftId: cell!.template.id }),
    onSuccess: () => { refresh(); setCell(null); showToast("Đã xếp ca", "success") },
    onError: (e) => setError(e.message),
  })
  const approve = useMutation({
    mutationFn: (s: Shift) => staffApi.approveShift(s.id),
    onSuccess: (s) => { refresh(); showToast(`Đã duyệt ca của ${s.userName || "nhân viên"}`, "success") },
    onError: (e) => { refresh(); showToast(scheduleError(e), "error") },
  })
  const reject = useMutation({
    mutationFn: () => staffApi.rejectShift(rejecting!.id, rejectReason.trim()),
    onSuccess: () => { refresh(); setRejecting(null); showToast("Đã từ chối đăng ký", "success") },
    onError: (e) => { refresh(); setRejecting(null); showToast(scheduleError(e), "error") },
  })
  const edit = useMutation({
    mutationFn: () => staffApi.editShift(editShift!.id, { workShiftId: editTemplate, date: editDate }),
    onSuccess: () => { refresh(); setEditShift(null); showToast("Đã sửa ca", "success") },
    onError: (e) => setError(scheduleError(e)),
  })
  function openEdit(s: Shift) { setEditShift(s); setEditDate(s.date); setEditTemplate(s.workShiftId ?? ""); setError(null) }
  // Taking someone off a shift also cancels an open "find a replacement" request for it (the server does that).
  const remove = useMutation({ mutationFn: staffApi.unassign, onSuccess: () => { refresh(); void qc.invalidateQueries({ queryKey: ["replacements"] }); showToast("Đã bỏ khỏi ca", "success") }, onError: (e) => showToast(scheduleError(e), "error") })
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))

  return (
    <PageFrame page="branch-schedule" navigate={navigate} uc="UC-45" eyebrow="Nhân sự" title="Lịch làm việc"
      action={<div className="flex flex-wrap items-center gap-2"><Button variant="secondary" aria-label="Tuần trước" onClick={() => setWeek(addDays(week, -7))}>‹</Button><span className="text-sm text-text-secondary">{dayLabel(week)} - {dayLabel(addDays(week, 6))}</span><Button variant="secondary" aria-label="Tuần sau" onClick={() => setWeek(addDays(week, 7))}>›</Button><Button variant="secondary" onClick={() => navigate("branch-shifts")}>Quản lý ca</Button></div>}>
      {(pending.data ?? []).length > 0 && (
        <section aria-label="Đăng ký ca chờ duyệt" className="mb-6 rounded-[16px] border border-clay bg-surface p-4">
          <h2 className="mb-3 font-serif text-lg text-text-primary">Đăng ký chờ duyệt ({pending.data!.length})</h2>
          <ul className="divide-y divide-border">
            {pending.data!.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <p className="text-sm text-text-primary"><b>{s.userName}</b> · {dayLabel(s.date)} · {shiftLabel(s)}</p>
                <span className="flex flex-wrap gap-2">
                  <Button loading={approve.isPending && approve.variables?.id === s.id} onClick={() => approve.mutate(s)}>Duyệt</Button>
                  <Button variant="secondary" onClick={() => openEdit(s)}>Sửa</Button>
                  <Button variant="secondary" onClick={() => { setRejecting(s); setRejectReason("") }}>Từ chối</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <QueryBoundary query={templates}>
        {(all) => (
          <QueryBoundary query={shifts}>
            {(rows) => {
              const inWeek = (t: WorkShift) => rows.some((s) => s.workShiftId === t.id)
              const shown = all.filter((t) => t.isActive || inWeek(t)).sort((a, b) => minutesOf(a.startTime) - minutesOf(b.startTime))
              return (
                <>
                  {shown.length === 0 ? <EmptyState title="Chưa có ca mẫu" action={<Button onClick={() => navigate("branch-shifts")}>Tạo ca mẫu</Button>} /> : (
                    <>
                      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                        <span>Vai trò:</span>
                        {Object.entries(ROLE_LABEL).map(([k, v]) => <span key={k} className={`rounded-full px-2.5 py-0.5 font-medium ${ROLE_CHIP[k]}`}>{v}</span>)}
                      </div>
                      <div className="overflow-x-auto rounded-[16px] border border-border bg-surface">
                        <table className="w-full min-w-[960px] border-collapse text-sm">
                          <thead>
                            <tr className="border-b border-border">
                              <th className="w-44 px-4 py-3 text-left text-xs font-medium text-text-secondary">Ca làm</th>
                              {days.map((d) => {
                                const { weekday, date } = splitDay(d)
                                const isToday = d === todayKey()
                                return (
                                  <th key={d} className={`px-2 py-3 text-center font-normal ${isToday ? "bg-sand/60" : ""}`}>
                                    <span className={`block text-xs ${isToday ? "font-semibold text-clay" : "text-text-secondary"}`}>{isToday ? "Hôm nay" : weekday}</span>
                                    <span className={`block text-sm ${isToday ? "font-semibold text-text-primary" : "text-text-primary"}`}>{date}</span>
                                  </th>
                                )
                              })}
                            </tr>
                          </thead>
                          <tbody>
                            {shown.map((t) => (
                              <tr key={t.id} className="group border-b border-border last:border-0">
                                <th scope="row" className="px-4 py-3 text-left align-top font-normal">
                                  <p className={`text-sm font-semibold ${t.isActive ? "text-text-primary" : "text-text-secondary"}`}>{t.name}</p>
                                  <p className="text-xs text-text-secondary">{timeOf(t)}{!t.isActive && " · ngừng dùng"}</p>
                                </th>
                                {days.map((d) => {
                                  const isToday = d === todayKey()
                                  const past = d < todayKey()
                                  const people = rows.filter((s) => s.date === d && s.workShiftId === t.id)
                                  return (
                                    <td key={d} className={`h-[88px] border-l border-border p-1.5 align-top ${isToday ? "bg-sand/30" : past ? "bg-bg-warm/40" : ""}`}>
                                      <div className="flex min-h-full flex-col gap-1">
                                        {people.map((s) => {
                                          const role = roleOf(s.userId)
                                          return (
                                            <p key={s.id} className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 text-xs font-medium ${role ? ROLE_CHIP[role] : "bg-bg-warm text-text-primary"}`}>
                                              <span className="truncate" title={role ? `${s.userName} · ${ROLE_LABEL[role]}` : s.userName}>{s.userName}</span>
                                              <span className="flex shrink-0 gap-1.5"><button aria-label={`Sửa ca của ${s.userName}`} onClick={() => openEdit(s)} className="underline opacity-70 hover:opacity-100">Sửa</button><button aria-label={`Bỏ ${s.userName} khỏi ca`} onClick={() => remove.mutate(s.id)} className="opacity-50 hover:opacity-100">✕</button></span>
                                            </p>
                                          )
                                        })}
                                        {t.isActive && !past && (() => {
                                          const have = (r: string) => people.filter((s) => roleOf(s.userId) === r).length
                                          const lack = [["barista", t.baristasNeeded, "pha chế"], ["cashier", t.cashiersNeeded, "thu ngân"]].map(([r, n, label]) => ({ n: (n as number) - have(r as string), label })).filter((x) => x.n > 0)
                                          return lack.length > 0 ? <span className="text-[11px] leading-tight text-state-danger">Thiếu {lack.map((x) => `${x.n} ${x.label}`).join(", ")}</span> : null
                                        })()}
                                        {t.isActive && !past && (
                                          <button onClick={() => { setCell({ date: d, template: t }); setUserId(""); setError(null) }} aria-label={`Thêm người vào ${dayLabel(d)} ${t.name}`}
                                            className={`rounded-md text-xs text-clay hover:bg-sand/70 ${people.length === 0 ? "flex flex-1 items-center justify-center border border-dashed border-border" : "py-0.5 text-left"}`}>
                                            {people.length === 0 ? "＋" : "+ Thêm"}
                                          </button>
                                        )}
                                        {!t.isActive && !past && people.length === 0 && <span className="text-[11px] leading-tight text-text-secondary">Đang ngừng dùng</span>}
                                      </div>
                                    </td>
                                  )
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </>
              )
            }}
          </QueryBoundary>
        )}
      </QueryBoundary>

      <Modal open={!!cell} title={cell ? `${dayLabel(cell.date)} · ${cell.template.name} (${timeOf(cell.template)})` : ""} onClose={() => setCell(null)} footer={<><Button variant="secondary" onClick={() => setCell(null)}>Hủy</Button><Button loading={assign.isPending} disabled={!userId} disabledReason="Chọn nhân viên" onClick={() => assign.mutate()}>Xếp ca</Button></>}>
        <div className="space-y-3">
          {error && <Banner>{error}</Banner>}
          <Select
            label="Nhân viên"
            value={userId}
            onChange={setUserId}
            placeholder="Chọn nhân viên"
            options={staff.map((u) => ({ value: u.id, label: [u.fullName, ROLE_LABEL[normalizeRole(u) ?? ""], contractOf(u.id)].filter(Boolean).join(" · ") }))}
          />
        </div>
      </Modal>

      <Modal open={!!editShift} title={editShift ? `Sửa ca của ${editShift.userName}` : ""} onClose={() => setEditShift(null)}
        footer={<><Button variant="secondary" onClick={() => setEditShift(null)}>Hủy</Button><Button loading={edit.isPending} disabled={!editDate || !editTemplate} disabledReason="Chọn ngày và ca" onClick={() => edit.mutate()}>Lưu</Button></>}>
        <div className="space-y-3">
          {error && <Banner>{error}</Banner>}
          <Select label="Ngày" value={editDate} onChange={setEditDate} placeholder="Chọn ngày"
            options={[...new Set([...(editShift ? [editShift.date] : []), ...Array.from({ length: 14 }, (_, i) => addDays(todayKey(), i))])].sort().map((d) => ({ value: d, label: dayLabel(d) }))} />
          <Select label="Ca" value={editTemplate} onChange={setEditTemplate} placeholder="Chọn ca"
            options={(templates.data ?? []).filter((t) => t.isActive || t.id === editShift?.workShiftId).map((t) => ({ value: t.id, label: `${t.name} (${timeOf(t)})` }))} />
          <p className="text-xs text-text-secondary">Nhân viên được giữ nguyên, chỉ đổi ngày và ca. Hệ thống kiểm tra trùng giờ và giới hạn giờ trong tuần.</p>
        </div>
      </Modal>
      <Modal open={!!rejecting} title={rejecting ? `Từ chối đăng ký của ${rejecting.userName}?` : ""} onClose={() => setRejecting(null)}
        footer={<><Button variant="secondary" onClick={() => setRejecting(null)}>Hủy</Button><Button variant="danger" loading={reject.isPending} onClick={() => reject.mutate()}>Từ chối</Button></>}>
        <Field label="Lý do (không bắt buộc)" value={rejectReason} maxLength={500} onChange={(e) => setRejectReason(e.target.value)} placeholder="Ví dụ: ca này đã đủ người" />
      </Modal>
    </PageFrame>
  )
}
