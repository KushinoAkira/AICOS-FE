import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { TimeField24 } from "../../components/TimeField24"
import { Banner, Button, EmptyState, Field, Modal, QueryBoundary, StatusPill } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { ApiError } from "../../lib/api/http"
import { branchesApi } from "../../lib/api/identity"
import { workShiftApi, type WorkShift } from "../../lib/api/manage"

const hhmm = (time: string) => time.slice(0, 5)
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const needOf = (s: WorkShift) => [s.baristasNeeded ? `${s.baristasNeeded} pha chế` : "", s.cashiersNeeded ? `${s.cashiersNeeded} thu ngân` : ""].filter(Boolean).join(" · ") || "Chưa đặt"
const hoursOf = (s: WorkShift) => { const h = (minutesOf(s.endTime) - minutesOf(s.startTime)) / 60; return `${Number.isInteger(h) ? h : h.toFixed(1)} giờ` }

/** The server's refusals in the words of this screen. */
function shiftError(e: Error): string {
  const code = e instanceof ApiError ? e.code : undefined
  if (code === "shift.duplicate_name") return "Đã có ca trùng tên trong chi nhánh."
  if (code === "work_shift.in_use") return "Còn ca sắp tới đang dùng ca mẫu này. Bỏ các ca đó khỏi lịch trước rồi xóa."
  if (code === "work_shift.active") return "Ngừng dùng ca mẫu trước rồi mới xóa."
  return e.message
}

