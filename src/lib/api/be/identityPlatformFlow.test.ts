/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, http } from "../http"
import { tokenStore } from "../tokenStore"
import { beAuthApi, beBranchesApi, beUsersApi } from "./identity"
import { bePlatformApi, bePublicApi } from "./platform"

type Call = { method: string; path: string; body?: any; opts?: any }
let routes: Record<string, (c: Call) => unknown>
let calls: Call[]

beforeEach(() => {
  routes = {}
  calls = []
  localStorage.clear()
  sessionStorage.clear()
  const run = (method: string) => async (path: string, a?: any, b?: any) => {
    const call: Call = method === "GET" || method === "DELETE" ? { method, path, opts: a } : { method, path, body: a, opts: b }
    calls.push(call)
    const h = routes[`${method} ${path}`]
    if (!h) throw new ApiError(404, `no route ${method} ${path}`)
    return h(call)
  }
  for (const m of ["get", "post", "put", "patch", "delete"] as const) vi.spyOn(http, m).mockImplementation(run(m.toUpperCase()) as never)
})
afterEach(() => { vi.restoreAllMocks(); tokenStore.clear() })

const session = (over: Record<string, unknown> = {}) => ({
  accessToken: "a", accessTokenExpiresAtUtc: "2099", refreshToken: "r", refreshTokenExpiresAtUtc: "2099", user: { id: "u", role: "Cashier" }, ...over,
})

describe("beAuthApi", () => {
  it("stores the session and maps activeBrandCode onto tenantSlug", async () => {
    routes["POST /identity/auth/login"] = () => session({ activeBrandCode: "caphe" })
    const s = await beAuthApi.login("x", "y")
    expect(s.tenantSlug).toBe("caphe")
    expect(tokenStore.get()?.tenantSlug).toBe("caphe")
    expect(calls[0]!.opts).toEqual({ anonymous: true })
  })

  it("registering mails a code and starts no session", async () => {
    routes["POST /identity/auth/register"] = () => ({ email: "e", expiresInSeconds: 600, resendAfterSeconds: 60 })
    expect(await beAuthApi.register({} as never)).toEqual({ email: "e", expiresInSeconds: 600, resendAfterSeconds: 60 })
    expect(tokenStore.get()).toBeNull()
  })

  it("verifies, resends, picks a brand, signs in with google and activates a branch", async () => {
    routes["POST /identity/auth/register/verify"] = (c) => session({ tenantSlug: c.body.code })
    routes["POST /identity/auth/register/resend"] = () => ({ email: "e" })
    routes["POST /identity/auth/select-brand"] = (c) => session({ activeBrandCode: c.body.tenantCode, seen: c.body.refreshToken })
    routes["POST /identity/auth/google"] = () => session()
    routes["POST /identity/auth/active-branch"] = (c) => session({ tenantSlug: c.body.branchId })
    expect((await beAuthApi.verifyRegistration("e", "123")).tenantSlug).toBe("123")
    expect(await beAuthApi.resendRegistration("e")).toEqual({ email: "e" })
    const picked = await beAuthApi.selectBrand({ code: "nha" })
    expect(picked.tenantSlug).toBe("nha")
    expect((picked as any).seen).toBe("r")
    expect((await beAuthApi.loginWithGoogle("tok")).tenantSlug).toBeUndefined()
    expect((await beAuthApi.activateBranch("b9")).tenantSlug).toBe("b9")
  })

  it("logs out locally even when the server call fails", async () => {
    tokenStore.set(session() as never)
    routes["POST /identity/auth/logout"] = () => { throw new ApiError(500, "x") }
    await beAuthApi.logout()
    expect(tokenStore.get()).toBeNull()
    calls = []
    await beAuthApi.logout()
    expect(calls).toHaveLength(0)
  })

  it("calls the profile and password endpoints", async () => {
    routes["GET /identity/auth/me"] = () => ({ id: "me" })
    routes["PUT /identity/auth/me"] = (c) => c.body
    routes["POST /identity/auth/me/delete"] = () => undefined
    routes["POST /identity/auth/change-password"] = () => undefined
    routes["POST /identity/auth/forgot-password"] = () => undefined
    routes["POST /identity/auth/reset-password"] = (c) => c.body
    routes["POST /identity/auth/reset-password/verify"] = () => undefined
    routes["GET /identity/auth/my-branches"] = () => [{ id: "b1" }]
    expect(await beAuthApi.me()).toEqual({ id: "me" })
    expect(await beAuthApi.updateProfile({ fullName: "A", phone: null, username: null })).toMatchObject({ fullName: "A" })
    await beAuthApi.deleteMyData("p")
    await beAuthApi.changePassword({ currentPassword: "a", newPassword: "b", confirmNewPassword: "b" })
    expect(await beAuthApi.forgotPassword("e")).toEqual({ message: "ok" })
    expect(await beAuthApi.resetPassword({ token: "e@x", newPassword: "n", confirmNewPassword: "n" })).toEqual({ email: "e@x", code: "", newPassword: "n", confirmNewPassword: "n" })
    await beAuthApi.verifyResetCode("e", "1")
    expect(await beAuthApi.myBranches()).toEqual([{ id: "b1" }])
  })
})

