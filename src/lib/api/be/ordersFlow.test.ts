/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, http } from "../http"
import { tokenStore } from "../tokenStore"
import { beOrdersApi, guestSessionToken, toOrder } from "./orders"

type Call = { method: string; path: string; body?: unknown; opts?: any }
type Handler = (c: Call) => unknown
let routes: Record<string, Handler>
let calls: Call[]

function install() {
  calls = []
  const run = (method: string) => async (path: string, a?: any, b?: any) => {
    const call: Call = method === "GET" || method === "DELETE" ? { method, path, opts: a } : { method, path, body: a, opts: b }
    calls.push(call)
    const h = routes[`${method} ${path}`] ?? routes[`* ${path}`]
    if (!h) throw new ApiError(404, `no route ${method} ${path}`)
    return h(call)
  }
  vi.spyOn(http, "get").mockImplementation(run("GET") as never)
  vi.spyOn(http, "post").mockImplementation(run("POST") as never)
  vi.spyOn(http, "put").mockImplementation(run("PUT") as never)
  vi.spyOn(http, "patch").mockImplementation(run("PATCH") as never)
  vi.spyOn(http, "delete").mockImplementation(run("DELETE") as never)
}

const beOrder = (over: Record<string, unknown> = {}) => ({
  id: "o1", orderCode: "ORD-1", type: "DineIn", status: "Pending", paymentStatus: "Unpaid", tableNumber: "A1", finalAmount: 50_000,
  items: [{ productId: "p1", productName: "Cà phê", quantity: 2, unitPrice: 25_000, note: "ít đá" }], createdAtUtc: "2026-12-01T02:00:00Z", ...over,
})

const floorPlan = { areas: [{ id: "ar1", name: "Tầng trệt", tables: [{ id: "db-a1", tableCode: "A1", capacity: 4, qrToken: "qr-a1", positionX: 1, positionY: 2 }, { id: "db-a2", tableCode: "A2", capacity: 2, qrToken: "", floor: 2 }] }] }

beforeEach(() => {
  routes = {}
  install()
  sessionStorage.clear()
  tokenStore.set({ accessToken: "t", accessTokenExpiresAtUtc: "2099-01-01", refreshToken: "r", refreshTokenExpiresAtUtc: "2099-01-01", user: { id: "u", branchId: "br1", role: "Cashier" } as never })
})
afterEach(() => { vi.restoreAllMocks(); tokenStore.clear() })

describe("mapping backend orders", () => {
  it.each([
    [{ type: "Takeaway", status: "Pending", paymentStatus: "Unpaid" }, "PendingPayment"],
    [{ type: "Takeaway", status: "Pending", paymentStatus: "Paid" }, "Pending"],
    [{ status: "Confirmed" }, "Pending"],
    [{ status: "Preparing" }, "Preparing"],
    [{ status: "Ready" }, "Ready"],
    [{ status: "Completed" }, "Served"],
    [{ type: "Takeaway", status: "Completed" }, "PickedUp"],
    [{ status: "PickedUp" }, "PickedUp"],
    [{ status: "Served" }, "Served"],
    [{ status: "Cancelled" }, "Cancelled"],
    [{ status: "NoShow" }, "NoShow"],
    [{ status: "Unfulfillable" }, "Unfulfillable"],
    [{ status: "Weird" }, "Pending"],
  ])("status %j -> %s", (over, expected) => {
    expect(toOrder(beOrder(over)).status).toBe(expected)
  })

  it.each([
    [{ refundStatus: "Refunded" }, "Refunded"],
    [{ refundStatus: "Needed" }, "RefundPending"],
    [{ refundStatus: "RefundPending" }, "RefundPending"],
    [{ refundStatus: "RefundFailed" }, "RefundFailed"],
    [{ paymentStatus: "Paid" }, "Paid"],
    [{}, "Unpaid"],
  ])("payment %j -> %s", (over, expected) => {
    expect(toOrder(beOrder(over)).paymentStatus).toBe(expected)
  })

  it("maps amounts, lines and optional fields", () => {
    const o = toOrder(beOrder({ paymentStatus: "Paid", paymentProvider: "Cash", tableSessionId: "s1", customerId: "c1", refundedAmount: 1000, originalAmount: 60_000, promotionCode: "X", discountAmount: 10_000, pickupSlotStartUtc: "2026-12-02T03:00:00Z" }))
    expect(o).toMatchObject({ id: "o1", code: "ORD-1", channel: "dine-in", paidAmount: 50_000, paymentMethod: "cash", sessionId: "s1", customerId: "c1", refundedAmount: 1000, originalAmount: 60_000, promotionCode: "X", discountAmount: 10_000 })
    expect(o.lines[0]).toMatchObject({ name: "Cà phê", qty: 2, unitPrice: 25_000, note: "ít đá" })
    expect(toOrder(beOrder({ paymentProvider: "PayOS", type: "Takeaway" }))).toMatchObject({ paymentMethod: "online", channel: "takeaway", paidAmount: 0, sessionId: undefined })
  })
})

