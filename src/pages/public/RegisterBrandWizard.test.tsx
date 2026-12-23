// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../../lib/api/http"
import { publicApi, type Plan } from "../../lib/api/platform"
import RegisterBrandWizard from "./RegisterBrandWizard"

// The site header needs the sign-in context, which is not what this test is about.
vi.mock("../../components/PublicChrome", () => ({ PublicPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }))

const plan = (over: Partial<Plan>): Plan => ({ id: "p1", name: "Gói Quán", monthlyFee: 490_000, billingCycle: "Monthly", maxBranches: 1, maxUsers: 10, ...over })
const paymentLink = { reference: "9007199254000001", amount: 490_000, checkoutUrl: "https://pay.payos.vn/web/x", qrPayload: "00020101", expiresAtUtc: "2099-01-01T00:00:00Z" }

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RegisterBrandWizard navigate={vi.fn()} onConsult={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Tên thương hiệu / quán"), "Cà Phê Sài Gòn")
  await user.type(screen.getByLabelText("Họ tên chủ quán"), "Nguyễn Văn Chủ")
  await user.type(screen.getByLabelText("Số điện thoại"), "0901234567")
  await user.type(screen.getByLabelText("Email đăng nhập"), "chu@cafe.vn")
  await user.type(screen.getByLabelText("Mật khẩu"), "Matkhau123")
  await user.type(screen.getByLabelText("Nhập lại mật khẩu"), "Matkhau123")
}

async function verifyEmail(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole("button", { name: "Gửi mã xác thực" }))
  await user.type(await screen.findByLabelText("Mã xác thực"), "123456")
  await user.click(screen.getByRole("button", { name: label }))
}

