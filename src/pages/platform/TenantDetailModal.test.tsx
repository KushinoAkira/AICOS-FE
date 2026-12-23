// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Plan, Tenant } from "../../lib/api/platform"
import { TenantDetailModal, payosOrderCode } from "./TenantDetailModal"

afterEach(cleanup)

const plan: Plan = { id: "p1", name: "Gói Quán", monthlyFee: 490_000, billingCycle: "Monthly", maxBranches: 1, maxUsers: 10 }
const tenant = (over: Partial<Tenant> = {}): Tenant => ({
  id: "t1", name: "Cà Phê Sài Gòn", slug: "ca-phe-sai-gon", planId: "", status: "Pending", branchCount: 0, createdAtUtc: "2026-12-22T08:30:00Z",
  applicantName: "Nguyễn Văn Chủ", applicantEmail: "chu@example.com", applicantPhone: "0912345678", requestedPlanId: "p1", paymentClaimReference: "payos:9007199254000001", ...over,
})

function open(t: Tenant | null, handlers: Partial<{ onClose: () => void; onApprove: (t: Tenant) => void; onReject: (t: Tenant) => void; onReconcile: (t: Tenant, code: string) => Promise<unknown> }> = {}) {
  const props = { onClose: vi.fn(), onApprove: vi.fn(), onReject: vi.fn(), ...handlers }
  render(<TenantDetailModal tenant={t} plans={[plan]} {...props} />)
  return props
}

describe("TenantDetailModal", () => {
  it("renders nothing without a tenant", () => {
    open(null)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("shows brand, owner, plan and the payOS payment of a pending brand", () => {
    open(tenant())
    expect(screen.getByRole("dialog", { name: "Chi tiết thương hiệu" })).toBeTruthy()
    expect(screen.getAllByText("Cà Phê Sài Gòn").length).toBeGreaterThan(0)
    expect(screen.getByText("chu@example.com")).toBeTruthy()
    expect(screen.getByText("Gói Quán")).toBeTruthy()
    expect(screen.getByText(/490\.000 ₫ \/ tháng/)).toBeTruthy()
    expect(screen.getByText("Đã thanh toán")).toBeTruthy()
    expect(screen.getByText("9007199254000001")).toBeTruthy()
  })

  it("shows what payOS reported: the transaction time, the money received and the transaction code, or a dash when unknown", () => {
    const { unmount } = render(<TenantDetailModal tenant={tenant({ paymentPaidAtUtc: "2026-12-23T15:05:40Z", paymentReceivedAmount: 490_000, paymentTransactionRef: "FT2612" })} plans={[plan]} onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} />)
    expect(screen.getByText("Thời điểm thanh toán")).toBeTruthy()
    expect(screen.getByText(/^490\.000 ₫$/)).toBeTruthy()
    expect(screen.getByText("FT2612")).toBeTruthy()
    unmount()
    open(tenant())
    expect(screen.getAllByText("—")).toHaveLength(3)
  })

  it("lets the platform owner reconcile a missing payment by order code and shows the reason when payOS does not confirm it", async () => {
    const reconcile = vi.fn().mockRejectedValueOnce(new Error("Phí gói chưa về.")).mockResolvedValue({})
    render(<TenantDetailModal tenant={tenant({ paymentClaimReference: undefined })} plans={[plan]} onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onReconcile={reconcile} />)
    const user = userEvent.setup()
    const button = screen.getByRole("button", { name: "Đối soát payOS" }) as HTMLButtonElement
    expect(button.disabled).toBe(true)

    await user.type(screen.getByLabelText("Mã đơn payOS cần đối soát"), " 9007199069111584 ")
    await user.click(button)
    expect((await screen.findByRole("alert")).textContent).toBe("Phí gói chưa về.")
    expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }), "9007199069111584")

    await user.click(button)
    expect(reconcile).toHaveBeenCalledTimes(2)
  })

  it("finds the payment by itself with one click, without typing a code", async () => {
    const reconcile = vi.fn().mockResolvedValue({})
    render(<TenantDetailModal tenant={tenant({ paymentClaimReference: undefined })} plans={[plan]} onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onReconcile={reconcile} />)

    await userEvent.setup().click(screen.getByRole("button", { name: "Tự tìm thanh toán" }))

    expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }), "")
  })

  it("never fails silently: an error without a message still shows a Vietnamese reason", async () => {
    render(<TenantDetailModal tenant={tenant({ paymentClaimReference: undefined })} plans={[plan]} onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onReconcile={vi.fn().mockRejectedValue(new Error(""))} />)

    await userEvent.setup().click(screen.getByRole("button", { name: "Tự tìm thanh toán" }))

    expect((await screen.findByRole("alert")).textContent).toBe("Chưa đối soát được, hãy thử lại.")
  })

  it("offers no reconcile form once the payment is linked", () => {
    render(<TenantDetailModal tenant={tenant()} plans={[plan]} onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onReconcile={vi.fn()} />)
    expect(screen.queryByRole("button", { name: "Đối soát payOS" })).toBeNull()
  })

  it("marks the payment as missing when there is no payOS reference", () => {
    open(tenant({ paymentClaimReference: undefined }))
    expect(screen.getByText("Chưa thanh toán")).toBeTruthy()
    expect(screen.queryByText("Đã thanh toán")).toBeNull()
  })

  it("lets the admin approve or reject a pending brand and close the dialog", async () => {
    const user = userEvent.setup()
    const t = tenant()
    const h = open(t)
    await user.click(screen.getByRole("button", { name: "Duyệt" }))
    await user.click(screen.getByRole("button", { name: "Từ chối" }))
    await user.click(screen.getAllByRole("button", { name: "Đóng" }).at(-1)!)
    expect(h.onApprove).toHaveBeenCalledWith(t)
    expect(h.onReject).toHaveBeenCalledWith(t)
    expect(h.onClose).toHaveBeenCalled()
  })

  it("hides approve and reject once the brand is no longer pending", () => {
    open(tenant({ status: "AwaitingPayment" }))
    expect(screen.queryByRole("button", { name: "Duyệt" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Từ chối" })).toBeNull()
  })

  it("reads the order code from a payOS reference only", () => {
    expect(payosOrderCode("payos:123")).toBe("123")
    expect(payosOrderCode("CK-1")).toBeNull()
    expect(payosOrderCode(undefined)).toBeNull()
  })
})
