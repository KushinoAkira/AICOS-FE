/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, http } from "../http"
import { tokenStore } from "../tokenStore"
import { beLoyaltySettingsApi, beMenuApi, bePickupApi, bePolicyApi, beProfileApi, beSubscriptionApi, beVoucherApi } from "./brand"

type Call = { method: string; path: string; body?: unknown; opts?: any }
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
  tokenStore.set({ accessToken: "t", accessTokenExpiresAtUtc: "2099", refreshToken: "r", refreshTokenExpiresAtUtc: "2099", user: { id: "u", role: "BrandAdmin" } as never })
})
afterEach(() => { vi.restoreAllMocks(); tokenStore.clear() })

const beProduct = (over: Record<string, unknown> = {}) => ({
  id: "p1", name: "Bạc xỉu", categoryId: "c1", basePrice: 30_000, isActive: true, branchId: "b1",
  optionGroups: [
    { kind: "Size", options: [{ id: "s1", name: "M", priceDelta: 0 }, { id: "s2", name: "L", priceDelta: 5_000 }] },
    { kind: "Sugar", options: [{ id: "g1", name: "50%" }] },
    { kind: "Ice", options: [{ id: "i1", name: "Ít đá" }] },
    { kind: "Topping", options: [{ id: "t1", name: "Trân châu", priceDelta: 8_000 }] },
  ],
  soldOutBranchIds: ["b2"],
  ...over,
})

function menuRoutes(products = [beProduct()]) {
  routes["GET /menu/products"] = (c) => (c.opts.query.page === 1 ? { items: products, totalCount: products.length } : { items: [], totalCount: products.length })
  routes["GET /menu/categories"] = () => [{ id: "c1", name: "Cà phê", sortOrder: 2 }, { id: "c2", name: "Trà", sortOrder: 1, status: "Hidden" }]
  routes["GET /menu/products/p1/branches"] = () => [{ branchId: "b1", isPublished: true, priceOverride: 32_000 }, { branchId: "b2", isPublished: false }]
}

const input = (over: Record<string, unknown> = {}) => ({
  name: "Bạc xỉu", category: "cà phê", description: "", basePrice: 30_000, branchIds: ["b1", "b3"], branchPrices: { b3: 35_000 },
  sizes: [{ id: "s", label: "M", priceDelta: 0 }], sugarLevels: ["50%"], iceLevels: ["Ít đá"], toppings: [{ id: "t", label: "Kem cheese", priceDelta: 10_000 }], ...over,
}) as never

describe("menu products", () => {
  it("maps products with option groups, publication and branch prices", async () => {
    menuRoutes()
    const [p] = await beMenuApi.products()
    expect(p).toMatchObject({ id: "p1", category: "Cà phê", basePrice: 30_000, publishedBranchIds: ["b1"], branchPrices: { b1: 32_000 }, soldOutAt: ["b2"] })
    expect(p!.sizes.map((s) => s.label)).toEqual(["M", "L"])
    expect(p!.sugarLevels).toEqual(["50%"])
    expect(p!.toppings[0]).toMatchObject({ label: "Trân châu", priceDelta: 8_000 })
  })

  it("does not read branch publication for counter staff", async () => {
    tokenStore.set({ ...tokenStore.get()!, user: { id: "u", role: "Cashier" } as never })
    menuRoutes()
    const [p] = await beMenuApi.products()
    expect(p!.publishedBranchIds).toEqual([])
    expect(calls.some((c) => c.path.endsWith("/branches"))).toBe(false)
  })

  it("creates a product, publishes ticked branches and unpublishes cleared ones", async () => {
    menuRoutes()
    routes["POST /menu/products"] = () => ({ id: "p1", name: "Bạc xỉu", categoryId: "c1", basePrice: 30_000 })
    routes["PUT /menu/products/p1/branches/b3"] = () => ({})
    routes["PUT /menu/products/p1/branches/b1"] = () => ({})
    const saved = await beMenuApi.saveProduct(null, input())
    expect(saved).toMatchObject({ id: "p1", category: "cà phê", publishedBranchIds: ["b1", "b3"] })
    const body = calls.find((c) => c.path === "/menu/products" && c.method === "POST")!.body as any
    expect(body.categoryId).toBe("c1")
    expect(body.optionGroups.map((g: any) => g.kind)).toEqual(["Size", "Sugar", "Ice", "Topping"])
    expect(body.optionGroups[0].options[0].isDefault).toBe(true)
    const branchCalls = calls.filter((c) => c.path.startsWith("/menu/products/p1/branches/")).map((c) => [c.path, c.body])
    expect(branchCalls).toEqual(expect.arrayContaining([["/menu/products/p1/branches/b3", { isPublished: true, priceOverride: 35_000 }], ["/menu/products/p1/branches/b1", { isPublished: true, priceOverride: null }]]))
  })

  it("refuses a product without a branch or with an unknown category", async () => {
    await expect(beMenuApi.saveProduct(null, input({ branchIds: [] }))).rejects.toMatchObject({ code: "product.no_branch" })
    menuRoutes()
    await expect(beMenuApi.saveProduct("p1", input({ category: "Không có" }))).rejects.toMatchObject({ code: "category.missing" })
  })

  it("publishes all products, toggles availability and removes a product", async () => {
    menuRoutes()
    routes["POST /menu/publications"] = () => ({ changed: 3 })
    expect(await beMenuApi.publish(["b1"])).toEqual({ published: 3 })
    routes["PATCH /menu/branches/b1/products/p1/availability"] = () => ({})
    expect((await beMenuApi.setAvailability("p1", "b1", false)).id).toBe("p1")
    routes["PATCH /menu/branches/b1/products/zz/availability"] = () => ({})
    await expect(beMenuApi.setAvailability("zz", "b1", false)).rejects.toMatchObject({ status: 501 })
    routes["DELETE /menu/products/p1"] = () => undefined
    await beMenuApi.removeProduct("p1")
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/menu/products/p1" })
  })
})