describe("tables and counter orders", () => {
  it("builds table rows from the floor plan, open orders and bill requests", async () => {
    routes["GET /tables/floor-plan"] = () => floorPlan
    routes["GET /orders"] = () => ({ items: [beOrder(), beOrder({ id: "o2", status: "Cancelled" }), beOrder({ id: "o3", tableNumber: "A2" })] })
    routes["GET /orders/qr/sessions"] = () => [{ tableCode: "A2", billRequestedAtUtc: "x", billRequestedMethod: "Transfer" }]
    const rows = await beOrdersApi.tables()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ id: "A1", dbId: "db-a1", seats: 4, areaName: "Tầng trệt", positionX: 1, billRequested: false })
    expect(rows[0]!.orders.map((o) => o.id)).toEqual(["o1"])
    expect(rows[1]).toMatchObject({ floor: 2, billRequested: true, billMethod: "Transfer" })
  })

  it("returns no tables without a branch", async () => {
    tokenStore.set({ ...tokenStore.get()!, user: { id: "u", branchId: null } as never })
    routes["GET /orders"] = () => []
    routes["GET /orders/qr/sessions"] = () => { throw new Error("x") }
    expect(await beOrdersApi.tables()).toEqual([])
  })

  it("adds a table below the others on the chosen floor", async () => {
    routes["GET /tables/areas"] = () => [{ id: "ar1", name: "Tầng trệt" }]
    routes["GET /tables/floor-plan"] = () => floorPlan
    routes["POST /tables/dining-tables"] = (c) => ({ tableCode: "A3", qrToken: "q3", body: c.body })
    const t = await beOrdersApi.addTable({ code: "A3", seats: 2, floor: 1, areaId: "ar1" })
    expect(t).toMatchObject({ code: "A3", areaId: "ar1", qrToken: "q3" })
    expect((calls.find((c) => c.path === "/tables/dining-tables")!.body as any).positionY).toBe(3)
  })

  it("refuses to add a table when the branch has no floor", async () => {
    routes["GET /tables/areas"] = () => []
    await expect(beOrdersApi.addTable({ code: "A3", seats: 2, floor: 1 })).rejects.toMatchObject({ status: 501 })
  })

  it("pages through orders in a range", async () => {
    let n = 0
    routes["GET /orders"] = () => (n++ === 0 ? Array.from({ length: 200 }, (_, i) => beOrder({ id: `o${i}` })) : [beOrder({ id: "last" })])
    expect(await beOrdersApi.ordersInRange("a", "b")).toHaveLength(201)
    expect(await beOrdersApi.ordersBetween("a", "b")).toHaveLength(1)
    expect(await beOrdersApi.orders()).toHaveLength(1)
  })

  it("moves orders through the kitchen and the counter", async () => {
    let status = "Pending"
    routes["GET /orders/o1"] = () => beOrder({ status })
    routes["GET /kitchen/queue"] = () => [{ id: "tk1", orderId: "o1" }]
    for (const p of ["PUT /kitchen/tickets/tk1/status", "POST /kitchen/tickets/tk1/remake", "POST /orders/o1/deliver", "POST /orders/o1/unfulfillable", "POST /orders/o1/no-show", "POST /orders/o1/cancel", "POST /orders/o1/exception"]) routes[p] = () => ({})
    await beOrdersApi.transition("o1", { status: "Preparing" })
    status = "Ready"
    await beOrdersApi.transition("o1", { status: "Preparing", reason: "đổ" })
    await beOrdersApi.transition("o1", { status: "Ready" })
    await beOrdersApi.transition("o1", { status: "Served" })
    await beOrdersApi.transition("o1", { status: "Unfulfillable", reason: "hết" })
    await beOrdersApi.transition("o1", { status: "NoShow" })
    await beOrdersApi.transition("o1", { status: "Cancelled" })
    routes["GET /orders/o1"] = () => beOrder({ paymentStatus: "Paid" })
    await beOrdersApi.transition("o1", { status: "Cancelled", reason: "khách đổi ý" })
    await expect(beOrdersApi.transition("o1", { status: "Scheduled" })).rejects.toMatchObject({ status: 501 })
    expect(calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`)).toEqual([
      "PUT /kitchen/tickets/tk1/status", "POST /kitchen/tickets/tk1/remake", "PUT /kitchen/tickets/tk1/status", "POST /orders/o1/deliver",
      "POST /orders/o1/unfulfillable", "POST /orders/o1/no-show", "POST /orders/o1/cancel", "POST /orders/o1/exception",
    ])
  })

  it("reads cup labels and fails when the order has no ticket", async () => {
    routes["GET /kitchen/queue"] = () => [{ id: "tk1", orderId: "o1" }]
    routes["GET /kitchen/tickets/tk1/stickers"] = () => ({ stickers: [{ stickerId: "s1", orderCode: "ORD-1", tableNumber: "A1", productName: "Cà phê", cupIndex: 1, totalCupsInOrder: 2, customizations: "ít đá" }] })
    expect(await beOrdersApi.cupLabels("o1")).toEqual([{ id: "s1", code: "ORD-1", table: "A1", product: "Cà phê", cup: "1/2", details: "ít đá" }])
    await expect(beOrdersApi.cupLabels("o9")).rejects.toMatchObject({ code: "not_implemented" })
  })

  it("places a dine-in order through the table QR session", async () => {
    routes["GET /tables/floor-plan"] = () => floorPlan
    routes["POST /orders/qr/scan"] = () => ({ sessionId: "s1" })
    routes["POST /orders"] = (c) => beOrder({ body: c.body })
    await beOrdersApi.place("A1", [{ productId: "p1", qty: 1, size: "", sugar: "", ice: "", note: " ít đá " } as never], "SALE")
    const body = calls.find((c) => c.path === "/orders")!.body as any
    expect(body).toMatchObject({ type: "DineIn", tableNumber: "A1", tableId: "db-a1", tableQrToken: "qr-a1", expectedSessionId: "s1", promotionCode: "SALE" })
    expect(body.items[0]).toMatchObject({ productId: "p1", quantity: 1, note: "ít đá" })
    await expect(beOrdersApi.place("A2", [])).rejects.toMatchObject({ code: "table.qr_missing" })
  })

  it("completes a table after payment", async () => {
    routes["GET /tables/floor-plan"] = () => floorPlan
    routes["GET /orders"] = () => [beOrder({ paymentStatus: "Paid", status: "Ready" }), beOrder({ id: "o2", paymentStatus: "Paid", status: "Preparing" })]
    routes["POST /orders/o1/deliver"] = () => ({})
    routes["PATCH /tables/dining-tables/db-a1/status"] = () => ({})
    expect(await beOrdersApi.completeTable("A1")).toEqual({ completed: 1 })
    expect(calls.some((c) => c.path === "/tables/dining-tables/db-a1/status")).toBe(true)
  })

  it("collects a table in cash and refuses a short payment", async () => {
    routes["GET /orders"] = () => [beOrder({ id: "c1", finalAmount: 30_000 })]
    routes["POST /payments/transactions/cash"] = () => ({})
    await expect(beOrdersApi.payTable("A1", { method: "cash", received: 10_000 })).rejects.toMatchObject({ status: 501 })
    expect(await beOrdersApi.payTable("A1", { method: "cash", received: 50_000 })).toEqual({ change: 20_000 })
  })

  it("pays one order in cash", async () => {
    routes["GET /orders/o1"] = () => beOrder()
    routes["POST /payments/transactions/cash"] = () => ({})
    await expect(beOrdersApi.payOrderCash("o1", 1)).rejects.toMatchObject({ code: "payment.not_enough" })
    expect(await beOrdersApi.payOrderCash("o1", 100_000)).toEqual({ change: 50_000 })
  })

  it("places counter and kiosk orders and previews vouchers", async () => {
    routes["POST /orders"] = () => beOrder({ type: "Takeaway" })
    expect((await beOrdersApi.placeCounter([], "X")).channel).toBe("takeaway")
    await beOrdersApi.placeKiosk([], { branchId: "b1", memberId: "m1" })
    expect(calls.at(-1)!.body).toMatchObject({ branchId: "b1", customerId: "m1", note: "Gọi tại máy gọi món" })
    routes["GET /orders"] = () => [beOrder({ note: "Gọi tại máy gọi món" })]
    expect(Array.isArray(await beOrdersApi.kioskQueue())).toBe(true)
    routes["POST /customers/vouchers/validate"] = () => ({ discount: 5_000, amountToPay: 45_000 })
    expect(await beOrdersApi.previewVoucher("x", 50_000)).toEqual({ code: "x", orderAmount: 50_000, discount: 5_000, amountToPay: 45_000 })
  })
})

describe("digital payments", () => {
  it("starts and checks per-order QR charges", async () => {
    routes["POST /payments/transactions"] = () => ({ id: "tx1", orderId: "o1", amount: 50_000, status: "Pending", bankQrPayload: "000201", bankName: "VCB", accountHolder: "A", accountNumber: "1" })
    const [c] = await beOrdersApi.orderPayStart(toOrder(beOrder()), "VietQR")
    expect(c).toMatchObject({ id: "tx1", state: "Pending", bankQrFormat: "VietQR-EMV", accountName: "A" })
    routes["POST /payments/transactions/tx1/query"] = () => ({ id: "tx1", status: "Succeeded" })
    expect((await beOrdersApi.chargeCheck(c!)).state).toBe("Paid")
    expect(await beOrdersApi.paymentState("tx1")).toBe("Paid")
    routes["POST /payments/transactions/tx1/simulate"] = () => ({ id: "tx1", status: "Failed" })
    expect((await beOrdersApi.chargeSimulate(c!)).state).toBe("Failed")
    await expect(beOrdersApi.chargeSimulate({ ...c!, billId: "b1" })).rejects.toMatchObject({ status: 501 })
    routes["POST /payments/bills/b1/payments/tx1/query"] = () => ({ payment: { id: "tx1", status: "SUCCEEDED" } })
    expect((await beOrdersApi.chargeCheck({ ...c!, billId: "b1" })).state).toBe("Paid")
    routes["POST /payments/bills/b1/payments/tx1/query"] = () => ({})
    expect((await beOrdersApi.chargeCheck({ ...c!, billId: "b1" })).state).toBe("Pending")
  })

  it("lists counter pay methods", async () => {
    routes["GET /payments/merchant-settings/available"] = () => [{ providerCode: "VietQR", displayName: "" }]
    expect(await beOrdersApi.counterPayMethods()).toEqual([{ code: "VietQR", name: "VietQR" }])
  })

  it("starts a table QR from the open session bill", async () => {
    routes["GET /orders"] = () => [beOrder({ tableSessionId: "s1" })]
    routes["GET /payments/bills"] = () => ({ id: "b1", fingerprint: "f".repeat(64), status: "DRAFT", quote: { total: 50_000 } })
    routes["POST /payments/bills/b1/payments/qr"] = () => ({ sessionId: "s1", payment: { id: "p1", amount: 50_000, status: "PENDING", bankQrPayload: "000201" } })
    const charges = await beOrdersApi.tablePayStart("A1", "VietQR")
    expect(charges).toHaveLength(1)
    expect(charges[0]).toMatchObject({ billId: "b1", id: "p1", state: "Pending" })
  })

  it("explains when the session bill QR is unavailable", async () => {
    routes["GET /orders"] = () => [beOrder({ tableSessionId: "s1" })]
    routes["GET /payments/bills"] = () => ({ id: "b1", fingerprint: "f".repeat(64), status: "UNPAID", total: 50_000 })
    routes["POST /payments/bills/b1/payments/qr"] = () => { throw new ApiError(503, "down", "dependency_unavailable") }
    await expect(beOrdersApi.tablePayStart("A1", "PayOS")).rejects.toMatchObject({ status: 503 })
    routes["GET /payments/bills"] = () => ({ id: "b1", fingerprint: "f", status: "PAID" })
    await expect(beOrdersApi.tablePayStart("A1", "PayOS")).rejects.toMatchObject({ code: "dependency_unavailable" })
  })

  it("finds the session through the order detail and falls back to per-order QR", async () => {
    routes["GET /orders"] = () => [beOrder()]
    routes["GET /orders/qr/sessions"] = () => []
    routes["GET /orders/o1"] = () => ({})
    routes["POST /payments/transactions"] = () => ({ id: "tx9", status: "Pending" })
    const charges = await beOrdersApi.tablePayStart("A1", "VietQR")
    expect(charges.map((c) => c.id)).toEqual(["tx9"])
  })

  it("pays online with a simulated gateway and with a hosted one", async () => {
    let paid = false
    routes["GET /orders/o1"] = () => beOrder({ branchId: "b1", paymentStatus: paid ? "Paid" : "Unpaid" })
    routes["GET /payments/merchant-settings/available"] = () => [{ providerCode: "PayOS" }, { providerCode: "VietQR" }]
    routes["POST /payments/transactions"] = (c) => ({ id: "tx1", checkoutUrl: (c.body as any).providerCode === "PayOS" ? "https://pay.os/x" : "" })
    routes["POST /payments/transactions/tx1/simulate"] = () => { paid = true; return { status: "Succeeded" } }
    expect((await beOrdersApi.payOnline("o1", "success")).paymentStatus).toBe("Paid")
    expect(await beOrdersApi.hostedCheckout("o1")).toBe("https://pay.os/x")
    routes["GET /payments/merchant-settings/available"] = () => [{ providerCode: "VietQR" }]
    expect(await beOrdersApi.hostedCheckout("o1")).toBeNull()
    routes["GET /payments/merchant-settings/available"] = () => []
    await expect(beOrdersApi.payOnline("o1", "lost")).rejects.toMatchObject({ code: "payment.no_method" })
  })

  it("lists online payments to chase and looks one up", async () => {
    routes["GET /payments/transactions"] = (c) => (c.opts?.query?.status ? [{ orderId: "o1", method: "VietQR" }, { orderId: "o2", method: "Cash" }] : [{ id: "tx1" }])
    routes["GET /orders/o1"] = () => beOrder()
    expect((await beOrdersApi.payments()).map((o) => o.id)).toEqual(["o1"])
    for (const [s, expected] of [["Succeeded", "Success"], ["Expired", "Failed"], ["Pending", "Pending"]]) {
      routes["POST /payments/transactions/tx1/query"] = () => ({ status: s })
      expect((await beOrdersApi.lookup("o1")).providerStatus).toBe(expected)
    }
  })

  it("refunds through the order's transaction", async () => {
    routes["GET /payments/transactions"] = () => [{ id: "tx1" }]
    routes["POST /payments/transactions/tx1/refunds"] = () => ({})
    routes["GET /orders/o1"] = () => beOrder({ refundStatus: "Needed" })
    expect((await beOrdersApi.refund("o1", { amount: 1, reason: "x" })).paymentStatus).toBe("RefundPending")
    routes["GET /payments/transactions"] = () => []
    await expect(beOrdersApi.refund("o1", { amount: 1, reason: "x" })).rejects.toMatchObject({ status: 501 })
  })
})

describe("customer takeaway", () => {
  const day = () => {
    const start = new Date(); start.setDate(start.getDate() + 1); start.setHours(9, 0, 0, 0)
    const mk = (h: number, extra: Record<string, unknown>) => { const s = new Date(start); s.setHours(h); const e = new Date(s); e.setMinutes(15); return { startUtc: s.toISOString(), endUtc: e.toISOString(), ...extra } }
    return { start, body: { slotMinutes: 15, cutoffMinutes: 20, capacityPerSlot: 5, slots: [mk(9, { available: true, remaining: 3 }), mk(10, { available: false, locked: true }), mk(11, { available: false })] } }
  }

  it("reads pickup hours and checks slots", async () => {
    const d = day()
    routes["GET /orders/pickup-slots/available"] = () => d.body
    const info = await beOrdersApi.pickupInfo("b1")
    expect(info).toMatchObject({ open: "09:00", slotMinutes: 15, cutoffMinutes: 20, capacityPerSlot: 5 })
    const at = (h: number, m = 5) => { const x = new Date(d.start); x.setHours(h, m); return x.toISOString() }
    expect(await beOrdersApi.pickupCheck("b1", "bad")).toMatchObject({ ok: false })
    expect(await beOrdersApi.pickupCheck("b1", at(9))).toEqual({ ok: true, remaining: 3, message: null })
    expect((await beOrdersApi.pickupCheck("b1", at(10))).message).toContain("20 phút")
    expect((await beOrdersApi.pickupCheck("b1", at(11))).message).toContain("đầy")
    expect((await beOrdersApi.pickupCheck("b1", at(20))).message).toContain("không nhận")
    routes["GET /orders/pickup-slots/available"] = () => ({})
    expect(await beOrdersApi.pickupInfo("b1")).toMatchObject({ open: "07:00", close: "22:00", capacityPerSlot: 10 })
  })

  it("places a takeaway order on the slot start with an idempotency key", async () => {
    const d = day()
    routes["GET /orders/pickup-slots/available"] = () => d.body
    routes["POST /orders/pickup"] = () => beOrder({ type: "Takeaway" })
    const at = new Date(d.start); at.setMinutes(7)
    await beOrdersApi.placeTakeaway({ branchId: "b1", slot: at.toISOString(), lines: [] })
    const c = calls.find((x) => x.path === "/orders/pickup")!
    expect((c.body as any).slotStartUtc).toBe(d.body.slots[0]!.startUtc)
    expect(c.opts.headers["Idempotency-Key"]).toMatch(/[0-9a-f-]{36}/)
    at.setHours(22)
    await expect(beOrdersApi.placeTakeaway({ branchId: "b1", slot: at.toISOString(), lines: [] })).rejects.toMatchObject({ code: "pickup.slot_invalid" })
  })

  it("reads recommendations, my orders and cancels", async () => {
    routes["GET /orders/recommendations"] = () => ({ forYou: [{ productId: "p1", quantity: 2 }], bestSellers: [] })
    expect(await beOrdersApi.recommendations("b1")).toEqual({ forYou: [{ productId: "p1", quantity: 2 }], bestSellers: [] })
    routes["GET /orders/mine"] = () => ({ items: [beOrder()] })
    expect(await beOrdersApi.mine()).toHaveLength(1)
    routes["POST /orders/o1/cancel"] = () => ({})
    routes["GET /orders/o1"] = () => beOrder({ status: "Cancelled" })
    expect((await beOrdersApi.cancelMine("o1", { reason: "x" } as never)).status).toBe("Cancelled")
  })

  it("reads the public takeaway menu", async () => {
    routes["GET /menu/public/branches/b1/menu"] = () => ({ branchName: "Q1", categories: [{ name: "Cà phê", products: [{ id: "p1", name: "Đen", basePrice: 20_000, isAvailable: false }] }] })
    const m = await beOrdersApi.takeawayMenu("b1")
    expect(m.branchName).toBe("Q1")
    expect(m.products[0]).toMatchObject({ soldOut: true, price: 20_000 })
  })
})

describe("guest QR table", () => {
  beforeEach(() => {
    routes["POST /orders/qr/scan"] = () => ({ sessionToken: "sess-1" })
  })

  it("loads the table menu with brand and branch names", async () => {
    routes["GET /tables/public/qr/tok"] = () => ({ branchId: "b1", tenantId: "t1", tableCode: "A1" })
    routes["GET /identity/public/brands"] = () => [{ id: "t1", code: "caphenha" }]
    routes["GET /identity/branches/active"] = () => [{ id: "b1", name: "Quận 1" }]
    routes["GET /menu/public/branches/b1/menu"] = () => ({ categories: [] })
    const g = await beOrdersApi.guest("tok")
    expect(g).toMatchObject({ branchName: "Quận 1", tableCode: "A1", tenantSlug: "caphenha", branchId: "b1" })
  })

  it("places a guest order through the shared cart and rolls back on failure", async () => {
    let lines: string[] = []
    routes["GET /orders/qr/cart"] = () => ({ lines: lines.map((lineId) => ({ lineId })) })
    routes["POST /orders/qr/cart/items"] = (c) => { if ((c.body as any).productId === "bad") throw new ApiError(422, "x"); lines = [...lines, `l${lines.length}`]; return { lines: lines.map((lineId) => ({ lineId })) } }
    routes["DELETE /orders/qr/cart/items/l0"] = () => ({})
    routes["POST /orders/qr/checkout"] = () => ({ id: "o1", orderCode: "Q1", status: "Pending", paymentStatus: "Unpaid", finalAmount: 1, items: [{ productName: "x", quantity: 1, options: [{ optionId: "?", name: "Size L" }] }] })
    const o = await beOrdersApi.guestPlace("tok", [{ productId: "p1", qty: 1, note: "" } as never], "SALE")
    expect(o).toMatchObject({ source: "qr", channel: "dine-in" })
    expect(o.lines[0]!.size).toBe("Size L")
    expect(await guestSessionToken("tok")).toBe("sess-1")
    lines = []
    await expect(beOrdersApi.guestPlace("tok", [{ productId: "p1", qty: 1, note: "" }, { productId: "bad", qty: 1, note: "" }] as never)).rejects.toMatchObject({ status: 422 })
    expect(calls.some((c) => c.method === "DELETE")).toBe(true)
  })

  it("renews a closed session once and reads the bill with past sittings", async () => {
    sessionStorage.setItem("aicos.qr.session.tok", "old")
    let first = true
    routes["GET /orders/qr/session/bill"] = (c) => {
      if (first && c.opts.headers["X-Table-Session"] === "old") { first = false; throw new ApiError(410, "closed", "qr.session_closed") }
      return { tableCode: "A1", orders: [{ orderId: "o1", orderCode: "Q1", status: "Ready", paymentStatus: "Paid", finalAmount: 1, items: [] }] }
    }
    const orders = await beOrdersApi.guestOrders("tok")
    expect(orders.length).toBeGreaterThanOrEqual(1)
    expect(JSON.parse(sessionStorage.getItem("aicos.qr.past.tok")!)).toEqual(["old"])
    routes["POST /orders/qr/session/bill-request"] = () => ({})
    expect(await beOrdersApi.requestBill("tok", "Transfer")).toEqual({ ok: true })
  })

  it("pays the table's unpaid orders with the table access token", async () => {
    routes["POST /orders/qr/session/payment-access"] = () => ({ accessToken: "pa", branchId: "b1" })
    routes["GET /payments/merchant-settings/available"] = (c) => { expect(c.opts.headers.Authorization).toBe("Bearer pa"); return [{ providerCode: "VietQR" }] }
    expect(await beOrdersApi.guestPayMethods("tok")).toEqual([{ code: "VietQR", name: "VietQR" }])
    routes["GET /orders/qr/session/bill"] = () => ({ orders: [{ orderId: "o1", orderCode: "Q1", status: "Ready", paymentStatus: "Unpaid", finalAmount: 10 }, { orderId: "o2", status: "Cancelled", paymentStatus: "Unpaid" }] })
    routes["POST /payments/transactions"] = () => ({ id: "tx1", status: "Pending" })
    const charges = await beOrdersApi.guestPayStart("tok", "VietQR")
    expect(charges.map((c) => c.orderCode)).toEqual(["Q1"])
    routes["POST /payments/transactions/tx1/query"] = () => ({ id: "tx1", status: "Succeeded" })
    expect((await beOrdersApi.guestPayCheck("tok", charges[0]!)).state).toBe("Paid")
    routes["POST /payments/transactions/tx1/simulate"] = () => ({ id: "tx1", status: "Succeeded" })
    expect((await beOrdersApi.guestPaySimulate("tok", charges[0]!)).state).toBe("Paid")
  })
})
