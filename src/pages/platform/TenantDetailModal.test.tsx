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

function open(t: Tenant | null, handlers: Partial<{ onClose: () => void; onApprove: (t: Tenant) => void; onReject: (t: Tenant) => void }> = {}) {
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