describe("menu categories and toppings", () => {
  it("sorts categories and saves them", async () => {
    menuRoutes()
    expect((await beMenuApi.categories()).map((c) => [c.name, c.status])).toEqual([["Trà", "Hidden"], ["Cà phê", "Active"]])
    routes["POST /menu/categories"] = (c) => ({ id: "c3", ...(c.body as object) })
    routes["PUT /menu/categories/c3"] = (c) => ({ id: "c3", ...(c.body as object) })
    routes["PATCH /menu/categories/c3/status"] = () => ({ id: "c3", name: "Bánh", status: "Hidden" })
    routes["DELETE /menu/categories/c3"] = () => undefined
    expect((await beMenuApi.saveCategory(null, { name: " Bánh ", sortOrder: 3 })).name).toBe("Bánh")
    expect((await beMenuApi.saveCategory("c3", { name: "Bánh ngọt", sortOrder: 3 })).name).toBe("Bánh ngọt")
    expect((await beMenuApi.setCategoryStatus("c3", "Hidden")).status).toBe("Hidden")
    await beMenuApi.removeCategory("c3")
  })

  it("lists toppings from products and validates new ones", async () => {
    menuRoutes()
    const list = await beMenuApi.toppings()
    expect(list).toEqual([{ id: "name:trân châu", label: "Trân châu", priceDelta: 8_000, productCount: 1 }])
    await expect(beMenuApi.saveTopping(null, { label: "a", priceDelta: 0 })).rejects.toMatchObject({ code: "topping.name" })
    await expect(beMenuApi.saveTopping(null, { label: "Thạch", priceDelta: -1 })).rejects.toMatchObject({ code: "topping.price" })
    await expect(beMenuApi.saveTopping(null, { label: "trân châu", priceDelta: 1 })).rejects.toMatchObject({ code: "topping.duplicate" })
    const t = await beMenuApi.saveTopping(null, { label: "Thạch dừa", priceDelta: 6_000 })
    expect(t).toMatchObject({ label: "Thạch dừa", productCount: 0 })
    expect((await beMenuApi.toppings()).map((x) => x.label)).toContain("Thạch dừa")
  })

  it("renames a topping on every product that uses it, and removes it", async () => {
    menuRoutes()
    routes["PUT /menu/products/p1"] = () => beProduct()
    routes["PUT /menu/products/p1/branches/b1"] = () => ({})
    routes["PUT /menu/products/p1/branches/b2"] = () => ({})
    await beMenuApi.saveTopping("name:trân châu", { label: "Trân châu đen", priceDelta: 9_000 })
    const put = calls.find((c) => c.method === "PUT" && c.path === "/menu/products/p1")!.body as any
    expect(put.optionGroups.find((g: any) => g.kind === "Topping").options[0]).toMatchObject({ name: "Trân châu đen", priceDelta: 9_000 })
    calls = []
    await beMenuApi.removeTopping("name:trân châu")
    const put2 = calls.find((c) => c.method === "PUT" && c.path === "/menu/products/p1")!.body as any
    expect(put2.optionGroups.some((g: any) => g.kind === "Topping")).toBe(false)
    await beMenuApi.removeTopping("missing")
  })
})

