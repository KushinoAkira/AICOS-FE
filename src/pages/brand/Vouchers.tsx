import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, Checkbox, ConfirmDialog, DataTable, Field, Modal, QueryBoundary, Select, StatusPill, type Column } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { brandApi, type Voucher, type VoucherInput } from "../../lib/api/brand"
import { branchesApi } from "../../lib/api/identity"
import { formatDate, formatVND } from "../../lib/format"
import { env } from "../../config/env"

/** The backend keeps one redemption per code (a voucher is used once), so the usage limit is only a mock-data feature. */
const SINGLE_USE = !env.useMock

/** A local calendar day as YYYY-MM-DD, `days` from today. */
const dayFromNow = (days = 0) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` }
const today = () => dayFromNow(0)
/** A new form: the voucher runs 30 days unless the admin picks another last day. */
const emptyForm = () => ({ code: "", kind: "percent", value: "", minOrder: "0", expiresAt: dayFromNow(30), maxUses: "100", hunt: "", huntOrders: "10", huntPerOrder: "30000", huntFrom: today() })

/** Why the last day cannot be used, or undefined when it is fine. */
const expiryProblem = (day: string) => (!day ? "Chưa chọn ngày hết hạn (ngày cuối khách còn dùng được mã)." : day <= today() ? "Ngày hết hạn phải từ ngày mai trở đi." : undefined)

/** "Cần 10 đơn, mỗi đơn từ 30.000 ₫" */
export const huntText = (h: { orders: number; perOrder: number }) =>
  h.orders <= 0 ? "Không cần đơn nào, khách mới cũng lấy được" : `Cần ${h.orders} đơn${h.perOrder > 0 ? `, mỗi đơn từ ${formatVND(h.perOrder)}` : ""}`

function state(v: Voucher): { tone: "success" | "neutral" | "danger" | "pending"; label: string } {
  if (!v.active) return { tone: "neutral", label: "Đã tắt" }
  if (new Date(v.expiresAt) < new Date()) return { tone: "danger", label: "Hết hạn" }
  if (!v.hunt && v.used >= v.maxUses) return { tone: "pending", label: "Hết lượt" }
  return { tone: "success", label: "Đang chạy" }
}

/** A local YYYY-MM-DD of a date the server gave. */
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` }