describe("beBranchesApi", () => {
  const rows = [
    { id: "b1", name: "Quận 1", status: "Active" },
    { id: "b2", name: "Thủ Đức", status: "Inactive" },
  ]

  it("filters and pages a plain list, and passes a paged answer through", async () => {
    routes["GET /identity/branches"] = () => rows
    expect((await beBranchesApi.list({ search: "thủ" })).items.map((b) => b.id)).toEqual(["b2"])
    expect((await beBranchesApi.list({ status: "Active" as never })).totalCount).toBe(1)
    routes["GET /identity/branches"] = () => ({ items: rows, page: 1, pageSize: 20, totalCount: 2 })
    expect((await beBranchesApi.list()).totalCount).toBe(2)
  })

  it("lists active branches anonymously when signed out and for a given brand", async () => {
    routes["GET /identity/branches/active"] = () => ({ items: rows })
    expect(await beBranchesApi.listActive()).toHaveLength(2)
    expect(calls[0]!.opts.anonymous).toBe(true)
    tokenStore.set(session() as never)
    await beBranchesApi.listActive()
    expect(calls[1]!.opts.anonymous).toBe(false)
    await beBranchesApi.listActiveOf("nha")
    expect(calls[2]!.opts).toMatchObject({ anonymous: true, query: { tenantCode: "nha" } })
  })

  it("finds one branch or says it is missing", async () => {
    routes["GET /identity/branches"] = () => rows
    expect((await beBranchesApi.get("b2")).name).toBe("Thủ Đức")
    await expect(beBranchesApi.get("zz")).rejects.toThrow("Không tìm thấy chi nhánh")
  })

  it("adds seconds to opening hours on create and update", async () => {
    routes["POST /identity/branches"] = (c) => c.body
    routes["PUT /identity/branches/b1"] = (c) => c.body
    routes["PATCH /identity/branches/b1/status"] = (c) => c.body
    expect(await beBranchesApi.create({ name: "n", openingTime: "07:00", closingTime: "22:00:00" } as never)).toMatchObject({ openingTime: "07:00:00", closingTime: "22:00:00" })
    expect(await beBranchesApi.update("b1", { name: "n" } as never)).toMatchObject({ openingTime: undefined })
    expect(await beBranchesApi.changeStatus("b1", "Inactive" as never)).toEqual({ status: "Inactive" })
  })
})

describe("beUsersApi", () => {
  const users = [
    { id: "u1", fullName: "An", email: "an@x", role: "Cashier", status: "Active", branchId: "b1" },
    { id: "u2", fullName: "Bình", email: "binh@x", role: "Barista", status: "Locked", branchId: "b2" },
  ]

  it("filters a plain list by text, role, status and branch", async () => {
    routes["GET /identity/users"] = () => users
    expect((await beUsersApi.list({ search: "BINH" })).items.map((u) => u.id)).toEqual(["u2"])
    expect((await beUsersApi.list({ role: "Cashier" })).items).toHaveLength(1)
    expect((await beUsersApi.list({ status: "Locked" as never, branchId: "b2" })).items).toHaveLength(1)
    expect((await beUsersApi.list({ page: 2, pageSize: 1 })).items.map((u) => u.id)).toEqual(["u2"])
    routes["GET /identity/users"] = () => ({ items: users, page: 1, pageSize: 20, totalCount: 2 })
    expect((await beUsersApi.list()).totalCount).toBe(2)
  })

  it("gets, creates, updates, changes status and removes", async () => {
    routes["GET /identity/users"] = () => users
    routes["POST /identity/users"] = (c) => c.body
    routes["PUT /identity/users/u1"] = (c) => c.body
    routes["PATCH /identity/users/u1/status"] = (c) => c.body
    routes["DELETE /identity/users/u1"] = () => undefined
    expect((await beUsersApi.get("u1")).fullName).toBe("An")
    await expect(beUsersApi.get("zz")).rejects.toThrow("Không tìm thấy tài khoản")
    expect(await beUsersApi.create({ fullName: "C", password: "p" } as never)).toMatchObject({ fullName: "C" })
    expect(await beUsersApi.update("u1", { fullName: "D" } as never)).toMatchObject({ fullName: "D" })
    expect(await beUsersApi.changeStatus("u1", "Locked" as never)).toEqual({ status: "Locked" })
    await beUsersApi.remove("u1")
    expect(calls.at(-1)!.method).toBe("DELETE")
  })
})

