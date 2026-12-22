/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
import { setupServer } from "msw/node"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { issueSession } from "./auth"
import * as bdb from "./brandDb"
import * as db from "./db"
import { brandHandlers, handlers } from "./handlers"
import { publicHandlers } from "./publicHandlers"

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k) },
    setItem: (k, v) => { m.set(k, String(v)) },
  }
}
globalThis.sessionStorage ??= memoryStorage()
globalThis.localStorage ??= memoryStorage()

const server = setupServer(...publicHandlers, ...handlers, ...brandHandlers)
beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())

const BASE = "http://mock.test/api/v1"
type Opts = { as?: string; tenant?: string; branch?: string; body?: unknown }

function tokenOf(id: string) {
  const u = db.users.find((x) => x.id === id)!
  return issueSession(u).accessToken
}

async function call(method: string, path: string, o: Opts = {}) {
  const headers: Record<string, string> = { Accept: "application/json" }
  if (o.as) headers.Authorization = `Bearer ${tokenOf(o.as)}`
  if (o.tenant) headers["X-Tenant"] = o.tenant
  if (o.branch) headers["X-Branch"] = o.branch
  if (o.body !== undefined) headers["Content-Type"] = "application/json"
  const res = await fetch(`${BASE}${path}`, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) })
  const text = await res.text()
  let json: any
  try { json = text ? JSON.parse(text) : null } catch { json = text }
  return { status: res.status, json }
}

const ADMIN = "u1", BRAND = "u2", MANAGER = "u3", BARISTA = "u4", CASHIER = "u5", CUSTOMER = "u6"