export default function BrandVouchers({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const vouchers = useQuery({ queryKey: ["brand", "vouchers"], queryFn: brandApi.vouchers })
  const branches = useQuery({ queryKey: ["branches", "active", "vouchers"], queryFn: branchesApi.listActive, staleTime: 60_000 })
  const branchName = (id?: string | null) => (!id ? "Tất cả chi nhánh" : branches.data?.find((b) => b.id === id)?.name ?? "Một chi nhánh")
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Voucher | null>(null)
  const [form, setForm] = useState<Record<string, string>>(emptyForm)
  const [error, setError] = useState<string | null>(null)
  const [placing, setPlacing] = useState<Voucher | null>(null)
  const [placeTo, setPlaceTo] = useState("")
  const [allOpen, setAllOpen] = useState(false)
  const refresh = () => void qc.invalidateQueries({ queryKey: ["brand", "vouchers"] })

  const create = useMutation({
    mutationFn: (v: VoucherInput) => (editing
      ? brandApi.updateVoucher(editing.id, { kind: v.kind, value: v.value, minOrder: v.minOrder, expiresAt: v.expiresAt, huntOrders: v.hunt?.orders, huntPerOrder: v.hunt?.perOrder })
      : brandApi.createVoucher(v)),
    onSuccess: () => { refresh(); showToast(editing ? `Đã lưu mã giảm giá ${editing.code}` : "Đã tạo mã giảm giá", "success"); setOpen(false); setEditing(null); setForm(emptyForm()) },
    onError: (e) => setError(e.message),
  })
  const place = useMutation({
    mutationFn: (v: { voucher: Voucher; branchId: string | null }) => brandApi.setVoucherBranch(v.voucher.id, v.branchId),
    onSuccess: (_d, v) => { refresh(); setPlacing(null); showToast(`Voucher ${v.voucher.code}: ${branchName(v.branchId)}`, "success") },
    onError: (e) => showToast(e.message, "error"),
  })
  const allBranches = useMutation({
    mutationFn: () => brandApi.vouchersAllBranches(),
    onSuccess: (r) => { refresh(); setAllOpen(false); showToast(r.changed ? `Đã cho ${r.changed} mã giảm giá dùng ở tất cả chi nhánh` : "Mọi mã giảm giá đã dùng được ở tất cả chi nhánh", "success") },
    onError: (e) => { setAllOpen(false); showToast(e.message, "error") },
  })
  const openEdit = (v: Voucher) => {
    setEditing(v)
    setError(null)
    setForm({
      ...emptyForm(), code: v.code, kind: v.kind, value: String(v.value), minOrder: String(v.minOrder || 0), expiresAt: localDay(v.expiresAt),
      hunt: v.hunt ? "1" : "", huntOrders: String(v.hunt?.orders ?? 0), huntPerOrder: String(v.hunt?.perOrder ?? 0), huntFrom: v.hunt?.from ? localDay(v.hunt.from) : today(),
    })
    setOpen(true)
  }
  const [deleting, setDeleting] = useState<Voucher | null>(null)
  const remove = useMutation({
    mutationFn: (v: Voucher) => brandApi.deleteVoucher(v.id),
    onSuccess: (_d, v) => { void qc.invalidateQueries({ queryKey: ["brand", "vouchers"] }); setDeleting(null); showToast(`Đã xóa mã giảm giá ${v.code}`, "success") },
    onError: (e) => { setDeleting(null); showToast(e.message, "error") },
  })
  const toggle = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => brandApi.setVoucherActive(v.id, v.active),
    onSuccess: (_d, v) => { refresh(); showToast(v.active ? "Đã bật lại mã giảm giá" : "Đã tắt mã giảm giá", "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  function submit() {
    const value = Number(form.value)
    const hunt = form.hunt === "1"
    const max = hunt ? 25 : 30
    if (!editing && form.code && !new RegExp(`^[A-Z0-9-]{4,${max}}$`).test(form.code)) return setError(`Mã gồm 4-${max} ký tự: chữ không dấu A-Z, số và dấu gạch ngang (-). Hoặc để trống để hệ thống tự tạo.`)
    // 0 orders: first-time buyers can take it at once. The field only takes digits, so it is never negative.
    if (hunt && !(form.huntOrders !== "" && Number(form.huntOrders) >= 0 && Number(form.huntOrders) <= 1000)) return setError("Số đơn cần mua từ 0 đến 1000 (0 = khách mua lần đầu cũng lấy được)")

    if (!(value > 0) || (form.kind === "percent" && value > 100)) return setError(form.kind === "percent" ? "Phần trăm giảm từ 1 đến 100" : "Số tiền giảm phải lớn hơn 0")
    const expiry = expiryProblem(form.expiresAt)
    if (expiry) return setError(expiry)
    if (hunt && !editing && form.huntFrom >= form.expiresAt) return setError("Ngày bắt đầu tính đơn phải trước ngày hết hạn")
    if (!SINGLE_USE && !(Number(form.maxUses) > 0)) return setError("Số lượt dùng tối đa phải lớn hơn 0")
    setError(null)
    create.mutate({
      code: form.code, kind: form.kind as VoucherInput["kind"], value, minOrder: Number(form.minOrder) || 0, expiresAt: new Date(`${form.expiresAt}T23:59:00`).toISOString(), maxUses: SINGLE_USE ? 1 : Number(form.maxUses),
      hunt: hunt ? { orders: Number(form.huntOrders), perOrder: Number(form.huntPerOrder) || 0, from: new Date(`${form.huntFrom}T00:00:00`).toISOString() } : undefined,
    })
  }

  const columns: Column<Voucher>[] = [
    {
      key: "code", header: "Mã", sort: (v) => v.code, render: (v) => (
        <div>
          <span className="font-mono font-medium text-text-primary">{v.code}</span>
          {v.hunt && <p className="text-xs text-clay">Săn mã giảm giá · {huntText(v.hunt)}</p>}
          {v.issuedTo && <p className="text-xs text-text-secondary">của {v.issuedTo}</p>}
        </div>
      ),
    },
    { key: "value", header: "Giảm", render: (v) => (v.kind === "percent" ? `${v.value}%` : formatVND(v.value)) },
    { key: "min", header: "Đơn tối thiểu", render: (v) => (v.minOrder ? formatVND(v.minOrder) : "Không") },
    { key: "uses", header: SINGLE_USE ? "Đã dùng" : "Lượt dùng", sort: (v) => v.used, render: (v) => (v.hunt ? `${v.hunt.claimed ?? 0} khách đã lấy` : SINGLE_USE ? (v.used ? "Đã dùng" : "Chưa dùng") : `${v.used}/${v.maxUses}`) },
    { key: "exp", header: "Hết hạn", sort: (v) => v.expiresAt, render: (v) => formatDate(v.expiresAt) },
    { key: "branch", header: "Chi nhánh", render: (v) => <span className="text-sm">{branchName(v.branchId)}</span> },
    { key: "state", header: "Trạng thái", render: (v) => { const s = state(v); return <StatusPill tone={s.tone}>{s.label}</StatusPill> } },
    {
      key: "act", header: "", className: "text-right", render: (v) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={v.used > 0} disabledReason="Mã đã dùng cho đơn hàng nên giữ nguyên." onClick={() => openEdit(v)}>Sửa</Button>
          <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={v.used > 0} disabledReason="Mã đã dùng cho đơn hàng." onClick={() => toggle.mutate({ id: v.id, active: !v.active })}>{v.active ? "Tắt" : "Bật"}</Button>
          <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={v.used > 0} disabledReason="Mã đã dùng cho đơn hàng." onClick={() => { setPlacing(v); setPlaceTo(v.branchId ?? "") }}>Nơi</Button>
          <Button variant="ghost" className="px-3 py-1.5 text-xs text-state-danger" disabled={v.used > 0} disabledReason="Mã đã dùng cho đơn hàng nên được giữ lại để đối soát. Chỉ tắt được." onClick={() => setDeleting(v)}>Xóa</Button>
        </div>
      ),
    },
  ]

  return (
    <PageFrame page="brand-promotions" navigate={navigate} uc="UC-17" eyebrow="Bán hàng" title="Khuyến mãi" subtitle="Mã giảm giá hết hạn, hết lượt hoặc sai điều kiện sẽ bị từ chối khi khách áp dụng." action={<div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setAllOpen(true)}>Dùng ở mọi chi nhánh</Button><Button onClick={() => { setEditing(null); setForm(emptyForm()); setError(null); setOpen(true) }}>Tạo mã giảm giá</Button></div>}>
      <QueryBoundary query={vouchers}>{(rows) => <DataTable rows={rows} rowKey={(v) => v.id} columns={columns} emptyTitle="Chưa có mã giảm giá nào" />}</QueryBoundary>
      <ConfirmDialog open={!!deleting} danger title={`Xóa mã giảm giá ${deleting?.code ?? ""}?`} confirmLabel={remove.isPending ? "Đang xóa…" : "Xóa vĩnh viễn"}
        message={deleting?.hunt
          ? `Mã giảm giá săn này sẽ bị xóa vĩnh viễn và khách không lấy thêm được nữa. ${deleting.hunt.claimed ? `${deleting.hunt.claimed} mã khách đã lấy vẫn dùng được.` : ""} Không hoàn tác được.`
          : deleting?.issuedTo ? `Mã này của ${deleting.issuedTo} sẽ bị xóa vĩnh viễn, khách sẽ không dùng được nữa. Không hoàn tác được.` : "Mã giảm giá sẽ bị xóa vĩnh viễn, khách không dùng được nữa. Không hoàn tác được."}
        onCancel={() => setDeleting(null)} onConfirm={() => deleting && !remove.isPending && remove.mutate(deleting)} />
      <ConfirmDialog open={allOpen} title="Cho mọi mã giảm giá dùng ở tất cả chi nhánh?" confirmLabel={allBranches.isPending ? "Đang đổi…" : "Áp dụng"}
        message="Mọi mã giảm giá chưa dùng (kể cả mã khách đã lấy) sẽ dùng được ở mọi chi nhánh của thương hiệu. Sau đó vẫn chỉnh từng mã giảm giá bằng nút Nơi."
        onCancel={() => setAllOpen(false)} onConfirm={() => !allBranches.isPending && allBranches.mutate()} />
      <Modal open={!!placing} title={`Mã giảm giá ${placing?.code ?? ""} dùng ở đâu?`} onClose={() => setPlacing(null)}
        footer={<><Button variant="secondary" onClick={() => setPlacing(null)}>Hủy</Button><Button loading={place.isPending} onClick={() => placing && place.mutate({ voucher: placing, branchId: placeTo || null })}>Lưu</Button></>}>
        <div className="space-y-3">
          <Select label="Chi nhánh" value={placeTo} onChange={setPlaceTo}
            options={[{ value: "", label: "Tất cả chi nhánh" }, ...(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))]} />
          <p className="text-sm text-text-secondary">Khách dùng mã ở chi nhánh khác sẽ bị từ chối. {placing?.hunt ? "Các mã khách đã lấy từ mã giảm giá săn này cũng đổi theo." : ""}</p>
        </div>
      </Modal>
      <Modal open={open} title={editing ? `Sửa mã giảm giá ${editing.code}` : "Tạo mã giảm giá"} onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Hủy</Button><Button loading={create.isPending} onClick={submit}>{editing ? "Lưu" : "Tạo"}</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          {editing && <p className="text-sm text-text-secondary">Mã và loại mã giảm giá giữ nguyên. {editing.hunt?.claimed ? `${editing.hunt.claimed} mã khách đã lấy giữ điều kiện cũ.` : ""}</p>}
          <Field label="Mã giảm giá" value={form.code} disabled={!!editing} maxLength={form.hunt === "1" ? 25 : 30} placeholder="Ví dụ: GIAM20K, TRADAO10, SAN10DON"
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s+/g, "-").replace(/[^A-Z0-9-]/g, "") })}
            hint="Đặt ngắn, dễ nhớ, nói lên ưu đãi: chữ không dấu, số và dấu gạch ngang. Để trống thì hệ thống tự tạo mã." />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Loại giảm"
              value={form.kind}
              onChange={(v) => setForm({ ...form, kind: v })}
              options={[
                { value: "percent", label: "Phần trăm" },
                { value: "amount", label: "Số tiền" },
              ]}
            />
            <Field label={form.kind === "percent" ? "Giảm (%)" : "Giảm (₫)"} inputMode="numeric" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value.replace(/\D/g, "") })} />
          </div>
          <Field label="Đơn tối thiểu (₫)" inputMode="numeric" value={form.minOrder} onChange={(e) => setForm({ ...form, minOrder: e.target.value.replace(/\D/g, "") })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hết hạn" type="date" min={dayFromNow(1)} value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
              error={error ? expiryProblem(form.expiresAt) : undefined} hint={form.expiresAt && !expiryProblem(form.expiresAt) ? `Dùng được đến hết ngày ${form.expiresAt.split("-").reverse().join("/")}` : undefined} />
            {form.hunt === "1" ? <p className="text-sm text-text-secondary">Mỗi khách đủ điều kiện lấy được một mã riêng, dùng một lần.</p>
              : SINGLE_USE ? <p className="text-sm text-text-secondary">Mỗi mã dùng được một lần. Cần nhiều lượt thì tạo nhiều mã, hoặc bật "Cho khách săn".</p> : <Field label="Số lượt tối đa" inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value.replace(/\D/g, "") })} />}
          </div>
          <div className="rounded-[12px] border border-border p-3">
            <label className="flex items-start gap-2 text-sm font-medium text-text-primary">
              <Checkbox
                className="mt-0.5"
                disabled={!!editing}
                checked={form.hunt === "1"}
                onChange={(next) => setForm({ ...form, hunt: next ? "1" : "" })}
              />
              <span>Cho khách săn mã giảm giá này<span className="block text-xs font-normal text-text-secondary">Khách mua đủ số đơn thì bấm "Lấy mã giảm giá" trong mục Tích điểm, mã giảm giá mới vào "Mã giảm giá của bạn".</span></span>
            </label>
            {form.hunt === "1" && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Số đơn cần mua" inputMode="numeric" value={form.huntOrders} hint="0 = khách mua lần đầu cũng lấy được." onChange={(e) => setForm({ ...form, huntOrders: e.target.value.replace(/\D/g, "") })} />
                <Field label="Mỗi đơn từ (₫)" inputMode="numeric" value={form.huntPerOrder} onChange={(e) => setForm({ ...form, huntPerOrder: e.target.value.replace(/\D/g, "") })} />
                <Field label="Tính các đơn từ ngày" type="date" disabled={!!editing} value={form.huntFrom} onChange={(e) => setForm({ ...form, huntFrom: e.target.value })} />
                <p className="self-end text-xs text-text-secondary">Chỉ đơn đã thanh toán, không bị hủy. {huntText({ orders: Number(form.huntOrders), perOrder: Number(form.huntPerOrder) || 0 })}.</p>
              </div>
            )}
          </div>
        </div>
      </Modal>
    </PageFrame>
  )
}