describe("bePlatformApi", () => {
  const tenant = { id: "t1", name: "Nhà", code: "nha", planId: "p1", status: "Pending", activeBranches: 3, ownerName: "O", reviewNote: "r" }

  it("maps tenants and their lifecycle actions", async () => {
    routes["GET /identity/tenants"] = () => ({ items: [tenant] })
    routes["POST /identity/tenants"] = (c) => ({ ...tenant, code: c.body.code, ownerEmail: c.body.firstAdmin.email, pw: c.body.firstAdmin.password })
    routes["PATCH /identity/tenants/t1/status"] = (c) => ({ ...tenant, status: c.body.status })
    routes["POST /identity/tenants/t1/approve"] = () => ({ ...tenant, status: "Active" })
    routes["POST /identity/tenants/t1/reject"] = (c) => ({ ...tenant, status: "Rejected", reviewNote: c.body.reason })
    routes["DELETE /identity/tenants/t1"] = () => undefined
    const [t] = await bePlatformApi.tenants()
    expect(t).toMatchObject({ slug: "nha", branchCount: 3, applicantName: "O", rejectReason: "r", logoUrl: undefined })
    const created = await bePlatformApi.createTenant({ name: "N", slug: "moi", planId: "p1", adminName: "A", adminEmail: "a@x" } as never)
    expect(created).toMatchObject({ slug: "moi", applicantEmail: "a@x" })
    expect(String((calls.at(-1)!.body as any).firstAdmin.password).length).toBeGreaterThan(5)
    expect((await bePlatformApi.setTenantStatus("t1", "Suspended" as never)).status).toBe("Suspended")
    expect((await bePlatformApi.approveTenant("t1")).status).toBe("Active")
    expect((await bePlatformApi.rejectTenant("t1", "thiếu")).rejectReason).toBe("thiếu")
    await bePlatformApi.deleteTenant("t1", "  lý do ")
    expect(calls.at(-1)!.opts.query).toEqual({ reason: "lý do" })
    await bePlatformApi.deleteTenant("t1", " ")
    expect(calls.at(-1)!.opts.query).toEqual({})
  })

  it("maps plans both ways", async () => {
    const plan = { id: "p1", name: "Pro", fee: 500_000, billingPeriod: "Yearly", maxBranches: 5, maxStaffAccounts: 50, maxTablesPerBranch: 30, isActive: false, subscribers: 2 }
    routes["GET /identity/subscription-plans"] = () => [plan]
    routes["POST /identity/subscription-plans"] = (c) => ({ id: "p2", ...c.body })
    routes["PUT /identity/subscription-plans/p1"] = (c) => ({ id: "p1", ...c.body })
    routes["PATCH /identity/subscription-plans/p1/status"] = (c) => ({ ...plan, isActive: c.body.isActive })
    routes["DELETE /identity/subscription-plans/p1"] = () => undefined
    expect((await bePlatformApi.plans())[0]).toMatchObject({ monthlyFee: 500_000, billingCycle: "Yearly", maxUsers: 50, isActive: false })
    const input = { name: "Lite", monthlyFee: 1, billingCycle: "Monthly", maxBranches: 0, maxUsers: 0, maxTablesPerBranch: 0 } as never
    const created = await bePlatformApi.createPlan(input)
    expect(calls.at(-1)!.body).toMatchObject({ tier: "Lite", maxBranches: null, description: null })
    expect(created.isActive).toBeUndefined()
    await bePlatformApi.updatePlan("p1", input)
    expect((await bePlatformApi.setPlanActive("p1", true)).isActive).toBe(true)
    await bePlatformApi.deletePlan("p1")
  })

  it("maps subscription health and changes a subscription", async () => {
    const subs = [
      { tenantId: "t1", tenantName: "A", planId: "p1", tenantStatus: "Active", health: "Overdue", paymentStatus: "Unpaid", daysUntilRenewal: -4, outstanding: 9 },
      { tenantId: "t2", tenantStatus: "Suspended", paymentStatus: "Paid", daysUntilRenewal: 10 },
      { id: "t3", health: "Healthy" },
    ]
    routes["GET /identity/subscriptions"] = () => ({ items: subs })
    routes["POST /identity/tenants/t1/subscription"] = () => ({})
    routes["PATCH /identity/tenants/t1/status"] = () => ({})
    routes["POST /identity/tenants/t1/subscription/payments"] = (c) => c.body
    const list = await bePlatformApi.subscriptions()
    expect(list.map((s) => s.status)).toEqual(["PastDue", "Suspended", "Active"])
    expect(list[0]).toMatchObject({ overdueDays: 4, paymentStatus: "Unpaid", outstanding: 9 })
    expect(list[1]).toMatchObject({ overdueDays: 0, paymentStatus: "Paid" })
    expect(list[2]!.id).toBe("t3")
    expect((await bePlatformApi.changeSubscription("t1", { planId: "p2", suspend: true })).id).toBe("t1")
    await expect(bePlatformApi.changeSubscription("zz", {})).rejects.toThrow()
    await bePlatformApi.recordPayment("t1", { amount: 5, method: "Cash", reference: "  " } as never)
    expect(calls.at(-1)!.body).toEqual({ amount: 5, method: "Cash", reference: null })
  })

  it("maps payment providers", async () => {
    const p = { id: "v1", code: "VNPAY", displayName: "", mode: "Sandbox", isEnabled: true, hasApiKey: true, apiKeyHint: "…12" }
    routes["GET /payments/providers"] = () => [p, { ...p, id: "v2", mode: "Mock", displayName: "Thử" }]
    routes["POST /payments/providers"] = (c) => ({ id: "v3", ...c.body, mode: c.body.mode })
    routes["PUT /payments/providers/v1"] = (c) => ({ id: "v1", ...c.body })
    routes["PATCH /payments/providers/v1/status"] = (c) => ({ ...p, isEnabled: c.body.isEnabled })
    const [a, b] = await bePlatformApi.providers()
    expect(a).toMatchObject({ name: "VNPAY", mode: "sandbox", enabled: true, apiKeyHint: "…12" })
    expect(b).toMatchObject({ name: "Thử", mode: "mock" })
    const input = { displayName: " Momo ", mode: "sandbox", merchantId: " ", callbackUrl: "https://cb ", apiKey: "k", secretKey: "" } as never
    await bePlatformApi.createProvider("MOMO", input)
    expect(calls.at(-1)!.body).toEqual({ code: "MOMO", displayName: "Momo", mode: "Sandbox", merchantId: null, callbackUrl: "https://cb", apiKey: "k", secretKey: null })
    await bePlatformApi.updateProvider("v1", { ...(input as object), mode: "mock" } as never)
    expect(calls.at(-1)!.body.mode).toBe("Mock")
    expect((await bePlatformApi.setProviderEnabled("v1", false)).enabled).toBe(false)
  })

  it("reads health in each shape the backend sends", async () => {
    routes["GET /platform/health"] = () => [{ name: "db", status: "Up", latencyMs: 3.6, checkedAtUtc: "t" }, { service: "ai", status: "healthy", responseTimeMs: 1 }, { name: "x", status: "bad" }]
    const list = await bePlatformApi.health()
    expect(list.map((h) => h.status)).toEqual(["Up", "Up", "Down"])
    expect(list[0]).toMatchObject({ latencyMs: 4, checkedAtUtc: "t" })
    expect(list[1]!.name).toBe("ai")
    routes["GET /platform/health"] = () => ({ checkedAtUtc: "now", services: [{ name: "q", status: "Degraded" }] })
    expect(await bePlatformApi.health()).toEqual([{ name: "q", status: "Degraded", latencyMs: 0, checkedAtUtc: "now" }])
    routes["GET /platform/health"] = () => ({ checks: [{ name: "c", status: "Down" }] })
    expect((await bePlatformApi.health())[0]!.status).toBe("Down")
  })

  it("reads revenue, the revenue report, leads and the audit log", async () => {
    routes["GET /identity/platform/revenue"] = () => ({ total: 10, byMonth: [{ month: "2026-01", amount: 10 }], byPlan: [{ planName: "Pro", amount: 10, payments: 1 }] })
    routes["GET /identity/contact-messages"] = () => ({ items: [{ id: "m1", fullName: "K", email: "k@x", message: "hi", status: "Handled" }, { id: "m2", status: "New" }] })
    routes["POST /identity/contact-messages/m1/handled"] = (c) => ({ id: "m1", status: "Handled", note: c.body.note })
    routes["GET /identity/audit-logs"] = () => [{ id: "a1", occurredAtUtc: "t", actorEmail: "e", action: "x", entityType: "Tenant" }]
    expect(await bePlatformApi.revenue()).toEqual([{ month: "2026-01", revenue: 10 }])
    const report = await bePlatformApi.revenueReport("2026-01", "2026-02")
    expect(report.byPlan[0]).toEqual({ planName: "Pro", amount: 10, payments: 1 })
    expect(calls.at(-1)!.opts.query).toEqual({ from: "2026-01-01T00:00:00Z", to: "2026-02-28T23:59:59.999Z" })
    const leads = await bePlatformApi.leads()
    expect(leads.map((l) => l.status)).toEqual(["Handled", "New"])
    expect((await bePlatformApi.handleLead("m1", " ")).note).toBeUndefined()
    expect(calls.at(-1)!.body).toEqual({ note: null })
    expect(await bePlatformApi.audit()).toEqual([{ id: "a1", at: "t", actor: "e", action: "x", target: "Tenant" }])
  })
})

