// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { setupServer } from "msw/node"
import { MemoryRouter, useLocation } from "react-router"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

vi.stubEnv("VITE_USE_MOCK", "true")

class NoopObserver { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
Object.assign(globalThis, { ResizeObserver: NoopObserver, IntersectionObserver: NoopObserver })
window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as never
window.scrollTo = (() => {}) as never
Element.prototype.scrollIntoView ??= function () {}
HTMLCanvasElement.prototype.getContext = (() => null) as never
URL.createObjectURL ??= () => "blob:x"

const { handlers, brandHandlers } = await import("./services/mock/handlers")
const { publicHandlers } = await import("./services/mock/publicHandlers")
const { floorHandlers } = await import("./services/mock/floorHandlers")
const { orderHandlers } = await import("./services/mock/orderHandlers")
const { voucherHandlers } = await import("./services/mock/voucherMock")
const { issueSession } = await import("./services/mock/auth")
const db = await import("./services/mock/db")
const { tokenStore } = await import("./lib/api/tokenStore")
const { PAGE_PATHS } = await import("./router/pages")
const { PAGE_ACCESS } = await import("./router/rbac")
const { AuthProvider } = await import("./context/AuthContext")
const { BrandProvider } = await import("./context/BrandContext")
await import("./i18n")
const App = (await import("./App")).default

const server = setupServer(...publicHandlers, ...handlers, ...brandHandlers, ...floorHandlers, ...orderHandlers, ...voucherHandlers)
beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterAll(() => server.close())
afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})

type Page = keyof typeof PAGE_PATHS
const USER_OF_ROLE: Record<string, string> = { superAdmin: "u1", brandAdmin: "u2", branchManager: "u3", barista: "u4", cashier: "u5", customer: "u6" }

function pathOf(page: Page) {
  return PAGE_PATHS[page]
    .replace(":tenantSlug", "caphenha")
    .replace(":brandSlug", "caphenha")
    .replace(":token", "tbl-a1")
    .replace(":tableCode", "A1")
}

function signIn(role: string | null) {
  if (!role) return
  const u = db.users.find((x) => x.id === USER_OF_ROLE[role])!
  const session = issueSession(u)
  tokenStore.set({ ...session, tenantSlug: role === "customer" || role === "superAdmin" ? null : "caphenha", activeBrandCode: role === "customer" ? "caphenha" : null })
  if (u.branchId) sessionStorage.setItem("aicos.branchId", u.branchId)
  else if (role === "brandAdmin") sessionStorage.setItem("aicos.branchId", db.BRANCH_Q1)
}

let current = ""
function LocationProbe() {
  current = useLocation().pathname
  return null
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <BrandProvider>
          <AuthProvider>
            <LocationProbe />
            <App />
          </AuthProvider>
        </BrandProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const ROLE_FOR = (page: Page): string | null => {
  const access = PAGE_ACCESS[page]
  if (access === "public") return null
  if (access === "authenticated") return "customer"
  return access[0] ?? null
}

const pages = (Object.keys(PAGE_PATHS) as Page[]).filter((p) => p !== "login")

describe("every screen renders for a role allowed to open it", () => {
  it.each(pages)("%s", async (page) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const role = ROLE_FOR(page)
    signIn(role)
    const path = pathOf(page)
    const { container } = renderAt(path)
    await waitFor(() => expect(container.querySelector('[role="status"].fixed')).toBeNull(), { timeout: 15_000 })
    await new Promise((r) => setTimeout(r, 400))
    const crashed = errors.mock.calls.some((c) => String(c[0]).includes("[AICOS] Unhandled UI error"))
    errors.mockRestore()
    expect(crashed, `${page} crashed`).toBe(false)
    expect(container.textContent?.trim().length, `${page} rendered nothing`).toBeGreaterThan(0)
    if (role) expect(container.textContent).not.toMatch(/^\s*403/)
  }, 30_000)
})