describe("mock auth handlers", () => {
  it("logs in a tenant staff member by path slug", async () => {
    const r = await call("POST", "/caphenha/auth/login", { body: { login: "cashier@aicos.local", password: "Staff@12345" } })
    expect(r.status).toBe(200)
    expect(r.json.user.email).toBe("cashier@aicos.local")
    expect(r.json.accessToken).toBeTruthy()
  })

  it("rejects platform admin on the tenant path and customers on the tenant path", async () => {
    expect((await call("POST", "/caphenha/auth/login", { body: { login: "brand@aicos.local", password: "wrong" } })).status).toBe(401)
    const r = await call("POST", "/caphenha/auth/login", { body: { login: "admin@aicos.local", password: "Admin@12345" } })
    expect(r.status).toBe(401)
    expect(r.json.code).toBe("invalid_credentials")
  })

  it("rejects an invalid slug and an unknown tenant with the generic failure", async () => {
    expect((await call("POST", "/highlanddemo/auth/login", { body: { login: "x@y.z", password: "p" } })).status).toBe(401)
    expect((await call("POST", "/nope-tenant/auth/login", { body: { login: "x@y.z", password: "p" } })).json.code).toBe("invalid_credentials")
  })

  it("admin login accepts only platform admins", async () => {
    expect((await call("POST", "/admin/auth/login", { body: { login: "admin@aicos.local", password: "Admin@12345" } })).status).toBe(200)
    expect((await call("POST", "/admin/auth/login", { body: { login: "brand@aicos.local", password: "Staff@12345" } })).status).toBe(401)
  })

  it("legacy login resolves customers, POS codes and staff emails without a tenant", async () => {
    expect((await call("POST", "/identity/auth/login", { body: { login: "customer@aicos.local", password: "Customer@12345" } })).json.user.role).toBe("Customer")
    expect((await call("POST", "/identity/auth/login", { tenant: "caphenha", body: { login: "khach@demo.local", password: "Khach@12345" } })).json.user.role).toBe("Customer")
    expect((await call("POST", "/identity/auth/login", { body: { login: "manager@aicos.local", password: "Staff@12345" } })).json.user.id).toBe("u3")
    expect((await call("POST", "/identity/auth/login", { body: { login: "nobody", password: "x" } })).status).toBe(401)
  })

  it("locks an account after five failed attempts", async () => {
    let last = 0
    for (let i = 0; i < 5; i++) last = (await call("POST", "/caphenha/auth/login", { body: { login: "warehouse@aicos.local", password: "bad" } })).status
    expect(last).toBe(423)
    const locked = await call("POST", "/caphenha/auth/login", { body: { login: "warehouse@aicos.local", password: "Staff@12345" } })
    expect(locked.status).toBe(423)
    expect(locked.json.retryAfterSeconds).toBeGreaterThan(0)
    const unlock = await call("PATCH", "/identity/users/u4/status", { as: BRAND, body: { status: "Active" } })
    expect(unlock.status).toBe(200)
    expect((await call("POST", "/caphenha/auth/login", { body: { login: "warehouse@aicos.local", password: "Staff@12345" } })).status).toBe(200)
  })

  it("logout, change password and google sign-in", async () => {
    expect((await call("POST", "/identity/auth/logout", { as: CASHIER })).status).toBe(204)
    expect((await call("POST", "/identity/auth/change-password", { as: CASHIER, body: {} })).status).toBe(204)
    expect((await call("POST", "/identity/auth/change-password", { body: {} })).status).toBe(401)
    expect((await call("POST", "/identity/auth/google", { body: {} })).json.code).toBe("auth.google_not_configured")
  })

  it("forgot then reset password, rejecting short or expired tokens", async () => {
    const f = await call("POST", "/identity/auth/forgot-password", { body: { email: "khach@demo.local" } })
    expect(f.status).toBe(200)
    expect((await call("POST", "/identity/auth/reset-password", { body: { token: "expired-1", newPassword: "12345678" } })).status).toBe(410)
    if (f.json.devToken) {
      expect((await call("POST", "/identity/auth/reset-password", { body: { token: f.json.devToken, newPassword: "short" } })).status).toBe(422)
      expect((await call("POST", "/identity/auth/reset-password", { body: { token: f.json.devToken, newPassword: "Khach@12345" } })).status).toBe(200)
    }
  })

  it("registers a customer, rejecting duplicates and short passwords", async () => {
    expect((await call("POST", "/identity/auth/register", { body: { fullName: "A", email: "new1@x.vn", password: "short" } })).status).toBe(422)
    const r = await call("POST", "/identity/auth/register", { body: { fullName: "A", email: "New1@x.vn", password: "Passw0rd!" } })
    expect(r.status).toBe(202)
    expect(r.json.email).toBe("new1@x.vn")
    expect((await call("POST", "/identity/auth/register", { body: { fullName: "A", email: db.users[0]!.email, password: "Passw0rd!" } })).status).toBe(409)
    expect((await call("POST", "/identity/auth/register/verify", { body: { email: "zz@x.vn", code: "000000" } })).status).toBe(422)
    expect((await call("POST", "/identity/auth/register/resend", { body: { email: " A@B.vn " } })).json.email).toBe("a@b.vn")
  })

  it("select-brand issues a session scoped to the chosen brand", async () => {
    const r = await call("POST", "/identity/auth/select-brand", { as: CUSTOMER, body: { tenantCode: "caphenha" } })
    expect(r.json.tenantSlug).toBe("caphenha")
    expect((await call("POST", "/identity/auth/select-brand", { body: { tenantCode: "missing" } })).status).toBe(404)
  })
})

describe("mock branch selection", () => {
  it("lists the home branch and scheduled branches for floor staff", async () => {
    const r = await call("GET", "/identity/auth/my-branches", { as: CASHIER })
    expect(r.status).toBe(200)
    expect(r.json.map((b: any) => b.id)).toEqual([db.BRANCH_Q1, db.BRANCH_TD])
    expect(r.json[0].isHomeBranch).toBe(true)
  })

  it("activates only home or scheduled branches", async () => {
    expect((await call("POST", "/identity/auth/active-branch", { as: CASHIER, body: { branchId: db.BRANCH_TD } })).json.user.branchId).toBe(db.BRANCH_TD)
    expect((await call("POST", "/identity/auth/active-branch", { as: CASHIER, body: {} })).status).toBe(200)
    expect((await call("POST", "/identity/auth/active-branch", { as: CASHIER, body: { branchId: db.BRANCH_Q3 } })).json.code).toBe("branch.not_assigned")
    expect((await call("POST", "/identity/auth/active-branch", { as: CUSTOMER, body: {} })).status).toBe(403)
  })

  it("active branches: public needs a tenant, staff see their own branch", async () => {
    expect((await call("GET", "/identity/branches/active")).status).toBe(401)
    expect((await call("GET", "/identity/branches/active", { as: CUSTOMER })).json.code).toBe("brand_required")
    expect((await call("GET", "/identity/branches/active?tenantCode=caphenha")).json).toHaveLength(3)
    expect((await call("GET", "/identity/branches/active", { as: CASHIER })).json.map((b: any) => b.id)).toEqual([db.BRANCH_Q1])
    expect((await call("GET", "/identity/branches/active", { as: BRAND })).json.length).toBeGreaterThanOrEqual(3)
  })
})

