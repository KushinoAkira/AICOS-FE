import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, Checkbox, EmptyState, Field, Modal, QueryBoundary, Select, StatusPill } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { ApiError, http } from "../../lib/api/http"
import { branchesApi } from "../../lib/api/identity"
import { staffSupportApi, workShiftApi, type Employee, type StaffSupportRequest } from "../../lib/api/manage"
import { itemsOf } from "../../lib/api/be/util"
import { addDays, dayLabel, todayKey } from "../../lib/dates"

const hhmm = (t: string) => t.slice(0, 5)
const roleLabel = (role: string) => (role === "Cashier" ? "Thu ngân" : role === "Barista" ? "Pha chế" : role)

/**
 * Peak help across branches. The short-handed manager asks for a number of people.
 * A manager of another branch accepts by putting one of their own staff on that shift.
 */
export default function StaffSupport({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const { user } = useAuth()
  const home = user?.branchId ?? null
  const requests = useQuery({ queryKey: ["staff-support"], queryFn: staffSupportApi.list, refetchInterval: 10000 })
  const shifts = useQuery({ queryKey: ["work-shifts"], queryFn: workShiftApi.list })
  const employees = useQuery({
    queryKey: ["employees", "support"],
    queryFn: async () => itemsOf(await http.get<Employee[]>("/workforce/employees", { query: { pageSize: 100, status: "Active" } })),
  })
  const branches = useQuery({ queryKey: ["branches", "active"], queryFn: () => branchesApi.listActive() })
  const [open, setOpen] = useState(false)
  const [workShiftId, setWorkShiftId] = useState("")
  const [workDate, setWorkDate] = useState(todayKey())
  const [headcount, setHeadcount] = useState("1")
  const [role, setRole] = useState<"" | "Barista" | "Cashier">("")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Record<string, string[]>>({})

  const branchName = (id: string, fallback: string) => branches.data?.find((b) => b.id === id)?.name || fallback || "Chi nhánh khác"
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["staff-support"] })
    void qc.invalidateQueries({ queryKey: ["shifts"] })
  }
  const create = useMutation({
    mutationFn: () => staffSupportApi.create({ workShiftId, workDate, headcount: Number(headcount), reason: reason.trim(), role: role as "Barista" | "Cashier" }),
    onSuccess: () => { refresh(); setOpen(false); setReason(""); setRole(""); showToast("Đã gửi yêu cầu hỗ trợ", "success") },
    onError: (e) => setError(e.message),
  })
  const assign = useMutation({
    mutationFn: async (v: { id: string; employeeIds: string[] }) => {
      for (const employeeId of v.employeeIds) await staffSupportApi.assign(v.id, employeeId)
    },
    onSuccess: (_r, v) => {
      setPicked((p) => ({ ...p, [v.id]: [] }))
      refresh()
      showToast(v.employeeIds.length > 1 ? `Đã phân công ${v.employeeIds.length} người` : "Đã phân công nhân viên sang chi nhánh cần hỗ trợ", "success")
    },
    onError: (e) => {
      refresh()
      showToast(e instanceof ApiError && e.code === "support.filled" ? "Chi nhánh khác vừa phân công đủ người. Suất còn lại không được ghi." : e instanceof ApiError && e.code === "support.role_mismatch" ? "Nhân viên này không đúng vai trò mà yêu cầu cần." : e.message, "error")
    },
  })
  const withdraw = useMutation({
    mutationFn: (v: { id: string; assignmentId: string }) => staffSupportApi.withdraw(v.id, v.assignmentId),
    onSuccess: () => { refresh(); showToast("Đã rút phân công", "success") },
    onError: (e) => showToast(e.message, "error"),
  })
  const cancel = useMutation({
    mutationFn: staffSupportApi.cancel,
    onSuccess: () => { refresh(); showToast("Đã hủy yêu cầu", "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const pool = (employees.data ?? []).filter((e) => (e.role === "Barista" || e.role === "Cashier") && e.status === "Active")
  const mineStaff = home ? pool.filter((e) => e.branchId === home) : pool
  const templates = (shifts.data ?? []).filter((s) => s.isActive && (home === null || s.branchId === home))

  function candidates(request: StaffSupportRequest) {
    const pool = home ? mineStaff : mineStaff.filter((e) => e.branchId !== request.branchId)
    const taken = new Set(request.assignments.filter((a) => a.status === "Assigned").map((a) => a.employeeId))
    return pool.filter((e) => !taken.has(e.id) && (!request.role || e.role === request.role))
  }

  function card(request: StaffSupportRequest, mode: "mine" | "help") {
    const waiting = request.status === "Open"
    const chosen = picked[request.id] ?? []
    const slots = Math.max(0, request.headcount - request.filledCount)
    const people = candidates(request)
    const sent = request.assignments.filter((a) => a.status === "Assigned")
    const canAct = waiting && (mode === "help" || home === null)
    const canCancel = mode === "mine" && request.status !== "Cancelled" && (home === null || request.branchId === home)
    return (
      <li key={request.id} className={`rounded-[16px] border bg-surface p-5 ${waiting ? "border-clay" : "border-border"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium text-text-primary">{branchName(request.branchId, request.branchName)} · {dayLabel(request.workDate.slice(0, 10))} · {request.shiftName} ({hhmm(request.startTime)}–{hhmm(request.endTime)}){request.role ? ` · Cần ${roleLabel(request.role).toLowerCase()}` : ""}</p>
          <StatusPill tone={request.status === "Filled" ? "success" : request.status === "Cancelled" ? "neutral" : "pending"}>
            {request.status === "Filled" ? "Đủ người" : request.status === "Cancelled" ? "Đã hủy" : `Còn thiếu ${request.headcount - request.filledCount}/${request.headcount}`}
          </StatusPill>
        </div>
        <p className="mt-1 text-sm text-text-secondary">Lý do: {request.reason}</p>
        {sent.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-text-primary">
            {sent.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{a.employeeName} · {roleLabel(a.role)} · từ {branchName(a.offeringBranchId, a.offeringBranchName)}</span>
                {(home === null || a.offeringBranchId === home || request.branchId === home) && (
                  <Button variant="secondary" loading={withdraw.isPending && withdraw.variables?.assignmentId === a.id} onClick={() => withdraw.mutate({ id: request.id, assignmentId: a.id })}>Rút</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canAct && (
          <div className="mt-3">
            <p className="mb-1.5 text-sm font-medium text-text-primary">{home ? "Nhân viên của chi nhánh mình" : "Nhân viên chi nhánh khác"}</p>
            {people.length === 0 ? (
              <p className="text-sm text-text-secondary">{request.role ? `Không còn ${roleLabel(request.role).toLowerCase()} phù hợp.` : "Không còn nhân viên phù hợp."}</p>
            ) : slots > 1 ? (
              <>
                <p className="mb-2 text-xs text-text-secondary">Chọn tối đa {slots} người, rồi phân công một lần.</p>
                <ul className="space-y-2">
                  {people.map((e) => {
                    const on = chosen.includes(e.id)
                    return (
                      <li key={e.id}>
                        <Checkbox checked={on} disabled={!on && chosen.length >= slots} onChange={() => setPicked((p) => {
                          const cur = p[request.id] ?? []
                          const next = on ? cur.filter((id) => id !== e.id) : [...cur, e.id]
                          return { ...p, [request.id]: next }
                        })}>
                          {e.fullName} · {roleLabel(e.role)}
                        </Checkbox>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : (
              <Select
                aria-label={home ? "Nhân viên của chi nhánh mình" : "Nhân viên chi nhánh khác"}
                value={chosen[0] ?? ""}
                onChange={(v) => setPicked((p) => ({ ...p, [request.id]: v ? [v] : [] }))}
                placeholder="Chọn nhân viên"
                options={people.map((e) => ({ value: e.id, label: `${e.fullName} · ${roleLabel(e.role)}` }))}
              />
            )}
            <Button className="mt-3" loading={assign.isPending && assign.variables?.id === request.id} disabled={chosen.length === 0} disabledReason="Chọn nhân viên để phân công" onClick={() => assign.mutate({ id: request.id, employeeIds: chosen })}>
              {chosen.length > 1 ? `Phân công ${chosen.length} người` : "Phân công"}
            </Button>
          </div>
        )}
        {canCancel && (
          <div className="mt-3">
            <Button variant="secondary" loading={cancel.isPending && cancel.variables === request.id} onClick={() => cancel.mutate(request.id)}>Hủy yêu cầu</Button>
          </div>
        )}
      </li>
    )
  }

  return (
    <PageFrame
      page="branch-staff-support"
      navigate={navigate}
      uc="Hỗ trợ"
      eyebrow="Nhân sự"
      title="Hỗ trợ cao điểm"
      action={<Button variant="secondary" onClick={() => { setError(null); setOpen(true) }}>Tạo yêu cầu hỗ trợ</Button>}
    >
      <QueryBoundary query={requests}>
        {(rows) => {
          const mine = rows.filter((r) => home === null ? true : r.branchId === home)
          const help = home === null ? [] : rows.filter((r) => r.branchId !== home && r.status === "Open")
          return (
            <div className="space-y-8">
              <section>
                <h2 className="mb-3 text-sm font-semibold text-text-primary">{home ? "Yêu cầu của chi nhánh mình" : "Yêu cầu toàn chuỗi"}</h2>
                {mine.length === 0 ? <EmptyState title="Chưa có yêu cầu" description="Khi cao điểm, tạo yêu cầu số người và ca cần hỗ trợ." /> : <ul className="space-y-4">{mine.map((r) => card(r, "mine"))}</ul>}
              </section>
              {home && (
                <section>
                  <h2 className="mb-3 text-sm font-semibold text-text-primary">Chi nhánh khác đang cần người</h2>
                  {help.length === 0 ? <EmptyState title="Không có yêu cầu mở" description="Khi chi nhánh khác tạo yêu cầu, bạn chọn nhân viên của mình để sang hỗ trợ." /> : <ul className="space-y-4">{help.map((r) => card(r, "help"))}</ul>}
                </section>
              )}
            </div>
          )
        }}
      </QueryBoundary>
      <Modal
        open={open}
        title="Yêu cầu nhân viên hỗ trợ"
        onClose={() => setOpen(false)}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Đóng</Button><Button loading={create.isPending} disabled={!workShiftId || !role || !reason.trim() || Number(headcount) < 1} disabledReason="Chọn ca, vai trò, số người và lý do" onClick={() => create.mutate()}>Gửi</Button></>}
      >
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <p className="text-sm text-text-secondary">Các quản lý chi nhánh khác sẽ thấy yêu cầu này và chỉ phân công nhân viên đúng vai trò bạn chọn. Cần cả hai vai trò thì gửi hai yêu cầu.</p>
          <Select
            label="Ngày"
            value={workDate}
            onChange={setWorkDate}
            options={Array.from({ length: 21 }, (_, i) => addDays(todayKey(), i)).map((d) => ({ value: d, label: dayLabel(d) }))}
          />
          <Select
            label="Ca cần hỗ trợ"
            value={workShiftId}
            onChange={setWorkShiftId}
            placeholder="Chọn ca mẫu"
            options={templates.map((s) => ({ value: s.id, label: `${s.name} (${hhmm(s.startTime)}–${hhmm(s.endTime)})${home ? "" : ` · ${branchName(s.branchId, "")}`}` }))}
          />
          <Select
            label="Vai trò cần"
            value={role}
            onChange={(v) => setRole(v as "" | "Barista" | "Cashier")}
            placeholder="Chọn vai trò"
            options={[{ value: "Barista", label: "Pha chế" }, { value: "Cashier", label: "Thu ngân" }]}
          />
          <Select
            label="Số người cần"
            value={headcount}
            onChange={setHeadcount}
            options={Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} người` }))}
          />
          <Field label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Cao điểm, sự kiện, thiếu người..." />
        </div>
      </Modal>
    </PageFrame>
  )
}