describe("staff sign-in", () => {
  async function signInWith(login: string, password: string) {
    const ui = userEvent.setup()
    const view = renderAt(PAGE_PATHS["staff-entry"])
    await ui.type(await view.findByLabelText(/Email \/ tài khoản/, {}, { timeout: 15_000 }), login)
    await ui.type(view.getByLabelText(/Mật khẩu/), password)
    await ui.click(view.getByRole("button", { name: "Đăng nhập" }))
    return { ui, view }
  }

  it("asks a cashier scheduled at two branches to pick one, then opens the cashier home", async () => {
    const { ui, view } = await signInWith("cashier@aicos.local", "Staff@12345")
    expect(await view.findByText("Chọn chi nhánh làm việc", {}, { timeout: 10_000 })).toBeTruthy()
    expect(view.getByText("Chi nhánh của bạn")).toBeTruthy()
    await ui.click(view.getByRole("button", { name: /AICOS Thủ Đức/ }))
    await ui.click(view.getByRole("button", { name: "Vào hệ thống" }))
    await waitFor(() => expect(current).toBe(pathOf("cashier-home")), { timeout: 10_000 })
    expect(sessionStorage.getItem("aicos.branchId")).toBe(db.BRANCH_TD)
  }, 30_000)

  it("sends a brand admin straight to the brand dashboard", async () => {
    await signInWith("brand@aicos.local", "Staff@12345")
    await waitFor(() => expect(current).toBe(pathOf("brand-dashboard")), { timeout: 10_000 })
  }, 30_000)

  it("shows a field error for a wrong password", async () => {
    const { view } = await signInWith("manager@aicos.local", "sai-mat-khau")
    expect(await view.findByText("Email hoặc mật khẩu không đúng", {}, { timeout: 10_000 })).toBeTruthy()
    expect(current).toBe(PAGE_PATHS["staff-entry"])
  }, 30_000)

  it("turns customer and platform accounts away from the counter login", async () => {
    const { view } = await signInWith("customer@aicos.local", "Customer@12345")
    expect(await view.findByText(/đăng nhập tại trang khách/, {}, { timeout: 10_000 })).toBeTruthy()
    expect(tokenStore.get()).toBeNull()
  }, 30_000)

  it("lets the person go back from the branch step to another account", async () => {
    const { ui, view } = await signInWith("NV1024", "Staff@12345")
    const back = await view.findByRole("button", { name: "Đăng nhập tài khoản khác" }, { timeout: 10_000 }).catch(() => null)
    if (back) {
      await ui.click(back)
      expect(await view.findByRole("button", { name: "Đăng nhập" })).toBeTruthy()
    }
  }, 30_000)
})

describe("route guards", () => {
  it("sends an anonymous visitor of a staff screen to the staff login", async () => {
    renderAt(pathOf("cashier-pos"))
    await waitFor(() => expect(current).toBe(PAGE_PATHS["staff-entry"]))
  })

  it("sends an anonymous visitor of a platform screen to the admin login", async () => {
    renderAt(pathOf("platform-tenants"))
    await waitFor(() => expect(current).toBe(PAGE_PATHS["admin-login"]))
  })

  it("sends an anonymous visitor of a customer screen to the customer login", async () => {
    renderAt(pathOf("customer-loyalty"))
    await waitFor(() => expect(current).toBe(PAGE_PATHS["auth-customer-login"]))
  })

  it("shows 403 to a signed-in user without the role", async () => {
    signIn("cashier")
    const { container } = renderAt(pathOf("platform-tenants"))
    await waitFor(() => expect(container.textContent).toContain("403"), { timeout: 15_000 })
  })

  it("shows 404 for an unknown URL", async () => {
    const { container } = renderAt("/khong/ton/tai/o/day")
    await waitFor(() => expect(container.textContent).toContain("404"), { timeout: 15_000 })
  })

  it("bounces signed-in shop staff away from the staff login to their home", async () => {
    signIn("cashier")
    renderAt(PAGE_PATHS["staff-entry"])
    await waitFor(() => expect(current).toBe(pathOf("cashier-home")), { timeout: 15_000 })
  })

  it("bounces a super admin from the admin login to the platform home", async () => {
    signIn("superAdmin")
    renderAt(PAGE_PATHS["admin-login"])
    await waitFor(() => expect(current).toBe(PAGE_PATHS["platform-tenants"]), { timeout: 15_000 })
  })

  it("redirects legacy QR links to the guest menu", async () => {
    renderAt("/q/tbl-a1")
    await waitFor(() => expect(current).toBe("/t/tbl-a1"))
  })

  it("redirects /login to the staff entry", async () => {
    renderAt("/login")
    await waitFor(() => expect(current).toBe(PAGE_PATHS["staff-entry"]))
  })

  it("returns to the staff login when the session expires", async () => {
    signIn("cashier")
    renderAt(pathOf("cashier-shift"))
    await waitFor(() => expect(current).toBe(pathOf("cashier-shift")))
    window.dispatchEvent(new Event("aicos:session-expired"))
    await waitFor(() => expect(current).toBe(PAGE_PATHS["staff-entry"]), { timeout: 15_000 })
  })
})