describe("mock brand administration", () => {
  it("manages branches with role gate", async () => {
    expect((await call("GET", "/identity/branches", { as: CASHIER })).status).toBe(403)
    expect((await call("GET", "/identity/branches?search=th%E1%BB%A7", { as: BRAND })).json.totalCount).toBe(1)
    const created = await call("POST", "/identity/branches", { as: BRAND, body: { name: "Mới" } })
    expect(created.json.status).toBe("Active")
    expect((await call("PUT", `/identity/branches/${created.json.id}`, { as: BRAND, body: { name: "Đổi" } })).json.name).toBe("Đổi")
    expect((await call("PUT", "/identity/branches/zz", { as: BRAND, body: {} })).status).toBe(404)
    expect((await call("PATCH", `/identity/branches/${created.json.id}/status`, { as: BRAND, body: { status: "Inactive" } })).json.status).toBe("Inactive")
    expect((await call("PATCH", "/identity/branches/zz/status", { as: BRAND, body: { status: "Inactive" } })).status).toBe(404)
  })

  it("manages staff users within the tenant", async () => {
    const list = await call("GET", "/identity/users?role=Cashier", { as: BRAND })
    expect(list.json.items.every((u: any) => u.role === "Cashier")).toBe(true)
    expect((await call("POST", "/identity/users", { as: BRAND, body: { email: "cashier@aicos.local", password: "x" } })).status).toBe(409)
    const c = await call("POST", "/identity/users", { as: BRAND, body: { email: "NewStaff@x.vn", password: "Pass@1234", role: "Cashier" } })
    expect(c.json.email).toBe("newstaff@x.vn")
    expect((await call("PATCH", "/identity/users/none/status", { as: BRAND, body: { status: "Locked" } })).status).toBe(404)
    expect((await call("PATCH", "/identity/users/u3b/status", { as: BRAND, body: { status: "Locked" } })).status).toBe(404)
  })
})

describe("mock platform administration", () => {
  it("blocks non-admins and serves platform data to admins", async () => {
    expect((await call("GET", "/platform/tenants", { as: BRAND })).status).toBe(403)
    for (const p of ["/platform/tenants", "/platform/plans", "/platform/subscriptions", "/platform/payment-providers", "/platform/health", "/platform/revenue", "/platform/audit"]) {
      const r = await call("GET", p, { as: ADMIN })
      expect(r.status, p).toBe(200)
      expect(Array.isArray(r.json), p).toBe(true)
    }
  })

  it("creates tenants with slug validation", async () => {
    expect((await call("POST", "/platform/tenants", { as: ADMIN, body: { name: "X", slug: "caphenha", planId: "p-starter", adminEmail: "a@b.c" } })).status).toBe(409)
    expect((await call("POST", "/platform/tenants", { as: ADMIN, body: { name: "X", slug: "", planId: "p-starter", adminEmail: "a@b.c" } })).status).toBe(422)
    const t = await call("POST", "/platform/tenants", { as: ADMIN, body: { name: "Quán Mới", slug: "quan-moi-test", planId: "p-starter", adminEmail: "a@b.c" } })
    expect(t.json.slug).toBe("quan-moi-test")
  })

  it("enforces tenant status transitions", async () => {
    const pending = { id: "tp", name: "Pend", slug: "pend-x", planId: "p-starter", status: "Pending", branchCount: 0, createdAtUtc: new Date().toISOString() } as any
    db.tenants.push(pending)
    expect((await call("PATCH", "/platform/tenants/tp/status", { as: ADMIN, body: { status: "Suspended" } })).status).toBe(409)
    expect((await call("PATCH", "/platform/tenants/tp/status", { as: ADMIN, body: { status: "Rejected" } })).status).toBe(422)
    const subs = db.subscriptions.length
    expect((await call("PATCH", "/platform/tenants/tp/status", { as: ADMIN, body: { status: "Active" } })).json.status).toBe("Active")
    expect(db.subscriptions.length).toBe(subs + 1)
    expect((await call("PATCH", "/platform/tenants/tp/status", { as: ADMIN, body: { status: "Suspended", reason: "nợ" } })).json.status).toBe("Suspended")
    expect((await call("PATCH", "/platform/tenants/zz/status", { as: ADMIN, body: { status: "Active" } })).status).toBe(404)
  })

  it("updates plans, subscriptions and providers", async () => {
    expect((await call("PUT", "/platform/plans/p-starter", { as: ADMIN, body: { name: "S", monthlyFee: 0, maxBranches: 1, maxUsers: 1 } })).status).toBe(422)
    expect((await call("PUT", "/platform/plans/p-starter", { as: ADMIN, body: { name: "S", monthlyFee: 500_000, maxBranches: 1, maxUsers: 10, billingCycle: "Monthly", graceDays: 7 } })).json.monthlyFee).toBe(500_000)
    expect((await call("PUT", "/platform/plans/zz", { as: ADMIN, body: {} })).status).toBe(404)
    expect((await call("PATCH", "/platform/subscriptions/s2", { as: ADMIN, body: { planId: "p-growth", suspend: true } })).json.status).toBe("Suspended")
    expect((await call("PATCH", "/platform/subscriptions/zz", { as: ADMIN, body: {} })).status).toBe(404)
    const pid = db.providers[0]!.id
    expect((await call("PUT", `/platform/payment-providers/${pid}`, { as: ADMIN, body: { enabled: false } })).json.enabled).toBe(false)
    expect((await call("PUT", "/platform/payment-providers/zz", { as: ADMIN, body: {} })).status).toBe(404)
  })
})

