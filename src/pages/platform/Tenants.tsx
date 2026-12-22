import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { z } from "zod"
import type { Page } from "../../App"
import { Banner, Button, ConfirmDialog, DataTable, Field, Modal, PasswordField, QueryBoundary, StatusPill, selectClass, type Column, type Tone } from "../../components/ui"
import { PasswordMeter } from "../../components/PasswordStrength"
import { env } from "../../config/env"
import { useToast } from "../../context/ToastContext"
import { formatDate, formatVND } from "../../lib/format"
import { ApiError } from "../../lib/api/http"
import { platformApi, type Plan, type Tenant, type TenantInput, type TenantStatus } from "../../lib/api/platform"
import { isAcceptable } from "../../lib/password"
import { validateTenantSlug } from "../../lib/tenantSlug"
import { PLAN_NAME, PlatformPage } from "./PlatformPage"

const STATUS_LABEL: Record<TenantStatus, string> = { Pending: "Chờ duyệt", Active: "Đang hoạt động", Suspended: "Tạm ngưng", Closed: "Đã đóng", Rejected: "Đã từ chối", AwaitingPayment: "Chờ thanh toán", Deleted: "Đã xóa" }
const STATUS_TONE: Record<TenantStatus, Tone> = { Pending: "info", Active: "success", Suspended: "pending", Closed: "neutral", Rejected: "danger", AwaitingPayment: "pending", Deleted: "neutral" }

const infoSchema = z.object({
  name: z.string().trim().min(2, "Nhập tên thương hiệu"),
  slug: z.string().superRefine((v, ctx) => {
    const r = validateTenantSlug(v)
    if (!r.ok) {
      const msg =
        r.issue === "reserved" ? "Mã này bị dành riêng (admin, api, t, …)"
        : r.issue === "length" ? "Độ dài 3–40 ký tự"
        : r.issue === "format" ? "Chỉ chữ thường, số, gạch ngang giữa các phần"
        : "Nhập mã thương hiệu"
      ctx.addIssue({ code: "custom", message: msg })
    }
  }),
})
const adminSchema = z.object({ adminName: z.string().trim().min(2, "Nhập họ tên"), adminEmail: z.string().email("Email không hợp lệ") })
/** Real backend: the first Brand Admin is created with a phone and an initial password (no invite email yet). */
const realAdminSchema = adminSchema.extend({
  adminPhone: z.string().regex(/^0\d{9}$/, "SĐT 10 số, bắt đầu bằng 0"),
  adminPassword: z.string().refine(isAcceptable, "Mật khẩu cần ít nhất 8 ký tự, có chữ hoa và chữ số"),
})

const EMPTY: TenantInput = { name: "", slug: "", planId: "", adminName: "", adminEmail: "", adminPhone: "", adminPassword: "" }
const STEPS = ["Thương hiệu", "Gói dịch vụ", "Brand Admin", "Xác nhận"]