describe("brand settings", () => {
  it("reads and saves pickup rules for the brand and a branch", async () => {
    routes["GET /orders/pickup-slots/effective"] = (c) => (c.opts?.query?.branchId ? { source: "Branch", slotMinutes: 10, capacityPerSlot: 4, cutoffMinutes: 5 } : { slotMinutes: 20 })
    routes["GET /orders/pickup-slots"] = () => [{ id: "s0", branchId: null, slotMinutes: 15, capacityPerSlot: 8, cutoffMinutes: 15 }, { id: "s1", branchId: "b1" }]
    routes["PUT /orders/pickup-slots"] = () => ({})
    routes["DELETE /orders/pickup-slots/s1"] = () => undefined
    expect(await bePickupApi.pickupDefault()).toEqual({ slotMinutes: 20, capacityPerSlot: 10, cutoffMinutes: 15, lockMinutes: 0 })
    const v = { slotMinutes: 10, capacityPerSlot: 4, cutoffMinutes: 5, lockMinutes: 0 }
    expect(await bePickupApi.savePickupDefault(v)).toBe(v)
    const b = await bePickupApi.branchPickup("b1")
    expect(b).toMatchObject({ inherited: false, values: v, defaults: { slotMinutes: 15, capacityPerSlot: 8 } })
    await bePickupApi.saveBranchPickup("b1", v)
    expect(calls.find((c) => c.method === "PUT" && (c.body as any).branchId === "b1")).toBeTruthy()
    await bePickupApi.saveBranchPickup("b1", null)
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/orders/pickup-slots/s1")).toBe(true)
  })

  it("converts loyalty rules both ways", async () => {
    routes["GET /customers/loyalty/rules"] = () => ({ amountPerPoint: 5_000, minPointsToRedeem: 50, redeemValuePerPoint: 100, silverThreshold: 200 })
    routes["PUT /customers/loyalty/rules"] = () => ({})
    expect(await beLoyaltySettingsApi.loyalty()).toEqual({ earnPer10k: 2, redeemPoints: 50, voucherValue: 5_000, expiryMonths: 3 })
    await beLoyaltySettingsApi.saveLoyalty({ earnPer10k: 1, redeemPoints: 100, voucherValue: 10_000, expiryMonths: 3 })
    expect(calls.at(-1)!.body).toMatchObject({ amountPerPoint: 10_000, redeemValuePerPoint: 100, minPointsToRedeem: 100, silverThreshold: 200, goldThreshold: 500 })
  })

  it("converts the cancellation policy, pay rules and merchant", async () => {
    routes["GET /payments/policies/cancellation"] = () => ({ noShowAfterMinutes: 20, noShowRefundPercent: 50, autoApproveWithinPolicy: false, exceptionApprover: "None" })
    routes["PUT /payments/policies/cancellation"] = () => ({})
    expect(await bePolicyApi.cancelPolicy()).toEqual({ freeCancelBeforeMinutes: 20, refundPercentAfterLock: 50, autoRefund: false, exceptionNeedsApproval: false })
    await bePolicyApi.saveCancelPolicy({ freeCancelBeforeMinutes: 30, refundPercentAfterLock: 0, autoRefund: true, exceptionNeedsApproval: true })
    expect(calls.at(-1)!.body).toMatchObject({ cancelRefundPercent: 100, noShowAfterMinutes: 30, exceptionApprover: "None" })

    routes["GET /workforce/pay-rules"] = () => ({ fullTimeDayRate: 300_000, partTimeHourRate: 25_000, replacementHourRate: 37_500 })
    routes["PUT /workforce/pay-rules"] = () => ({})
    expect(await bePolicyApi.payRules()).toMatchObject({ fullTimeDailyRate: 300_000, partTimeHourlyRate: 25_000, replacementMultiplier: 1.5, attendanceBonus: 0, attendanceLateGraceMinutes: 5 })
    await bePolicyApi.savePayRules({ fullTimeDailyRate: 1, partTimeHourlyRate: 20_000, replacementMultiplier: 2, attendanceBonus: 500_000, attendanceBonusStep: 100_000 })
    expect(calls.at(-1)!.body).toMatchObject({ replacementHourRate: 40_000, standardWorkingDays: 26, attendanceBonus: 500_000, attendanceLateGraceMinutes: 5, attendanceBonusStep: 100_000 })

    routes["GET /payments/merchant-settings"] = () => [{ accountName: "QUAN", merchantCode: "M1", bankCode: "VCB", isEnabled: true }]
    routes["PUT /payments/merchant-settings"] = () => ({})
    expect(await bePolicyApi.merchant()).toMatchObject({ merchantName: "QUAN", merchantId: "M1", acceptQr: true })
    await bePolicyApi.saveMerchant({ merchantName: "Q", merchantId: "", bankCode: " ", accountNumber: " 123 ", acceptCash: true, acceptQr: false })
    expect(calls.at(-1)!.body).toMatchObject({ merchantCode: null, bankCode: null, accountNumber: "123", isEnabled: false })
  })
})

