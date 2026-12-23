import { useState, type ReactNode } from "react"
import { Button, Modal, StatusPill, type Tone } from "../../components/ui"
import { formatDateTime, formatVND } from "../../lib/format"
import type { Plan, Tenant, TenantStatus } from "../../lib/api/platform"

export const TENANT_STATUS_LABEL: Record<TenantStatus, string> = { Pending: "Chờ duyệt", Active: "Đang hoạt động", Suspended: "Tạm ngưng", Closed: "Đã đóng", Rejected: "Đã từ chối", AwaitingPayment: "Chờ thanh toán", Deleted: "Đã xóa" }
export const TENANT_STATUS_TONE: Record<TenantStatus, Tone> = { Pending: "info", Active: "success", Suspended: "pending", Closed: "neutral", Rejected: "danger", AwaitingPayment: "pending", Deleted: "neutral" }

const CYCLE: Record<Plan["billingCycle"], string> = { Monthly: "tháng", Quarterly: "quý", Yearly: "năm" }

/** payOS references look like "payos:123456789": the part after the colon is the order code. */
export function payosOrderCode(reference?: string): string | null {
  return reference?.startsWith("payos:") ? reference.slice("payos:".length) || null : null
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-[14px] border border-border bg-bg-warm/40 p-4">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">{children}</dl>
    </section>
  )
}

function Row({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs text-text-secondary">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-text-primary">{children || <span className="text-text-secondary">Chưa có</span>}</dd>
    </div>
  )
}

export function TenantDetailModal({ tenant, plans, busy, onClose, onApprove, onReject, onReconcile }: {
  tenant: Tenant | null
  plans: Plan[]
  busy?: boolean
  onClose: () => void
  onApprove: (t: Tenant) => void
  onReject: (t: Tenant) => void
  /** Links a payOS order code to a registration that never got its payment. Resolves when payOS confirmed it; rejects with the reason. */
  onReconcile?: (t: Tenant, orderCode: string) => Promise<unknown>
}) {
  const [code, setCode] = useState("")
  const [checking, setChecking] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const run = (orderCode: string) => {
    if (!tenant || !onReconcile) return
    setChecking(true)
    setFailure(null)
    onReconcile(tenant, orderCode).then(() => setCode(""), (err: unknown) => setFailure(err instanceof Error && err.message ? err.message : "Chưa đối soát được, hãy thử lại.")).finally(() => setChecking(false))
  }
  const plan = tenant ? plans.find((p) => p.id === (tenant.requestedPlanId || tenant.planId)) : undefined
  const orderCode = payosOrderCode(tenant?.paymentClaimReference)
  const reviewable = tenant?.status === "Pending"
  const needsPayment = !!plan && plan.monthlyFee > 0

  return (
    <Modal
      open={!!tenant}
      title="Chi tiết thương hiệu"
      onClose={onClose}
      size="lg"
      footer={tenant && (
        <>
          <Button variant="secondary" onClick={onClose}>Đóng</Button>
          {reviewable && <Button variant="ghost" className="text-state-danger" disabled={busy} onClick={() => onReject(tenant)}>Từ chối</Button>}
          {reviewable && <Button disabled={busy} onClick={() => onApprove(tenant)}>Duyệt</Button>}
        </>
      )}
    >
      {tenant && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {tenant.logoUrl
                ? <img src={tenant.logoUrl} alt="" className="h-12 w-12 shrink-0 rounded-[12px] border border-border object-contain" />
                : <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] bg-sand font-serif text-xl text-clay">{tenant.name.charAt(0)}</span>}
              <div>
                <p className="font-serif text-lg leading-tight text-text-primary">{tenant.name}</p>
                <p className="text-sm text-text-secondary">Mã: {tenant.slug}</p>
              </div>
            </div>
            <StatusPill tone={TENANT_STATUS_TONE[tenant.status]}>{TENANT_STATUS_LABEL[tenant.status]}</StatusPill>
          </div>

          <Section title="Thông tin thương hiệu">
            <Row label="Tên thương hiệu">{tenant.name}</Row>
            <Row label="Mã thương hiệu">{tenant.slug}</Row>
            <Row label="Ngày đăng ký">{formatDateTime(tenant.createdAtUtc)}</Row>
            <Row label="Số chi nhánh">{String(tenant.branchCount)}</Row>
          </Section>

          <Section title="Chủ quán">
            <Row label="Họ tên">{tenant.applicantName}</Row>
            <Row label="Số điện thoại">{tenant.applicantPhone}</Row>
            <Row label="Email" wide>{tenant.applicantEmail}</Row>
          </Section>

          <Section title="Gói dịch vụ">
            <Row label="Gói đã chọn">{plan?.name}</Row>
            <Row label="Giá gói">{plan ? (plan.monthlyFee > 0 ? `${formatVND(plan.monthlyFee)} / ${CYCLE[plan.billingCycle]}` : "Miễn phí") : ""}</Row>
            {plan && <Row label="Giới hạn">{`${plan.maxBranches} chi nhánh · ${plan.maxUsers} tài khoản`}</Row>}
          </Section>

          <Section title="Thanh toán payOS">
            <Row label="Trạng thái">
              {orderCode
                ? <StatusPill tone="success">Đã thanh toán</StatusPill>
                : needsPayment ? <StatusPill tone="pending">Chưa thanh toán</StatusPill> : <StatusPill tone="neutral">Không cần thanh toán</StatusPill>}
            </Row>
            <Row label="Mã đơn payOS">{orderCode ?? ""}</Row>
            {orderCode && <Row label="Thời điểm thanh toán">{tenant.paymentPaidAtUtc ? formatDateTime(tenant.paymentPaidAtUtc) : "—"}</Row>}
            {orderCode && <Row label="Số tiền thực nhận">{tenant.paymentReceivedAmount != null ? formatVND(tenant.paymentReceivedAmount) : "—"}</Row>}
            {orderCode && <Row label="Mã giao dịch">{tenant.paymentTransactionRef ?? "—"}</Row>}
            {!orderCode && reviewable && needsPayment && onReconcile && (
              <div className="sm:col-span-2">
                <p className="text-xs text-text-secondary">Đã chuyển khoản mà chưa thấy ghi nhận? Bấm Tự tìm thanh toán, hoặc nhập mã đơn payOS (gồm 10-16 chữ số, không phải mã giao dịch ngân hàng FT…). Hệ thống luôn hỏi payOS trước khi gắn.</p>
                <form
                  className="mt-2 flex flex-wrap items-center gap-2"
                  onSubmit={(e) => { e.preventDefault(); run(code.trim()) }}
                >
                  <input
                    aria-label="Mã đơn payOS cần đối soát"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    inputMode="numeric"
                    placeholder="Ví dụ 9007199069111584"
                    className="min-h-10 w-64 rounded-[10px] border border-border bg-white px-3 text-sm"
                  />
                  <Button type="submit" variant="secondary" disabled={checking || !code.trim()}>Đối soát payOS</Button>
                  <Button type="button" variant="ghost" disabled={checking} onClick={() => run("")}>Tự tìm thanh toán</Button>
                </form>
                {failure && <p role="alert" className="mt-2 text-sm text-state-danger">{failure}</p>}
              </div>
            )}
          </Section>

          {tenant.status === "Rejected" && tenant.rejectReason && (
            <Section title="Kết quả xét duyệt">
              <Row label="Lý do từ chối" wide>{tenant.rejectReason}</Row>
            </Section>
          )}
        </div>
      )}
    </Modal>
  )
}