beforeEach(() => {
  sessionStorage.clear()
  window.scrollTo = vi.fn()
  vi.spyOn(publicApi, "sendBrandRegistrationCode").mockResolvedValue({ email: "chu@cafe.vn", expiresInSeconds: 600, resendAfterSeconds: 60 })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe("RegisterBrandWizard", () => {
  it("saves the registration before payOS, then attaches the payment once it arrived", async () => {
    vi.spyOn(publicApi, "plans").mockResolvedValue([plan({})])
    const create = vi.spyOn(publicApi, "createPlanPayment").mockResolvedValue(paymentLink)
    vi.spyOn(publicApi, "planPaymentStatus").mockResolvedValue({ reference: paymentLink.reference, status: "paid", amount: 490_000 })
    const register = vi.spyOn(publicApi, "registerBrand").mockResolvedValue({ id: "reg-1", code: "ca-phe-sai-gon", message: "ok" })
    const attach = vi.spyOn(publicApi, "attachBrandPayment").mockResolvedValue(undefined)
    const tab = { closed: false, location: { href: "" }, close: vi.fn() }
    const openTab = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: /Gói Quán/ }))
    expect(screen.getByLabelText<HTMLInputElement>("Mã thương hiệu").value).toBe("")
    await fillForm(user)
    expect(screen.getByLabelText<HTMLInputElement>("Mã thương hiệu").value).toBe("ca-phe-sai-gon")
    await verifyEmail(user, "Xác nhận và thanh toán")

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0]![0]).toMatchObject({ planId: "p1", payLater: true, code: "ca-phe-sai-gon", email: "chu@cafe.vn", password: "Matkhau123", confirmPassword: "Matkhau123", verificationCode: "123456" })
    expect(register.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]!)   // saved before the payment link exists
    await waitFor(() => expect(create).toHaveBeenCalledWith("p1"))
    expect(openTab).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(tab.location.href).toBe("https://pay.payos.vn/web/x"))
    await waitFor(() => expect(attach).toHaveBeenCalledWith({ registrationId: "reg-1", email: "chu@cafe.vn", paymentReference: "9007199254000001" }))
    expect(await screen.findByText("Đã nhận đăng ký")).toBeTruthy()
    expect(sessionStorage.getItem("aicos.planPayment")).toBeNull()
  })

  it("keeps the saved registration without a payment while the transfer has not arrived", async () => {
    vi.spyOn(publicApi, "plans").mockResolvedValue([plan({})])
    vi.spyOn(publicApi, "createPlanPayment").mockResolvedValue(paymentLink)
    vi.spyOn(publicApi, "planPaymentStatus").mockResolvedValue({ reference: paymentLink.reference, status: "pending", amount: 490_000 })
    const register = vi.spyOn(publicApi, "registerBrand").mockResolvedValue({ id: "reg-2", code: "x", message: "ok" })
    const attach = vi.spyOn(publicApi, "attachBrandPayment").mockResolvedValue(undefined)
    vi.spyOn(window, "open").mockReturnValue({ closed: false, location: { href: "" }, close: vi.fn() } as unknown as Window)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: /Gói Quán/ }))
    await fillForm(user)
    await verifyEmail(user, "Xác nhận và thanh toán")

    expect(await screen.findByText(/Đang chờ tiền về/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Mở trang thanh toán payOS" }).getAttribute("href")).toBe("https://pay.payos.vn/web/x")
    expect(register).toHaveBeenCalledTimes(1)
    expect(attach).not.toHaveBeenCalled()
  })

  it("keeps checking the payment while this tab is in the background, so the money is attached even if the payer stays on the payOS tab", async () => {
    vi.spyOn(publicApi, "plans").mockResolvedValue([plan({})])
    vi.spyOn(publicApi, "createPlanPayment").mockResolvedValue(paymentLink)
    const status = vi.spyOn(publicApi, "planPaymentStatus")
      .mockResolvedValueOnce({ reference: paymentLink.reference, status: "pending", amount: 490_000 })
      .mockResolvedValue({ reference: paymentLink.reference, status: "paid", amount: 490_000 })
    vi.spyOn(publicApi, "registerBrand").mockResolvedValue({ id: "reg-3", code: "x", message: "ok" })
    const attach = vi.spyOn(publicApi, "attachBrandPayment").mockResolvedValue(undefined)
    vi.spyOn(window, "open").mockReturnValue({ closed: false, location: { href: "" }, close: vi.fn() } as unknown as Window)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: /Gói Quán/ }))
    await fillForm(user)
    await verifyEmail(user, "Xác nhận và thanh toán")
    expect(await screen.findByText(/Đang chờ tiền về/)).toBeTruthy()
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
    document.dispatchEvent(new Event("visibilitychange"))

    try {
      await waitFor(() => expect(attach).toHaveBeenCalledWith({ registrationId: "reg-3", email: "chu@cafe.vn", paymentReference: paymentLink.reference }), { timeout: 8000 })
      expect(status.mock.calls.length).toBeGreaterThan(1)
    } finally {
      Reflect.deleteProperty(document, "visibilityState")
      document.dispatchEvent(new Event("visibilitychange"))
    }
  }, 15000)

  it("tells the server which payOS order belongs to the saved registration as soon as the link exists", async () => {
    vi.spyOn(publicApi, "plans").mockResolvedValue([plan({})])
    vi.spyOn(publicApi, "createPlanPayment").mockResolvedValue(paymentLink)
    vi.spyOn(publicApi, "planPaymentStatus").mockResolvedValue({ reference: paymentLink.reference, status: "pending", amount: 490_000 })
    vi.spyOn(publicApi, "registerBrand").mockResolvedValue({ id: "reg-4", code: "x", message: "ok" })
    const note = vi.spyOn(publicApi, "notePaymentLink").mockResolvedValue(undefined)
    vi.spyOn(window, "open").mockReturnValue({ closed: false, location: { href: "" }, close: vi.fn() } as unknown as Window)
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: /Gói Quán/ }))
    await fillForm(user)
    await verifyEmail(user, "Xác nhận và thanh toán")

    await waitFor(() => expect(note).toHaveBeenCalledWith({ registrationId: "reg-4", email: "chu@cafe.vn", paymentReference: paymentLink.reference }))
    expect(note).toHaveBeenCalledTimes(1)
  })

  it("registers a free plan straight away, without a payment link", async () => {
    vi.spyOn(publicApi, "plans").mockResolvedValue([plan({ id: "free", name: "Gói Thử", monthlyFee: 0 })])
    const create = vi.spyOn(publicApi, "createPlanPayment")
    const register = vi.spyOn(publicApi, "registerBrand").mockResolvedValue({ id: "reg-3", code: "x", message: "ok" })
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: /Gói Thử/ }))
    await fillForm(user)
    await verifyEmail(user, "Xác nhận và gửi đăng ký")

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0]![0].paymentReference).toBeUndefined()
    expect(create).not.toHaveBeenCalled()
  })

  it("shows a taken brand code next to the field before any code is mailed", async () => {
    vi.spyOn(publicApi, "plans").mockResolvedValue([plan({})])
    vi.spyOn(publicApi, "sendBrandRegistrationCode").mockRejectedValue(new ApiError(409, "Mã thương hiệu 'ca-phe-sai-gon' đã được sử dụng.", "tenant.duplicate_code"))
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: /Gói Quán/ }))
    await fillForm(user)
    await user.click(screen.getByRole("button", { name: "Gửi mã xác thực" }))

    expect(await screen.findByText("Mã thương hiệu 'ca-phe-sai-gon' đã được sử dụng.")).toBeTruthy()
    expect(screen.queryByLabelText("Mã xác thực")).toBeNull()
  })
})
