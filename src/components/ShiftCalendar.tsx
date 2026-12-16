import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, EmptyState, Modal, QueryBoundary } from "./ui"
import { useToast } from "../context/ToastContext"
import { ApiError } from "../lib/api/http"
import { workShiftApi, type WorkShift } from "../lib/api/manage"
import { staffApi, type TeamShift } from "../lib/api/staff"
import { addDays, dayLabel, mondayOf, todayKey } from "../lib/dates"

const ROLE_LABEL: Record<string, string> = { barista: "Pha chế", cashier: "Thu ngân" }
const ROLE_CHIP: Record<string, string> = { barista: "bg-amber-100 text-amber-900", cashier: "bg-sky-100 text-sky-900" }
const hhmm = (t: string) => t.slice(0, 5)
const timeOf = (t: WorkShift) => `${hhmm(t.startTime)}-${hhmm(t.endTime)}`
const splitDay = (d: string) => { const [weekday, date] = dayLabel(d).split(", "); return { weekday, date: date ?? "" } }
const MAX_WEEKS_AHEAD = 3

/** Server refusals of a registration, in plain Vietnamese. */
function registerError(e: Error): string {
  const code = e instanceof ApiError ? e.code : undefined
  if (code === "shift.overlap") return "Bạn đã có ca trùng giờ trong ngày này."
  if (code === "shift.weekly_hours_exceeded") return "Đăng ký thêm ca này sẽ vượt số giờ tối đa trong tuần."
  if (code === "shift.over") return "Ca này đã kết thúc, không đăng ký được."
  if (code === "shift.invalid_status") return "Ca này đã được quản lý xử lý, không thể thay đổi nữa."
  return e.message
}

/** A shift of today that has already ended can no longer be registered. */
const ended = (d: string, t: WorkShift, now = new Date()) => d < todayKey() || (d === todayKey() && new Date(`${d}T${hhmm(t.endTime)}:00`) <= now)

/**
 * Weekly calendar of the branch for registering shifts: one row per shift template, one column per day, every colleague's registered or
 * approved shift shown by name and role. Tapping a free spot registers you; a registration still waiting for the manager can be withdrawn.
 */