describe("bePublicApi", () => {
  it("reads public plans and brands, sends contact and brand sign-ups", async () => {
    routes["GET /identity/public/subscription-plans"] = () => [{ id: "p1", name: "Free" }]
    routes["GET /identity/public/brands/c%20h"] = () => ({ name: "CH", code: "c h", primaryColor: "#fff" })
    routes["GET /identity/public/brands"] = () => ({ items: [{ id: "b", code: "ch", name: "CH", coverImageUrl: "img", branchCount: 2 }] })
    routes["POST /identity/public/contact"] = (c) => c.body
    routes["POST /identity/auth/register-brand"] = () => ({ code: "ch", message: "ok" })
    expect((await bePublicApi.plans())[0]!.name).toBe("Free")
    expect(await bePublicApi.brand("c h")).toEqual({ name: "CH", slug: "c h", status: "Active", logoUrl: undefined, brandColor: "#fff" })
    expect((await bePublicApi.brands())[0]).toMatchObject({ slug: "ch", coverUrl: "img", branchCount: 2 })
    expect(await bePublicApi.contact({ name: "A", email: "a@x", phone: "", topic: "demo", message: "m" })).toEqual({ received: true })
    expect(calls.at(-1)!.body).toMatchObject({ subject: "Xem demo", phone: null })
    routes["POST /identity/auth/register-brand/payment"] = () => ({ message: "ok" })
    routes["POST /identity/auth/register-brand/code"] = () => ({ email: "a@x", expiresInSeconds: 600, resendAfterSeconds: 60 })
    expect(await bePublicApi.registerBrand({ phone: "", payLater: true } as never)).toEqual({ id: "", code: "ch", message: "ok" })
    expect(calls.at(-1)!.body).toMatchObject({ payLater: true })
    expect(await bePublicApi.sendBrandRegistrationCode({ email: "a@x", ownerFullName: "A", brandCode: "ca-phe" })).toEqual({ email: "a@x", expiresInSeconds: 600, resendAfterSeconds: 60 })
    await bePublicApi.attachBrandPayment({ registrationId: "r1", email: "a@x", paymentReference: "9007" })
    expect(calls.at(-1)!.body).toEqual({ tenantId: "r1", email: "a@x", paymentReference: "9007" })
    expect(await bePublicApi.qrBrand("tok")).toEqual({ token: "tok", tenantSlug: "", brandName: "", branchId: "" })
  })

  it("creates a plan payment link and reads whether it was paid", async () => {
    routes["POST /payments/plan-payments"] = () => ({ reference: "9007199254000001", amount: 490000, checkoutUrl: "https://pay.payos.vn/web/x", qrPayload: "", expiresAtUtc: "2099-01-01T00:00:00Z" })
    routes["GET /payments/plan-payments/9007199254000001"] = () => ({ reference: "9007199254000001", status: "paid", amount: 490000 })
    expect(await bePublicApi.createPlanPayment("p1")).toEqual({
      reference: "9007199254000001", amount: 490000, checkoutUrl: "https://pay.payos.vn/web/x", qrPayload: undefined, expiresAtUtc: "2099-01-01T00:00:00Z",
    })
    expect(calls.at(-1)!.body).toEqual({ planId: "p1" })
    expect(calls.at(-1)!.opts).toEqual({ anonymous: true })
    expect(await bePublicApi.planPaymentStatus("9007199254000001", "p1")).toEqual({ reference: "9007199254000001", status: "paid", amount: 490000 })
    expect(calls.at(-1)!.opts).toEqual({ query: { planId: "p1" }, anonymous: true })
  })

  it("reads any status it does not know as still pending", async () => {
    routes["GET /payments/plan-payments/1"] = () => ({ status: "weird", amount: 1 })
    expect((await bePublicApi.planPaymentStatus("1", "p1")).status).toBe("pending")
  })
})