describe("vouchers, subscription and profile", () => {
  it("maps and changes vouchers", async () => {
    const raw = { id: "v1", code: "HUNT", discountType: "Percentage", value: 10, minOrderAmount: 0, expiresAtUtc: "2027-01-01", status: "Active", requiredOrders: 3, requiredOrderAmount: 50_000, claimedCount: 2, branchId: "" }
    routes["GET /customers/vouchers"] = () => ({ items: [raw, { id: "v2", discountType: "FixedAmount", status: "Redeemed" }] })
    const [a, b] = await beVoucherApi.vouchers()
    expect(a).toMatchObject({ kind: "percent", active: true, hunt: { orders: 3, perOrder: 50_000, claimed: 2 }, branchId: null })
    expect(b).toMatchObject({ kind: "amount", used: 1, active: false, hunt: undefined })
    routes["POST /customers/vouchers"] = (c) => ({ ...raw, ...(c.body as object) })
    await beVoucherApi.createVoucher({ code: "", kind: "amount", value: 5_000, minOrder: 0, expiresAt: "x", hunt: { orders: 2, perOrder: 1, from: "" } } as never)
    expect(calls.at(-1)!.body).toMatchObject({ code: null, discountType: "FixedAmount", requiredOrders: 2, countOrdersFrom: null })
    routes["POST /customers/vouchers/v1/reactivate"] = () => raw
    routes["POST /customers/vouchers/v1/revoke"] = () => ({})
    routes["GET /customers/vouchers/v1"] = () => ({ ...raw, status: "Revoked" })
    expect((await beVoucherApi.setVoucherActive("v1", true)).active).toBe(true)
    expect((await beVoucherApi.setVoucherActive("v1", false)).active).toBe(false)
    routes["PUT /customers/vouchers/v1"] = () => raw
    await beVoucherApi.updateVoucher("v1", { kind: "percent", value: 5, minOrder: 0, expiresAt: "x" } as never)
    expect(calls.at(-1)!.body).toMatchObject({ requiredOrders: null, requiredOrderAmount: null })
    routes["PUT /customers/vouchers/v1/branch"] = () => ({ ...raw, branchId: "b1" })
    expect((await beVoucherApi.setVoucherBranch("v1", "b1")).branchId).toBe("b1")
    routes["POST /customers/vouchers/all-branches"] = () => ({ changed: 4 })
    expect(await beVoucherApi.vouchersAllBranches()).toEqual({ changed: 4 })
    routes["DELETE /customers/vouchers/v1"] = () => undefined
    await beVoucherApi.deleteVoucher("v1")
  })

  it("maps subscription health to a status", async () => {
    const sub = (health: string, status = "Active") => ({ planName: "Growth", fee: 1, maxBranches: 5, maxStaffAccounts: 50, activeBranches: 2, staffAccounts: 9, periodEndUtc: "2027", health, status })
    routes["GET /identity/subscription"] = () => ({ subscription: sub("Overdue"), canRenew: true, amountToPay: 100 })
    expect(await beSubscriptionApi.subscription()).toMatchObject({ status: "PastDue", canRenew: true, amountToPay: 100, usedBranches: 2, renewableFromUtc: null })
    routes["POST /identity/subscription/renew"] = () => ({ subscription: { subscription: sub("Healthy"), canRenew: false } })
    expect((await beSubscriptionApi.renew()).status).toBe("Active")
    routes["GET /identity/subscription"] = () => ({ subscription: sub("Healthy", "Suspended") })
    expect((await beSubscriptionApi.subscription()).status).toBe("Suspended")
  })

  it("reads and saves the brand profile", async () => {
    routes["GET /identity/brand/profile"] = () => ({ name: "Cà phê Nhà", code: "caphenha", primaryColor: "#123" })
    routes["PUT /identity/brand/profile"] = (c) => ({ name: "Cà phê Nhà", code: "caphenha", description: (c.body as any).description })
    expect(await beProfileApi.profile()).toEqual({ name: "Cà phê Nhà", slug: "caphenha", logoUrl: undefined, brandColor: "#123", description: undefined })
    expect((await beProfileApi.saveProfile({ description: "Quán quen" })).description).toBe("Quán quen")
  })
})