const product = (over: Record<string, unknown> = {}) => ({
  name: "Bạc xỉu test", category: "Cà phê", description: "", imageUrl: "", basePrice: 30_000,
  sizes: [{ id: "M", label: "M", priceDelta: 0 }], sugarLevels: [], iceLevels: [], toppings: [],
  branchPrices: {}, branchIds: [db.BRANCH_Q1], ...over,
})

describe("mock menu handlers", () => {
  it("lists products per branch and requires a branch to create", async () => {
    const r = await call("GET", "/brand/menu/products", { as: MANAGER })
    expect(r.status).toBe(200)
    expect(r.json.every((p: any) => p.branchId === db.BRANCH_Q1)).toBe(true)
    expect((await call("GET", "/brand/menu/products", { as: BRAND })).json).toEqual([])
    expect((await call("POST", "/brand/menu/products", { as: BRAND, body: product() })).status).toBe(422)
  })

  it("validates and creates, updates and publishes products", async () => {
    const o = { as: BRAND, branch: db.BRANCH_Q1 }
    expect((await call("POST", "/brand/menu/products", { ...o, body: product({ name: " " }) })).json.title).toBe("Nhập tên món")
    expect((await call("POST", "/brand/menu/products", { ...o, body: product({ basePrice: 0 }) })).status).toBe(422)
    expect((await call("POST", "/brand/menu/products", { ...o, body: product({ branchPrices: { x: 0 } }) })).status).toBe(422)
    expect((await call("POST", "/brand/menu/products", { ...o, body: product({ toppings: [{ label: "T", priceDelta: 1, requiresChoiceId: "L" }] }) })).status).toBe(422)
    expect((await call("POST", "/brand/menu/products", { ...o, body: product({ branchIds: [] }) })).status).toBe(422)
    const c = await call("POST", "/brand/menu/products", { ...o, body: product() })
    expect(c.status).toBe(200)
    const id = c.json.id
    expect((await call("PUT", `/brand/menu/products/${id}`, { ...o, body: product({ name: "Đổi tên" }) })).json.name).toBe("Đổi tên")
    expect((await call("PUT", `/brand/menu/products/${id}`, { ...o, body: product({ basePrice: -1 }) })).status).toBe(422)
    expect((await call("PUT", `/brand/menu/products/${id}`, { ...o, body: product({ branchIds: [] }) })).status).toBe(422)
    expect((await call("PUT", "/brand/menu/products/none", { ...o, body: product() })).status).toBe(404)
    expect((await call("GET", `/brand/menu/products/${id}/branches`, o)).json[0].branchId).toBe(db.BRANCH_Q1)
    expect((await call("GET", "/brand/menu/products/none/branches", o)).status).toBe(404)
    bdb.products.find((p) => p.id === id)!.dirty = true
    expect((await call("POST", "/brand/menu/publish", o)).json.published).toBeGreaterThanOrEqual(1)
    expect((await call("POST", "/brand/menu/publish", { as: BRAND })).status).toBe(422)
    const off = await call("PATCH", `/brand/menu/products/${id}/availability`, { ...o, body: { branchId: db.BRANCH_Q1, available: false } })
    expect(off.json.soldOutAt).toContain(db.BRANCH_Q1)
    const on = await call("PATCH", `/brand/menu/products/${id}/availability`, { ...o, body: { branchId: "", available: true } })
    expect(on.json.soldOutAt).not.toContain(db.BRANCH_Q1)
    expect((await call("PATCH", "/brand/menu/products/none/availability", { ...o, body: {} })).status).toBe(404)
  })

  it("manages categories", async () => {
    const list = await call("GET", "/brand/menu/categories", { as: CASHIER })
    expect(list.status).toBe(200)
    expect((await call("POST", "/brand/menu/categories", { as: BRAND, body: { name: "a" } })).status).toBe(422)
    expect((await call("POST", "/brand/menu/categories", { as: BRAND, body: { name: list.json[0].name } })).status).toBe(409)
    const c = await call("POST", "/brand/menu/categories", { as: BRAND, body: { name: "Danh mục test" } })
    const id = c.json.id
    expect((await call("PUT", `/brand/menu/categories/${id}`, { as: BRAND, body: { name: "x" } })).status).toBe(422)
    expect((await call("PUT", `/brand/menu/categories/${id}`, { as: BRAND, body: { name: list.json[0].name } })).status).toBe(409)
    expect((await call("PUT", `/brand/menu/categories/${id}`, { as: BRAND, body: { name: "Danh mục đổi" } })).json.name).toBe("Danh mục đổi")
    expect((await call("PUT", "/brand/menu/categories/none", { as: BRAND, body: { name: "abc" } })).status).toBe(404)
    expect((await call("PATCH", `/brand/menu/categories/${id}/status`, { as: BRAND, body: { status: "Hidden" } })).json.status).toBe("Hidden")
    expect((await call("PATCH", `/brand/menu/categories/${id}/status`, { as: BRAND, body: { status: "x" } })).json.status).toBe("Active")
    expect((await call("PATCH", "/brand/menu/categories/none/status", { as: BRAND, body: {} })).status).toBe(404)
    const used = bdb.categories.find((c) => bdb.products.some((p) => p.category === c.name))!
    expect((await call("DELETE", `/brand/menu/categories/${used.id}`, { as: BRAND })).json.code).toBe("category.has_products")
    expect((await call("DELETE", `/brand/menu/categories/${id}`, { as: BRAND })).status).toBe(204)
    expect((await call("DELETE", `/brand/menu/categories/${id}`, { as: BRAND })).status).toBe(404)
  })

  it("manages the topping catalog", async () => {
    const list = await call("GET", "/brand/menu/toppings", { as: BARISTA })
    expect(list.status).toBe(200)
    expect((await call("POST", "/brand/menu/toppings", { as: BRAND, body: { label: "a", priceDelta: 1 } })).status).toBe(422)
    expect((await call("POST", "/brand/menu/toppings", { as: BRAND, body: { label: "Trân châu xyz", priceDelta: -1 } })).status).toBe(422)
    const t = await call("POST", "/brand/menu/toppings", { as: BRAND, body: { label: "Thạch test", priceDelta: 5_000 } })
    expect(t.json.label).toBe("Thạch test")
    expect((await call("POST", "/brand/menu/toppings", { as: BRAND, body: { label: "thạch test", priceDelta: 5_000 } })).status).toBe(409)
    expect((await call("PUT", `/brand/menu/toppings/${t.json.id}`, { as: BRAND, body: { label: "Thạch đổi", priceDelta: 6_000 } })).json.priceDelta).toBe(6_000)
    if (list.json[0]) expect((await call("PUT", `/brand/menu/toppings/${encodeURIComponent(list.json[0].id)}`, { as: BRAND, body: { label: list.json[0].label, priceDelta: 1_000 } })).status).toBe(200)
    expect((await call("DELETE", `/brand/menu/toppings/${t.json.id}`, { as: BRAND })).status).toBe(204)
    expect((await call("DELETE", "/brand/menu/toppings/none", { as: BRAND })).status).toBe(204)
  })
})