export default function PlatformTenants({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const tenants = useQuery({ queryKey: ["platform", "tenants"], queryFn: platformApi.tenants })
  const plans = useQuery({ queryKey: ["platform", "plans"], queryFn: platformApi.plans })
  const [wizard, setWizard] = useState(false)
  const [action, setAction] = useState<{ tenant: Tenant; status: TenantStatus } | null>(null)
  const [reason, setReason] = useState("")
  const [deleting, setDeleting] = useState<Tenant | null>(null)
  const [deleteReason, setDeleteReason] = useState("")
  const remove = useMutation({
    mutationFn: (t: Tenant) => platformApi.deleteTenant(t.id, deleteReason),
    onSuccess: (_d, t) => { void qc.invalidateQueries({ queryKey: ["platform"] }); showToast(`Đã xóa ${t.name}. Dữ liệu vẫn được giữ lại.`, "success"); setDeleting(null); setDeleteReason("") },
    onError: (e) => showToast(e.message, "error"),
  })

  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: TenantStatus; reason?: string }) => platformApi.setTenantStatus(v.id, v.status, v.reason),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["platform"] }); showToast("Đã cập nhật thương hiệu", "success"); setAction(null); setReason("") },
    onError: (e) => showToast(e.message, "error"),
  })

  const assign = useMutation({
    mutationFn: (v: { id: string; planId: string }) => platformApi.changeSubscription(v.id, { planId: v.planId }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["platform"] }); showToast("Đã gán gói", "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const planList = plans.data ?? []
  const paidViaPayOs = (t: Tenant) => !!t.paymentClaimReference?.startsWith("payos:")
  const columns: Column<Tenant>[] = [
    { key: "name", header: "Thương hiệu", sort: (t) => t.name, render: (t) => <div className="flex items-center gap-3">{t.logoUrl ? <img src={t.logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-[10px] border border-border object-contain" /> : <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-sand font-serif text-clay">{t.name.charAt(0)}</span>}<div><p className="font-medium text-text-primary">{t.name}</p><p className="text-xs text-text-secondary">Mã: {t.slug}</p>{t.applicantEmail && <p className="text-xs text-text-secondary">{t.applicantName} · {t.applicantEmail}{t.applicantPhone ? ` · ${t.applicantPhone}` : ""}</p>}{t.rejectReason && <p className="text-xs text-state-danger">Lý do từ chối: {t.rejectReason}</p>}{(t.status === "Pending" || t.status === "AwaitingPayment") && t.requestedPlanId && <p className="text-xs text-clay">Chọn gói {PLAN_NAME(planList, t.requestedPlanId)} trên bảng giá{t.paymentClaimReference ? ` · báo đã thanh toán, mã ${t.paymentClaimReference}` : ""}</p>}</div></div> },
    {
      key: "plan", header: "Gói", sort: (t) => t.planName ?? "",
      render: (t) => t.planId
        ? t.planName ?? PLAN_NAME(planList, t.planId)
        : t.status === "Active" || t.status === "AwaitingPayment"
          ? <select aria-label={`Gán gói cho ${t.name}`} value="" disabled={assign.isPending} onChange={(e) => assign.mutate({ id: t.id, planId: e.target.value })} className={`${selectClass} !min-h-9 !w-auto !rounded-[8px] !px-2 !py-1.5`}><option value="" disabled>Gán gói…</option>{planList.filter((p) => p.isActive !== false).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          : <span className="text-text-secondary">Chưa có</span>,
    },
    { key: "branches", header: "Chi nhánh", sort: (t) => t.branchCount, render: (t) => t.branchCount },
    { key: "status", header: "Trạng thái", render: (t) => <div className="flex flex-col items-start gap-1"><StatusPill tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</StatusPill>{paidViaPayOs(t) && (t.status === "Pending" || t.status === "AwaitingPayment") && <span className="text-xs text-text-secondary">{t.status === "AwaitingPayment" ? "Đã thu qua payOS, chờ ghi nhận" : "Đã thu phí gói qua payOS"}</span>}</div> },
    { key: "created", header: "Tạo ngày", sort: (t) => t.createdAtUtc, render: (t) => formatDate(t.createdAtUtc) },
    {
      key: "actions", header: "", className: "text-right",
      render: (t) => (
        <span className="flex justify-end gap-2">
          {t.status === "Pending" && <><Button className="px-3 py-1.5 text-xs" onClick={() => setAction({ tenant: t, status: "Active" })}>Duyệt</Button><Button variant="ghost" className="px-3 py-1.5 text-xs text-state-danger" onClick={() => setAction({ tenant: t, status: "Rejected" })}>Từ chối</Button></>}
          {t.status === "Active" && <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setAction({ tenant: t, status: "Suspended" })}>Tạm ngưng</Button>}
          {t.status === "Suspended" && <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setAction({ tenant: t, status: "Active" })}>Kích hoạt lại</Button>}
          {(t.status === "Active" || t.status === "Suspended") && <Button variant="ghost" className="px-3 py-1.5 text-xs text-state-danger" onClick={() => setAction({ tenant: t, status: "Closed" })}>Đóng</Button>}
          {t.status === "AwaitingPayment" && <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => navigate("platform-subscriptions")}>Ghi nhận thanh toán</Button>}
          {t.status !== "Pending" && <Button variant="ghost" className="px-3 py-1.5 text-xs text-state-danger" onClick={() => { setDeleteReason(""); setDeleting(t) }}>Xóa</Button>}
        </span>
      ),
    },
  ]

  const suspending = action?.status === "Suspended"
  const approving = action?.status === "Active" && action.tenant.status === "Pending"
  const verb = (a: { tenant: Tenant; status: TenantStatus }) => a.status === "Active" ? (a.tenant.status === "Pending" ? "Duyệt đăng ký của" : "Kích hoạt lại") : a.status === "Suspended" ? "Tạm ngưng" : a.status === "Rejected" ? "Từ chối đăng ký của" : "Đóng"
  return (
    <PlatformPage page="platform-tenants" navigate={navigate} uc="UC-05" title="Quản lý thương hiệu" action={<Button onClick={() => setWizard(true)}>Tạo thương hiệu</Button>}>
      <QueryBoundary query={tenants}>{(rows) => {
        const pending = rows.filter((t) => t.status === "Pending").length
        const waiting = rows.filter((t) => t.status === "AwaitingPayment")
        const unpaid = waiting.length
        const collected = waiting.filter(paidViaPayOs).length
        const rank = (t: Tenant) => (t.status === "Pending" ? 0 : t.status === "AwaitingPayment" ? 1 : 2)
        const sorted = [...rows].sort((a, b) => rank(a) - rank(b))
        return (
          <>
            {pending > 0 && <div className="mb-4"><Banner tone="warn">{pending} thương hiệu mới đăng ký đang chờ bạn duyệt.</Banner></div>}
            {collected > 0 && <div className="mb-4"><Banner tone="warn">{collected} thương hiệu đã thu phí gói qua payOS nhưng chưa được ghi nhận nên chủ quán chưa đăng nhập được. Vào mục Đăng ký, bấm Ghi nhận thanh toán (mã payOS được điền sẵn) để mở thương hiệu.</Banner></div>}
            {unpaid - collected > 0 && <div className="mb-4"><Banner tone="warn">{unpaid - collected} thương hiệu chưa thanh toán gói nên chưa đăng nhập được. Ghi nhận thanh toán ở mục Đăng ký để mở thương hiệu.</Banner></div>}
            <DataTable rows={sorted} rowKey={(t) => t.id} columns={columns} emptyTitle="Chưa có thương hiệu nào" />
          </>
        )
      }}</QueryBoundary>

      <ConfirmDialog
        open={!!deleting}
        danger
        title={`Xóa ${deleting?.name ?? ""}?`}
        message="Xóa mềm: thương hiệu biến mất khỏi danh sách, mọi người dùng của thương hiệu bị đăng xuất và không đăng nhập được nữa. Dữ liệu và mã thương hiệu vẫn được giữ lại."
        requireReason
        reason={deleteReason}
        onReason={setDeleteReason}
        confirmLabel={remove.isPending ? "Đang xóa…" : "Xóa thương hiệu"}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && !remove.isPending && remove.mutate(deleting)}
      />

      <TenantWizard open={wizard} plans={planList} onClose={() => setWizard(false)} onCreated={() => { setWizard(false); void qc.invalidateQueries({ queryKey: ["platform"] }); showToast("Đã tạo thương hiệu", "success") }} />

      <ConfirmDialog
        open={!!action}
        danger={action?.status !== "Active"}
        title={action ? `${verb(action)} ${action.tenant.name}?` : ""}
        message={approving ? (action?.tenant && paidViaPayOs(action.tenant) ? "Thương hiệu chuyển sang Chờ thanh toán dù phí gói đã thu qua payOS (gói chủ quán đã chọn được gán luôn). Chủ quán đăng nhập được sau khi bạn bấm Ghi nhận thanh toán ở mục Đăng ký; mã payOS được điền sẵn." : "Thương hiệu chuyển sang Chờ thanh toán (gói chủ quán đã chọn được gán luôn). Chủ quán đăng nhập được sau khi bạn ghi nhận thanh toán ở mục Đăng ký.") : action?.status === "Rejected" ? "Lý do sẽ được gửi tới email của chủ quán." : suspending ? "Tạm ngưng sẽ chặn đăng nhập, gọi món tại bàn và đặt mang đi của toàn bộ thương hiệu này." : action?.status === "Closed" ? "Đóng thương hiệu là hành động khó hoàn tác." : "Thương hiệu sẽ hoạt động trở lại."}
        requireReason={action?.status === "Rejected" || action?.status === "Closed"}
        reason={reason}
        onReason={setReason}
        confirmLabel="Xác nhận"
        onCancel={() => { setAction(null); setReason("") }}
        onConfirm={() => action && setStatus.mutate({ id: action.tenant.id, status: action.status, reason })}
      />
    </PlatformPage>
  )
}