/** Shift templates of the branch (UC-28). Every template must sit inside the opening hours of the branch. */
export default function ShiftTemplates({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const { user } = useAuth()
  const branchId = user?.branchId
  const templates = useQuery({ queryKey: ["work-shifts"], queryFn: workShiftApi.list })
  const branch = useQuery({ queryKey: ["branch", branchId], queryFn: () => branchesApi.get(branchId!), enabled: !!branchId })
  const open = branch.data?.openingTime ? hhmm(branch.data.openingTime) : null
  const close = branch.data?.closingTime ? hhmm(branch.data.closingTime) : null
  const [editing, setEditing] = useState<WorkShift | "new" | null>(null)
  const [form, setForm] = useState({ name: "", startTime: "", endTime: "", baristas: "0", cashiers: "0" })
  const [formError, setFormError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<WorkShift | null>(null)
  const refresh = () => void qc.invalidateQueries({ queryKey: ["work-shifts"] })

  const save = useMutation({
    mutationFn: () => workShiftApi.save(editing && editing !== "new" ? editing.id : null, { name: form.name.trim(), startTime: form.startTime, endTime: form.endTime, baristasNeeded: Number(form.baristas), cashiersNeeded: Number(form.cashiers) }),
    onSuccess: () => { refresh(); setEditing(null); showToast("Đã lưu ca mẫu", "success") },
    onError: (e) => setFormError(shiftError(e)),
  })
  const setActive = useMutation({
    mutationFn: (v: { id: string; isActive: boolean }) => workShiftApi.setActive(v.id, v.isActive),
    onSuccess: refresh,
    onError: (e) => showToast(shiftError(e), "error"),
  })
  const del = useMutation({
    mutationFn: (t: WorkShift) => workShiftApi.remove(t.id),
    onSuccess: () => { refresh(); setDeleting(null); showToast("Đã xóa ca mẫu", "success") },
    onError: (e) => { setDeleting(null); showToast(shiftError(e), "error") },
  })

  function openForm(t: WorkShift | "new") {
    setEditing(t)
    setFormError(null)
    setForm(t === "new" ? { name: "", startTime: open ?? "", endTime: "", baristas: "0", cashiers: "0" } : { name: t.name, startTime: hhmm(t.startTime), endTime: hhmm(t.endTime), baristas: String(t.baristasNeeded ?? 0), cashiers: String(t.cashiersNeeded ?? 0) })
  }
  function submit() {
    if (!form.name.trim()) return setFormError("Nhập tên ca")
    if (!form.startTime || !form.endTime) return setFormError("Nhập giờ bắt đầu và giờ kết thúc")
    const length = minutesOf(form.endTime) - minutesOf(form.startTime)
    if (length <= 0) return setFormError("Giờ kết thúc phải sau giờ bắt đầu. Ca không được qua đêm.")
    if (length < 60 || length > 720) return setFormError("Một ca dài từ 1 đến 12 giờ.")
    if (open && close && minutesOf(close) > minutesOf(open) && (minutesOf(form.startTime) < minutesOf(open) || minutesOf(form.endTime) > minutesOf(close)))
      return setFormError(`Ca phải nằm trong giờ mở cửa ${open} - ${close}.`)
    for (const v of [form.baristas, form.cashiers]) if (!/^\d+$/.test(v) || Number(v) > 20) return setFormError("Số người mỗi vai trò từ 0 đến 20.")
    setFormError(null)
    save.mutate()
  }

  return (
    <PageFrame page="branch-shifts" navigate={navigate} uc="UC-28" eyebrow="Nhân sự" title="Quản lý ca"
      action={<div className="flex flex-wrap items-center gap-2">{open && close && <StatusPill tone="neutral">Giờ mở cửa {open} - {close}</StatusPill>}<Button onClick={() => openForm("new")}>Tạo ca mẫu</Button></div>}>
      <QueryBoundary query={templates}>
        {(all) => all.length === 0 ? <EmptyState title="Chưa có ca mẫu" action={<Button onClick={() => openForm("new")}>Tạo ca mẫu</Button>} /> : (
          <div className="overflow-x-auto rounded-[16px] border border-border bg-surface">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-medium text-text-secondary">
                  <th className="px-4 py-3">Ca</th><th className="px-4 py-3">Giờ</th><th className="px-4 py-3">Thời lượng</th><th className="px-4 py-3">Số người cần</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {[...all].sort((a, b) => minutesOf(a.startTime) - minutesOf(b.startTime)).map((t) => {
                  const outside = !!open && !!close && minutesOf(close) > minutesOf(open) && (minutesOf(t.startTime) < minutesOf(open) || minutesOf(t.endTime) > minutesOf(close))
                  return (
                    <tr key={t.id} className="border-b border-border last:border-0">
                      <td className={`px-4 py-3 font-medium ${t.isActive ? "text-text-primary" : "text-text-secondary"}`}>{t.name}</td>
                      <td className="px-4 py-3 text-text-primary">{hhmm(t.startTime)} - {hhmm(t.endTime)}{outside && <span className="ml-2 text-xs text-state-danger">Ngoài giờ mở cửa</span>}</td>
                      <td className="px-4 py-3 text-text-secondary">{hoursOf(t)}</td>
                      <td className="px-4 py-3 text-text-primary">{needOf(t)}</td>
                      <td className="px-4 py-3"><StatusPill tone={t.isActive ? "success" : "neutral"}>{t.isActive ? "Đang dùng" : "Ngừng dùng"}</StatusPill></td>
                      <td className="px-4 py-3">
                        <span className="flex justify-end gap-3 text-xs">
                          <button aria-label={`Sửa ca mẫu ${t.name}`} onClick={() => openForm(t)} className="text-clay hover:underline">Sửa</button>
                          <button aria-label={`${t.isActive ? "Ngừng dùng" : "Dùng lại"} ca mẫu ${t.name}`} onClick={() => setActive.mutate({ id: t.id, isActive: !t.isActive })} className="text-clay hover:underline">{t.isActive ? "Ngừng dùng" : "Dùng lại"}</button>
                          {!t.isActive && <button aria-label={`Xóa ca mẫu ${t.name}`} onClick={() => setDeleting(t)} className="text-state-danger hover:underline">Xóa</button>}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </QueryBoundary>

      <Modal open={!!editing} title={editing === "new" ? "Tạo ca mẫu" : `Sửa ca mẫu ${editing ? editing.name : ""}`} onClose={() => setEditing(null)}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button loading={save.isPending} onClick={submit}>Lưu</Button></>}>
        <div className="space-y-4">
          {formError && <Banner>{formError}</Banner>}
          <Field label="Tên ca" placeholder="Ca sáng" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <TimeField24 label="Giờ bắt đầu" value={form.startTime} onChange={(v) => setForm({ ...form, startTime: v })} />
            <TimeField24 label="Giờ kết thúc" value={form.endTime} onChange={(v) => setForm({ ...form, endTime: v })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Số pha chế" inputMode="numeric" value={form.baristas} onChange={(e) => setForm({ ...form, baristas: e.target.value })} />
            <Field label="Số thu ngân" inputMode="numeric" value={form.cashiers} onChange={(e) => setForm({ ...form, cashiers: e.target.value })} />
          </div>
        </div>
      </Modal>
      <Modal open={!!deleting} title={deleting ? `Xóa ca mẫu ${deleting.name}?` : ""} onClose={() => setDeleting(null)}
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Hủy</Button><Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting)}>Xóa</Button></>}>
        {deleting && <p className="text-sm text-text-secondary">Các ca đã làm trước đây vẫn được giữ cho chấm công và bảng lương.</p>}
      </Modal>
    </PageFrame>
  )
}