describe("mock brand settings, vouchers and subscription", () => {
  it("reads and writes settings rejecting negatives", async () => {
    for (const p of ["pickup", "loyalty", "cancel-policy", "pay-rules", "merchant"]) {
      expect((await call("GET", `/brand/settings/${p}`, { as: BRAND })).status, p).toBe(200)
    }
    expect((await call("PUT", "/brand/settings/loyalty", { as: BRAND, body: { pointsPer: -1 } })).status).toBe(422)
    expect((await call("PUT", "/brand/settings/loyalty", { as: BRAND, body: { note: "ok" } })).status).toBe(200)
    expect((await call("GET", "/brand/settings/pickup", { as: CASHIER })).status).toBe(403)
  })

  it("overrides and resets branch pickup settings", async () => {
    expect((await call("GET", `/identity/branches/${db.BRANCH_Q1}/pickup-settings`, { as: BRAND })).json.inherited).toBe(true)
    const o = await call("PUT", `/identity/branches/${db.BRANCH_Q1}/pickup-settings`, { as: BRAND, body: { override: { ...bdb.settings.pickup } } })
    expect(o.json.inherited).toBe(false)
    expect((await call("PUT", `/identity/branches/${db.BRANCH_Q1}/pickup-settings`, { as: BRAND, body: { override: null } })).json.inherited).toBe(true)
  })

  it("creates, toggles and deletes vouchers", async () => {
    expect((await call("GET", "/brand/vouchers", { as: BRAND })).status).toBe(200)
    const base = { code: "TESTX", kind: "percent", value: 10, minOrder: 0, expiresAt: null }
    expect((await call("POST", "/brand/vouchers", { as: BRAND, body: { ...base, value: 120 } })).status).toBe(422)
    const v = await call("POST", "/brand/vouchers", { as: BRAND, body: base })
    expect(v.json.code).toBe("TESTX")
    expect((await call("POST", "/brand/vouchers", { as: BRAND, body: { ...base, code: "testx" } })).status).toBe(409)
    expect((await call("PATCH", `/brand/vouchers/${v.json.id}`, { as: BRAND, body: { active: false } })).json.active).toBe(false)
    expect((await call("PATCH", "/brand/vouchers/none", { as: BRAND, body: {} })).status).toBe(404)
    bdb.vouchers.find((x) => x.id === v.json.id)!.used = 1
    expect((await call("DELETE", `/brand/vouchers/${v.json.id}`, { as: BRAND })).status).toBe(409)
    bdb.vouchers.find((x) => x.id === v.json.id)!.used = 0
    expect((await call("DELETE", `/brand/vouchers/${v.json.id}`, { as: BRAND })).status).toBe(204)
    expect((await call("DELETE", "/brand/vouchers/none", { as: BRAND })).status).toBe(404)
  })

  it("renews the brand subscription by 30 days", async () => {
    const before = (await call("GET", "/brand/subscription", { as: BRAND })).json
    const after = (await call("POST", "/brand/subscription/renew", { as: BRAND })).json
    expect(after.status).toBe("Active")
    expect(Date.parse(after.renewsAtUtc) - Date.parse(before.renewsAtUtc)).toBe(30 * 86_400_000)
  })
})

describe("mock public handlers", () => {
  it("serves public plans, brands and brand profile", async () => {
    expect((await call("GET", "/public/plans")).status).toBe(200)
    const brands = await call("GET", "/public/brands")
    expect(brands.status).toBe(200)
    expect((await call("GET", "/public/brands/caphenha")).status).toBe(200)
    expect((await call("GET", "/public/brands/none-x")).status).toBe(404)
    expect((await call("POST", "/public/contact", { body: { name: "A", email: "a@b.vn", message: "Xin chào quán" } })).status).toBeLessThan(500)
    expect((await call("GET", "/public/qr/none")).status).toBeGreaterThanOrEqual(400)
    expect((await call("GET", "/brand/profile", { as: BRAND })).status).toBe(200)
    expect((await call("PUT", "/brand/profile", { as: BRAND, body: { name: "Cà phê Nhà" } })).status).toBeLessThan(500)
    expect((await call("POST", "/public/register-brand", { body: { brandName: "Quán thử", slug: "quan-thu-xyz", ownerName: "A", email: "owner@x.vn", phone: "0900000000", planId: "p-starter" } })).status).toBeLessThan(500)
  })
})