export function ShiftCalendar({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const thisWeek = mondayOf(todayKey())
  const [week, setWeek] = useState(thisWeek)
  const templates = useQuery({ queryKey: ["work-shifts"], queryFn: workShiftApi.list })
  const team = useQuery({ queryKey: ["team-shifts", week], queryFn: () => staffApi.team(week), refetchInterval: 20000 })
  const [picked, setPicked] = useState<{ date: string; template: WorkShift } | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["team-shifts"] }); onDone() }
  const register = useMutation({
    mutationFn: () => staffApi.registerShift({ workShiftId: picked!.template.id, date: picked!.date }),
    onSuccess: () => { refresh(); setPicked(null); showToast("Đã gửi đăng ký. Quản lý sẽ duyệt ca của bạn.", "success") },
    onError: (e) => { refresh(); setPicked(null); showToast(registerError(e), "error") },
  })
  const withdraw = useMutation({
    mutationFn: (s: TeamShift) => staffApi.withdrawShift(s.id),
    onSuccess: () => { refresh(); showToast("Đã hủy đăng ký ca", "success") },
    onError: (e) => { refresh(); showToast(registerError(e), "error") },
  })
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const active = (templates.data ?? []).filter((t) => t.isActive).sort((a, b) => a.startTime.localeCompare(b.startTime))

  return (
    <section data-uc="UC-46">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-serif text-lg text-text-primary">Đăng ký ca làm</h2>
          <p className="mb-3 text-sm text-text-secondary">Xem ca nào đã có ai đăng ký hoặc được xếp, rồi bấm “＋” vào ô còn chỗ để đăng ký. Quản lý sẽ xem và duyệt, hoặc chỉnh lại nếu cần.</p>
        </div>
        <div className="mb-3 flex items-center gap-2">
          <Button variant="secondary" aria-label="Tuần trước" disabled={week <= thisWeek} onClick={() => setWeek(addDays(week, -7))}>‹</Button>
          <span className="text-sm text-text-secondary">{dayLabel(week)} - {dayLabel(addDays(week, 6))}</span>
          <Button variant="secondary" aria-label="Tuần sau" disabled={week >= addDays(thisWeek, 7 * MAX_WEEKS_AHEAD)} onClick={() => setWeek(addDays(week, 7))}>›</Button>
        </div>
      </div>
      <QueryBoundary query={templates}>
        {() => active.length === 0 ? <EmptyState title="Chi nhánh chưa có ca mẫu" description="Nhờ quản lý tạo ca mẫu trước khi đăng ký." /> : (
          <QueryBoundary query={team}>
            {(rows) => (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                  <span>Vai trò:</span>
                  {Object.entries(ROLE_LABEL).map(([k, v]) => <span key={k} className={`rounded-full px-2.5 py-0.5 font-medium ${ROLE_CHIP[k]}`}>{v}</span>)}
                  <span className="rounded-full border border-dashed border-text-secondary px-2.5 py-0.5">Chờ duyệt</span>
                  <span className="rounded-full px-2.5 py-0.5 font-medium ring-2 ring-clay">Của bạn</span>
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
                      {active.map((t) => (
                        <tr key={t.id} className="border-b border-border last:border-0">
                          <th scope="row" className="px-4 py-3 text-left align-top font-normal">
                            <p className="text-sm font-semibold text-text-primary">{t.name}</p>
                            <p className="text-xs text-text-secondary">{timeOf(t)}</p>
                          </th>
                          {days.map((d) => {
                            const isToday = d === todayKey()
                            const over = ended(d, t)
                            const people = rows.filter((s) => s.date === d && s.workShiftId === t.id)
                            const mine = people.some((s) => s.isMine)
                            return (
                              <td key={d} className={`h-[88px] border-l border-border p-1.5 align-top ${isToday ? "bg-sand/30" : over ? "bg-bg-warm/40" : ""}`}>
                                <div className="flex min-h-full flex-col gap-1">
                                  {people.map((s) => (
                                    <p key={s.id} className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 text-xs font-medium ${s.role ? ROLE_CHIP[s.role] : "bg-bg-warm text-text-primary"} ${s.status === "requested" ? "border border-dashed border-text-secondary" : ""} ${s.isMine ? "ring-2 ring-clay" : ""}`}
                                      title={`${s.userName}${s.role ? ` · ${ROLE_LABEL[s.role]}` : ""}${s.status === "requested" ? " · chờ duyệt" : ""}`}>
                                      <span className="truncate">{s.isMine ? "Bạn" : s.userName}</span>
                                      {s.isMine && s.status === "requested" && !over && <button aria-label={`Hủy đăng ký ${dayLabel(d)} ${t.name}`} onClick={() => withdraw.mutate(s)} className="shrink-0 opacity-60 hover:opacity-100">✕</button>}
                                    </p>
                                  ))}
                                  {!over && !mine && (
                                    <button onClick={() => setPicked({ date: d, template: t })} aria-label={`Đăng ký ${dayLabel(d)} ${t.name}`}
                                      className={`rounded-md text-xs text-clay hover:bg-sand/70 ${people.length === 0 ? "flex flex-1 items-center justify-center border border-dashed border-border" : "py-0.5 text-left"}`}>
                                      {people.length === 0 ? "＋" : "+ Đăng ký"}
                                    </button>
                                  )}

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
          </QueryBoundary>
        )}
      </QueryBoundary>
      <Modal open={!!picked} title="Đăng ký ca này?" onClose={() => setPicked(null)}
        footer={<><Button variant="secondary" onClick={() => setPicked(null)}>Hủy</Button><Button loading={register.isPending} onClick={() => register.mutate()}>Đăng ký</Button></>}>
        {picked && <p className="text-sm text-text-secondary">Bạn đăng ký <b className="text-text-primary">{picked.template.name} ({timeOf(picked.template)})</b> ngày <b className="text-text-primary">{dayLabel(picked.date)}</b>. Ca chỉ tính khi quản lý duyệt.</p>}
      </Modal>
    </section>
  )
}