function TenantWizard({ open, plans, onClose, onCreated }: { open: boolean; plans: Plan[]; onClose: () => void; onCreated: () => void }) {
  const [step, setStep] = useState(0)
  const [form, setForm] = useState<TenantInput>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const create = useMutation({
    mutationFn: platformApi.createTenant,
    onSuccess: () => { setStep(0); setForm(EMPTY); onCreated() },
    onError: (e) => { setServerError(e.message); if (e instanceof ApiError && e.code === "slug_taken") setStep(0) },
  })
  const set = (k: keyof TenantInput, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const plan = plans.find((p) => p.id === form.planId)

  function next() {
    setServerError(null)
    if (step === 0) {
      const r = infoSchema.safeParse(form)
      if (!r.success) return setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])))
    }
    if (step === 1 && !form.planId) return setErrors({ planId: "Chọn một gói" })
    if (step === 2) {
      const r = (env.useMock ? adminSchema : realAdminSchema).safeParse(form)
      if (!r.success) return setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])))
    }
    setErrors({})
    setStep(step + 1)
  }

  return (
    <Modal
      open={open}
      title="Tạo thương hiệu mới"
      onClose={onClose}
      footer={
        <>
          {step > 0 && <Button variant="secondary" onClick={() => setStep(step - 1)}>Quay lại</Button>}
          {step < 3 ? <Button onClick={next}>Tiếp tục</Button> : <Button loading={create.isPending} onClick={() => create.mutate(form)}>Tạo thương hiệu</Button>}
        </>
      }
    >
      <ol className="mb-5 flex gap-2 text-xs" aria-label="Các bước">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={`flex-1 rounded-full px-2 py-1 text-center ${i === step ? "bg-terracotta text-bg-base" : i < step ? "bg-success-bg text-state-success" : "bg-bg-warm text-text-secondary"}`}>{i + 1}. {s}</li>
        ))}
      </ol>
      {serverError && <div className="mb-4"><Banner>{serverError}</Banner></div>}
      {step === 0 && (
        <div className="space-y-4">
          <Field label="Tên thương hiệu" value={form.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
          <Field label="Mã thương hiệu" value={form.slug} onChange={(e) => set("slug", e.target.value.toLowerCase())} error={errors.slug} hint={form.slug || "ten-brand"} />
        </div>
      )}
      {step === 1 && (
        <div className="space-y-3">
          {plans.map((p) => (
            <label key={p.id} className={`flex cursor-pointer items-center justify-between rounded-[12px] border p-4 ${form.planId === p.id ? "border-terracotta bg-sand" : "border-border"}`}>
              <span className="flex items-center gap-3">
                <input type="radio" name="plan" className="aicos-radio" checked={form.planId === p.id} onChange={() => set("planId", p.id)} />
                <span><span className="font-medium text-text-primary">{p.name}</span><span className="block text-xs text-text-secondary">Tối đa {p.maxBranches} chi nhánh, {p.maxUsers} người dùng</span></span>
              </span>
              <span className="text-sm">{formatVND(p.monthlyFee)}/tháng</span>
            </label>
          ))}
          {errors.planId && <p className="text-xs text-state-danger">{errors.planId}</p>}
        </div>
      )}
      {step === 2 && (
        <div className="space-y-4">
          <Field label="Họ tên" value={form.adminName} onChange={(e) => set("adminName", e.target.value)} error={errors.adminName} />
          <Field label="Email" type="email" value={form.adminEmail} onChange={(e) => set("adminEmail", e.target.value)} error={errors.adminEmail} />
          {!env.useMock && <>
            <Field label="Số điện thoại" type="tel" value={form.adminPhone ?? ""} onChange={(e) => set("adminPhone", e.target.value)} error={errors.adminPhone} />
            <div>
              <PasswordField label="Mật khẩu" autoComplete="new-password" value={form.adminPassword ?? ""} error={errors.adminPassword} onChange={(e) => set("adminPassword", e.target.value)} />
              <PasswordMeter password={form.adminPassword ?? ""} />
            </div>
          </>}
        </div>
      )}
      {step === 3 && (
        <dl className="space-y-2 text-sm">
          {[["Thương hiệu", form.name], ["Mã thương hiệu", form.slug], ["Gói", plan ? `${plan.name} · ${formatVND(plan.monthlyFee)}/tháng` : ""], ["Brand Admin", `${form.adminName} (${form.adminEmail})`]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><dt className="text-text-secondary">{k}</dt><dd className="text-right text-text-primary">{v}</dd></div>
          ))}
          <p className="pt-2 text-xs text-text-secondary">Thương hiệu mới ở trạng thái Chờ thanh toán. Chủ quán đăng nhập được khi bạn ghi nhận thanh toán gói ở mục Đăng ký.</p>
        </dl>
      )}
    </Modal>
  )
}
