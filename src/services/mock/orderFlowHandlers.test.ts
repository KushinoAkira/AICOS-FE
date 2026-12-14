/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
import { setupServer } from "msw/node"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { issueSession } from "./auth"
import * as db from "./db"
import * as fdb from "./floorDb"
import { floorHandlers } from "./floorHandlers"
import * as odb from "./orderDb"
import { orderHandlers } from "./orderHandlers"
import { voucherHandlers } from "./voucherMock"

Object.assign(globalThis, { window: globalThis.window ?? Object.assign(new EventTarget(), { location: { origin: "http://mock.test" } }) })

const server = setupServer(...floorHandlers, ...orderHandlers, ...voucherHandlers)
beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())

const BASE = "http://mock.test/api/v1"
const BRAND = "u2", MANAGER = "u3", BARISTA = "u4", CASHIER = "u5", CUSTOMER = "u6", CUSTOMER2 = "u7", MANAGER_TD = "u14"
type Opts = { as?: string; tenant?: string; branch?: string; body?: unknown }

async function call(method: string, path: string, o: Opts = {}) {
  const headers: Record<string, string> = {}
  if (o.as) headers.Authorization = `Bearer ${issueSession(db.users.find((u) => u.id === o.as)!).accessToken}`
  if (o.tenant) headers["X-Tenant"] = o.tenant
  if (o.branch) headers["X-Branch"] = o.branch
  if (o.body !== undefined) headers["Content-Type"] = "application/json"
  const res = await fetch(`${BASE}${path}`, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) })
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null }
}

const line = (productId: string, qty = 1, extra: Record<string, unknown> = {}) => ({ productId, qty, size: "M", sugar: "50%", ice: "Vừa", note: "", ...extra })
const tomorrowAt = (h: number) => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, 0, 0, 0); return d.toISOString() }

describe("dine-in ordering at the counter", () => {
  it("lists tables of the staff branch and adds a table with validation", async () => {
    const r = await call("GET", "/ordering/tables", { as: CASHIER })
    expect(r.json.every((t: any) => t.branchId === db.BRANCH_Q1)).toBe(true)
    expect((await call("POST", "/ordering/tables", { as: BRAND, body: { code: "Z1", seats: 2 } })).status).toBe(422)
    expect((await call("POST", "/ordering/tables", { as: MANAGER, body: { code: " ", seats: 2 } })).status).toBe(422)
    expect((await call("POST", "/ordering/tables", { as: MANAGER, body: { code: "a1", seats: 2 } })).status).toBe(409)
    const t = await call("POST", "/ordering/tables", { as: MANAGER, body: { code: "z9", seats: 4, floor: 2 } })
    expect(t.json.code).toBe("Z9")
    expect(t.json.floorId).toBe("fl-q1-2")
  })

  it("prices orders on the server and rejects bad carts", async () => {
    expect((await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "nope", lines: [line("p1")] } })).json.title).toBe("Không tìm thấy bàn")
    expect((await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t1", lines: [] } })).status).toBe(422)
    expect((await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t1", lines: [line("p9")] } })).status).toBe(422)
    expect((await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t1", lines: [line("p5")] } })).json.title).toContain("đã hết")
    expect((await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t1", lines: [line("p1", 21)] } })).status).toBe(422)
    const o = await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t1", lines: [line("p1", 2, { toppings: ["Kem cheese", "không có"] })] } })
    expect(o.status).toBe(200)
    expect(o.json.lines[0].unitPrice).toBe(35_000 + 5_000 + 12_000)
    expect(o.json.total).toBe(2 * 52_000)
    expect(o.json.lines[0].toppings).toEqual(["Kem cheese"])
  })

  it("walks an order through legal status transitions only", async () => {
    const o = (await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t2", lines: [line("p2")] } })).json
    expect((await call("POST", `/ordering/orders/${o.id}/status`, { as: BARISTA, body: { status: "Ready" } })).status).toBe(409)
    expect((await call("POST", `/ordering/orders/${o.id}/status`, { as: BARISTA, body: { status: "Preparing" } })).json.status).toBe("Preparing")
    expect((await call("POST", `/ordering/orders/${o.id}/status`, { as: BARISTA, body: { status: "Unfulfillable" } })).status).toBe(422)
    expect((await call("POST", `/ordering/orders/${o.id}/status`, { as: BARISTA, body: { status: "Ready" } })).json.status).toBe("Ready")
    expect((await call("POST", "/ordering/orders/none/status", { as: BARISTA, body: { status: "Ready" } })).status).toBe(404)
    expect((await call("GET", "/ordering/orders", { as: CASHIER })).json.some((x: any) => x.id === o.id)).toBe(true)
  })

  it("collects a table in cash and closes it", async () => {
    expect((await call("POST", "/ordering/tables/A3/complete", { as: CASHIER })).status).toBe(409)
    await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t3", lines: [line("p2")] } })
    expect((await call("POST", "/ordering/tables/A3/complete", { as: CASHIER })).json.title).toBe("Bàn chưa thanh toán xong")
    expect((await call("POST", "/ordering/tables/A3/pay", { as: CASHIER, body: { received: 1_000 } })).status).toBe(422)
    const paid = await call("POST", "/ordering/tables/A3/pay", { as: CASHIER, body: { received: 50_000 } })
    expect(paid.json.change).toBe(50_000 - 34_000)
    expect((await call("POST", "/ordering/tables/A3/pay", { as: CASHIER, body: { received: 50_000 } })).status).toBe(409)
    expect((await call("POST", "/ordering/tables/zz/pay", { as: CASHIER, body: { received: 1 } })).status).toBe(404)
    expect((await call("POST", "/ordering/tables/A3/complete", { as: CASHIER })).json.completed).toBe(1)
    expect((await call("POST", "/ordering/tables/zz/complete", { as: CASHIER })).status).toBe(404)
  })

  it("pays single orders in cash or online", async () => {
    const o = (await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t4", lines: [line("p2")] } })).json
    expect((await call("POST", `/ordering/orders/${o.id}/pay-cash`, { as: CASHIER, body: { received: 10 } })).status).toBe(422)
    expect((await call("POST", `/ordering/orders/${o.id}/pay-cash`, { as: CASHIER, body: { received: 40_000 } })).json.change).toBe(6_000)
    expect((await call("POST", `/ordering/orders/${o.id}/pay-cash`, { as: CASHIER, body: { received: 0 } })).json.change).toBe(0)
    expect((await call("POST", "/ordering/orders/none/pay-cash", { as: CASHIER, body: {} })).status).toBe(404)
    const o2 = (await call("POST", "/ordering/orders", { as: CASHIER, body: { tableId: "t5", lines: [line("p2")] } })).json
    expect((await call("POST", `/ordering/orders/${o2.id}/confirm-online`, { as: CASHIER })).json.ok).toBe(true)
    expect(odb.orders.find((x) => x.id === o2.id)!.paymentMethod).toBe("online")
    expect((await call("POST", "/ordering/orders/none/confirm-online", { as: CASHIER })).status).toBe(404)
  })
})

describe("guest QR ordering", () => {
  it("serves the table menu and takes guest orders", async () => {
    const menu = await call("GET", "/ordering/guest/tbl-a2")
    expect(menu.json.tableCode).toBe("A2")
    expect(menu.json.products.find((p: any) => p.id === "p5").soldOut).toBe(true)
    expect((await call("GET", "/ordering/guest/bad")).status).toBe(404)
    const o = await call("POST", "/ordering/guest/tbl-b3/orders", { as: CUSTOMER, body: { lines: [line("p1")] } })
    expect(o.json.source).toBe("qr")
    expect(o.json.customerId).toBe(CUSTOMER)
    expect((await call("POST", "/ordering/guest/tbl-b3/orders", { body: { lines: [] } })).status).toBe(422)
    expect((await call("POST", "/ordering/guest/bad/orders", { body: { lines: [] } })).status).toBe(404)
    expect((await call("GET", "/ordering/guest/tbl-b3/orders")).json).toHaveLength(1)
    expect((await call("GET", "/ordering/guest/bad/orders")).status).toBe(404)
  })

  it("requests the bill only for a table with orders", async () => {
    expect((await call("POST", "/ordering/guest/tbl-t1/bill")).status).toBe(409)
    expect((await call("POST", "/ordering/guest/tbl-b3/bill")).json.ok).toBe(true)
    expect(odb.tables.find((t) => t.id === "t6")!.billRequested).toBe(true)
    expect((await call("POST", "/ordering/guest/bad/bill")).status).toBe(404)
  })
})

describe("takeaway ordering", () => {
  it("serves the menu and pickup rules to customers of an active brand", async () => {
    expect((await call("GET", "/ordering/takeaway/menu", { as: CASHIER })).status).toBe(403)
    expect((await call("GET", "/ordering/takeaway/menu", { as: CUSTOMER, tenant: "highlanddemo" })).status).toBe(403)
    expect((await call("GET", `/ordering/takeaway/menu?branchId=${db.BRANCH_TD}`, { as: CUSTOMER })).json.branchId).toBe(db.BRANCH_TD)
    expect((await call("GET", "/ordering/takeaway/info", { as: CUSTOMER })).json.open).toBe("07:00")
  })

  it("checks pickup slots against hours, cut-off and capacity", async () => {
    expect((await call("GET", "/ordering/takeaway/check?at=bad", { as: CUSTOMER })).json.ok).toBe(false)
    expect((await call("GET", `/ordering/takeaway/check?at=${encodeURIComponent(tomorrowAt(3))}`, { as: CUSTOMER })).json.message).toContain("Quán chỉ mở")
    const soon = new Date(); soon.setMinutes(soon.getMinutes() + 1)
    if (soon.getHours() >= 7 && soon.getHours() < 22) expect((await call("GET", `/ordering/takeaway/check?at=${encodeURIComponent(soon.toISOString())}`, { as: CUSTOMER })).json.message).toContain("ít nhất")
    expect((await call("GET", `/ordering/takeaway/check?at=${encodeURIComponent(tomorrowAt(10))}`, { as: CUSTOMER })).json).toMatchObject({ ok: true, remaining: 8 })
  })

  it("places, pays, cancels and refunds takeaway orders", async () => {
    const slot = tomorrowAt(11)
    expect((await call("POST", "/ordering/takeaway", { as: CUSTOMER, body: { slot: tomorrowAt(2), lines: [line("p1")] } })).status).toBe(409)
    expect((await call("POST", "/ordering/takeaway", { as: CUSTOMER, body: { slot, lines: [] } })).status).toBe(422)
    expect((await call("POST", "/ordering/takeaway", { as: CUSTOMER, body: { slot, lines: [line("zz")] } })).status).toBe(422)
    expect((await call("POST", "/ordering/takeaway", { as: CUSTOMER, body: { slot, lines: [line("p5")] } })).status).toBe(422)
    const o = (await call("POST", "/ordering/takeaway", { as: CUSTOMER, body: { slot, lines: [line("p1", 2)] } })).json
    expect(o).toMatchObject({ channel: "takeaway", status: "PendingPayment", total: 80_000 })

    expect((await call("POST", `/ordering/orders/${o.id}/pay-online`, { as: CUSTOMER2, body: { outcome: "success" } })).status).toBe(403)
    expect((await call("POST", "/ordering/orders/none/pay-online", { as: CUSTOMER, body: {} })).status).toBe(404)
    expect((await call("POST", `/ordering/orders/${o.id}/pay-online`, { as: CUSTOMER, body: { outcome: "failed" } })).json.paymentStatus).toBe("Failed")
    expect((await call("GET", "/ordering/payments", { as: CASHIER })).json.some((x: any) => x.id === o.id)).toBe(true)
    expect((await call("POST", `/ordering/orders/${o.id}/pay-online`, { as: CUSTOMER, body: { outcome: "lost" } })).json.paymentStatus).toBe("Failed")
    const looked = await call("POST", `/ordering/orders/${o.id}/payment-lookup`, { as: CASHIER })
    expect(looked.json.providerStatus).toBe("Success")
    expect(looked.json.order.paymentStatus).toBe("Paid")
    expect((await call("POST", `/ordering/orders/${o.id}/pay-online`, { as: CUSTOMER, body: { outcome: "success" } })).json.paymentStatus).toBe("Paid")
    expect((await call("POST", "/ordering/orders/none/payment-lookup", { as: CASHIER })).status).toBe(404)

    expect((await call("POST", `/ordering/orders/${o.id}/refund`, { as: CASHIER, body: { amount: 10_000, reason: " " } })).status).toBe(422)
    expect((await call("POST", `/ordering/orders/${o.id}/refund`, { as: CASHIER, body: { amount: 999_999, reason: "lỗi" } })).status).toBe(422)
    expect((await call("POST", `/ordering/orders/${o.id}/refund`, { as: CASHIER, body: { amount: 10_000, reason: "lỗi" } })).json.paymentStatus).toBe("RefundPending")
    expect((await call("POST", `/ordering/orders/${o.id}/refund`, { as: CASHIER, body: { amount: 1, reason: "lỗi" } })).status).toBe(409)
    expect((await call("POST", "/ordering/orders/none/refund", { as: CASHIER, body: {} })).status).toBe(404)

    const o2 = (await call("POST", "/ordering/takeaway", { as: CUSTOMER, body: { slot, lines: [line("p2")] } })).json
    expect((await call("POST", `/ordering/orders/${o2.id}/cancel`, { as: CUSTOMER2 })).status).toBe(403)
    expect((await call("POST", `/ordering/orders/${o2.id}/cancel`, { as: CUSTOMER })).json.status).toBe("Cancelled")
    expect((await call("POST", `/ordering/orders/${o2.id}/cancel`, { as: CUSTOMER })).status).toBe(409)
    expect((await call("POST", "/ordering/orders/none/cancel", { as: CUSTOMER })).status).toBe(404)
    expect((await call("GET", "/ordering/mine", { as: CUSTOMER })).json.map((x: any) => x.id)).toEqual(expect.arrayContaining([o.id, o2.id]))
  })

  it("quotes demo vouchers", async () => {
    const r = await call("POST", "/ordering/vouchers/validate", { as: CUSTOMER, body: { code: "WELCOME10", amount: 100_000 } })
    expect(r.status).toBeLessThan(500)
  })
})

describe("staff shifts, replacements and cash closing", () => {
  const today = new Date()
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

  it("schedules shifts for managers only and blocks the past and duplicates", async () => {
    expect((await call("GET", "/staff/shifts", { as: CASHIER })).status).toBe(403)
    expect((await call("GET", "/staff/shifts", { as: MANAGER })).json.length).toBeGreaterThanOrEqual(6)
    expect((await call("POST", "/staff/shifts", { as: MANAGER, body: { date: "2000-01-01", period: "morning", userId: "u5" } })).status).toBe(422)
    expect((await call("POST", "/staff/shifts", { as: MANAGER, body: { date: ymd(today), period: "morning", userId: "u5" } })).status).toBe(409)
    const s = await call("POST", "/staff/shifts", { as: MANAGER, body: { date: ymd(today), period: "evening", userId: "u4" } })
    expect(s.json.userName).toBe("Pha chế Minh")
    expect((await call("DELETE", `/staff/shifts/${s.json.id}`, { as: MANAGER })).json.ok).toBe(true)
    expect((await call("DELETE", "/staff/shifts/none", { as: MANAGER })).status).toBe(404)
  })

  it("checks in and out of today's shift once", async () => {
    const mine = (await call("GET", "/staff/my-shifts", { as: CASHIER })).json
    const todayShift = mine.find((s: any) => s.date === ymd(today))
    const later = mine.find((s: any) => s.date !== ymd(today))
    expect((await call("POST", `/staff/shifts/${later.id}/check-in`, { as: CASHIER })).status).toBe(409)
    expect((await call("POST", `/staff/shifts/${todayShift.id}/check-out`, { as: CASHIER })).json.title).toBe("Bạn chưa vào ca")
    expect((await call("POST", `/staff/shifts/${todayShift.id}/check-in`, { as: CASHIER })).json.checkInAtUtc).toBeTruthy()
    expect((await call("POST", `/staff/shifts/${todayShift.id}/check-in`, { as: CASHIER })).status).toBe(409)
    expect((await call("POST", `/staff/shifts/${todayShift.id}/check-out`, { as: CASHIER })).json.checkOutAtUtc).toBeTruthy()
    expect((await call("POST", `/staff/shifts/${todayShift.id}/check-out`, { as: CASHIER })).status).toBe(409)
    expect((await call("POST", "/staff/shifts/none/check-in", { as: CASHIER })).status).toBe(404)
    expect((await call("POST", "/staff/shifts/none/check-out", { as: CASHIER })).status).toBe(404)
    expect((await call("DELETE", `/staff/shifts/${todayShift.id}`, { as: MANAGER })).status).toBe(409)
  })

  it("runs a replacement request from request to approval", async () => {
    const shift = (await call("GET", "/staff/my-shifts", { as: BARISTA })).json.at(-1)
    expect((await call("POST", "/staff/replacements", { as: BARISTA, body: { shiftId: shift.id, reason: " " } })).status).toBe(422)
    expect((await call("POST", "/staff/replacements", { as: BARISTA, body: { shiftId: "none", reason: "ốm" } })).status).toBe(404)
    const r = (await call("POST", "/staff/replacements", { as: BARISTA, body: { shiftId: shift.id, reason: "ốm" } })).json
    expect((await call("POST", "/staff/replacements", { as: BARISTA, body: { shiftId: shift.id, reason: "ốm" } })).status).toBe(409)
    expect((await call("POST", `/staff/replacements/${r.id}/apply`, { as: BARISTA })).json.title).toBe("Đây là ca của bạn")
    expect((await call("POST", `/staff/replacements/${r.id}/apply`, { as: "u12" })).json.applied).toBe(true)
    expect((await call("POST", `/staff/replacements/${r.id}/apply`, { as: "u12" })).status).toBe(409)
    expect((await call("GET", "/staff/replacements", { as: "u12" })).json[0].applicants).toHaveLength(1)
    expect((await call("POST", `/staff/replacements/${r.id}/approve`, { as: MANAGER, body: { userId: "u4" } })).status).toBe(422)
    expect((await call("POST", `/staff/replacements/${r.id}/approve`, { as: MANAGER, body: { userId: "u13" } })).status).toBe(422)
    expect((await call("POST", `/staff/replacements/${r.id}/approve`, { as: MANAGER, body: { userId: "u12" } })).json.status).toBe("filled")
    expect((await call("POST", `/staff/replacements/${r.id}/approve`, { as: MANAGER, body: { userId: "u12" } })).status).toBe(409)
    expect((await call("POST", `/staff/replacements/${r.id}/apply`, { as: "u13" })).status).toBe(409)
  })

  it("closes cash once a day and requires a reason for a variance", async () => {
    const exp = (await call("GET", "/staff/cash/expected", { as: CASHIER })).json
    expect(exp.closed).toBe(false)
    expect((await call("POST", "/staff/cash/close", { as: CASHIER, body: { counted: exp.expected + 1, reason: " " } })).status).toBe(422)
    const c = await call("POST", "/staff/cash/close", { as: CASHIER, body: { counted: exp.expected, reason: "" } })
    expect(c.json.variance).toBe(0)
    expect((await call("POST", "/staff/cash/close", { as: CASHIER, body: { counted: 0, reason: "x" } })).status).toBe(409)
    expect((await call("GET", "/staff/cash/closings", { as: CASHIER })).json).toHaveLength(1)
    expect((await call("GET", "/staff/cash/expected", { as: CASHIER })).json.closed).toBe(true)
  })
})

describe("customer loyalty, notifications and feedback", () => {
  it("derives loyalty points and refuses redeeming without enough points", async () => {
    const me = (await call("GET", "/loyalty/me", { as: CUSTOMER2 })).json
    expect(me.points).toBe(120)
    const redeemed = await call("POST", "/loyalty/redeem", { as: CUSTOMER2 })
    expect(redeemed.json.points).toBe(20)
    expect(redeemed.json.vouchers).toHaveLength(1)
    expect((await call("POST", "/loyalty/redeem", { as: CUSTOMER2 })).status).toBe(409)
    expect((await call("GET", "/loyalty/hunts", { as: CUSTOMER2 })).json).toEqual([])
    expect((await call("POST", "/loyalty/hunts/x/claim", { as: CUSTOMER2 })).status).toBe(404)
  })

  it("lists order notifications and marks them read", async () => {
    const before = (await call("GET", "/notifications/mine", { as: CUSTOMER })).json
    expect(before.length).toBeGreaterThan(0)
    expect(before.some((n: any) => !n.read)).toBe(true)
    await call("POST", "/notifications/read-all", { as: CUSTOMER })
    expect((await call("GET", "/notifications/mine", { as: CUSTOMER })).json.every((n: any) => n.read)).toBe(true)
  })

  it("accepts feedback only for picked-up orders once", async () => {
    const o = odb.orders.find((x) => x.customerId === CUSTOMER && x.channel === "takeaway" && x.status !== "Cancelled")!
    expect((await call("POST", "/feedback", { as: CUSTOMER, body: { orderId: o.id, rating: 5, comment: "ok" } })).status).toBe(409)
    o.status = "PickedUp"
    expect((await call("GET", "/feedback/pending", { as: CUSTOMER })).json.some((x: any) => x.id === o.id)).toBe(true)
    expect((await call("POST", "/feedback", { as: CUSTOMER, body: { orderId: o.id, rating: 9, comment: "ok" } })).status).toBe(422)
    expect((await call("POST", "/feedback", { as: CUSTOMER, body: { orderId: o.id, rating: 4, comment: " ngon " } })).json.comment).toBe("ngon")
    expect((await call("POST", "/feedback", { as: CUSTOMER, body: { orderId: o.id, rating: 4, comment: "x" } })).status).toBe(409)
    expect((await call("GET", "/feedback/mine", { as: CUSTOMER })).json).toHaveLength(1)
    expect((await call("GET", "/feedback/branch", { as: BRAND })).json.length).toBeGreaterThanOrEqual(5)
  })

  it("analyses feedback sentiment and recommends menu items", async () => {
    const a = await call("POST", "/ai/feedback/analyze", { as: BRAND, body: { texts: ["Nhân viên thái độ khó chịu", "Quán sạch, nhạc êm"] } })
    expect(a.json.items[0].sentiment).toBe("NEGATIVE")
    expect(a.json.items[0].aspects).toContain("Phục vụ")
    expect(a.json.items[1].sentiment).toBe("POSITIVE")
    const rec = await call("POST", "/ai/recommendations", { as: CUSTOMER, body: { k: 2 } })
    expect(rec.json.items).toHaveLength(2)
    const snap = await call("POST", "/ai/recommendations", { as: CUSTOMER, body: { menuItems: [{ id: "x", name: "X" }] } })
    expect(snap.json.items[0]).toMatchObject({ productId: "x", price: 0 })
  })

  it("answers the menu assistant by intent and rate-limits it", async () => {
    const ask = (message: string, menuItems?: unknown) => call("POST", "/ai/chat", { body: { message, menuItems } })
    expect((await ask("ít ngọt thôi")).json.reply).toContain("đường")
    expect((await ask("món không đắng")).json.suggestions.length).toBeGreaterThanOrEqual(0)
    expect((await ask("có bánh ăn kèm không")).json.reply).toContain("gọi kèm")
    expect((await ask("trà mát")).json.reply).toContain("mát")
    expect((await ask("cà phê cho tỉnh", [{ id: "c", name: "Cà phê muối", category: "Cà phê" }])).json.suggestions[0].productId).toBe("c")
    expect((await ask("xin chào")).json.reply).toContain("Mình chỉ tư vấn")
    expect((await ask(" ")).status).toBe(422)
    expect((await ask("lỗi ai")).status).toBe(503)
    expect((await ask("thêm")).status).toBe(429)
  }, 20_000)
})

describe("floor plans", () => {
  it("serves the public guest map", async () => {
    const r = await call("GET", `/tables/public/branches/${db.BRANCH_Q1}/floor-plan`)
    expect(r.json.areas).toHaveLength(2)
    expect(r.json.areas[0].tables[0].positionX).not.toBeNull()
    expect((await call("GET", "/tables/public/branches/none/floor-plan")).status).toBe(404)
  })

  it("scopes floor lists by role and branch", async () => {
    expect((await call("GET", "/floors")).status).toBe(401)
    expect((await call("GET", "/floors", { as: CASHIER })).json.map((f: any) => f.id)).toEqual(["fl-q1-1", "fl-q1-2"])
    expect((await call("GET", `/floors?branchId=${db.BRANCH_TD}`, { as: CASHIER })).json.code).toBe("branch_forbidden")
    expect((await call("GET", "/floors", { as: BRAND })).json.code).toBe("branch_required")
    expect((await call("GET", `/floors?branchId=${db.BRANCH_TD}`, { as: BRAND })).json).toHaveLength(1)
    expect((await call("GET", `/floors?branchId=${db.BRANCH_MAY}`, { as: BRAND })).status).toBe(403)
  })

  it("lets a branch manager create, rename and delete a floor", async () => {
    expect((await call("POST", "/floors", { as: BRAND, body: { name: "x" } })).status).toBe(403)
    expect((await call("POST", "/floors", { as: MANAGER, body: { name: " " } })).status).toBe(422)
    const f = (await call("POST", "/floors", { as: MANAGER, body: { name: "Sân thượng", level: 3 } })).json
    expect(f).toMatchObject({ level: 3, widthUnits: 400, heightUnits: 280, branchId: db.BRANCH_Q1 })
    expect((await call("PUT", `/floors/${f.id}`, { as: MANAGER, body: { name: "Tầng 3", sortOrder: 5, level: 0 } })).json).toMatchObject({ name: "Tầng 3", sortOrder: 5, level: 3 })
    expect((await call("PUT", "/floors/none", { as: MANAGER, body: {} })).status).toBe(404)
    expect((await call("PUT", `/floors/${f.id}`, { as: MANAGER_TD, body: {} })).status).toBe(404)
    expect((await call("DELETE", `/floors/${f.id}`, { as: MANAGER })).status).toBe(204)
    expect((await call("DELETE", `/floors/${f.id}`, { as: MANAGER })).status).toBe(404)
  })

  it("reads published and draft layouts with role limits", async () => {
    expect((await call("GET", "/floors/fl-q1-1/layout", { as: CASHIER })).json.status).toBe("Published")
    expect((await call("GET", "/floors/fl-q1-1/layout?status=draft", { as: CASHIER })).status).toBe(403)
    expect((await call("GET", "/floors/fl-q1-1/layout?status=draft", { as: MANAGER })).json.status).toBe("Draft")
    expect((await call("GET", "/floors/fl-td-1/layout", { as: CASHIER })).status).toBe(403)
    expect((await call("GET", "/floors/none/layout", { as: CASHIER })).status).toBe(404)
    expect((await call("GET", "/floors/fl-td-1/layout", { as: BRAND })).status).toBe(200)
  })

  it("saves a draft with optimistic concurrency and table checks, then publishes", async () => {
    const draft = (await call("GET", "/floors/fl-q1-1/layout?status=draft", { as: MANAGER })).json
    expect((await call("PUT", "/floors/fl-q1-1/layout", { as: MANAGER, body: { expectedVersion: draft.version - 1, layout: draft.layout } })).json.code).toBe("version_conflict")
    expect((await call("PUT", "/floors/fl-q1-1/layout", { as: MANAGER, body: { expectedVersion: draft.version, layout: { nope: 1 } } })).json.code).toBe("layout_invalid")
    const missing = { ...draft.layout, elements: draft.layout.elements.filter((e: any) => e.type !== "table" || e.tableId !== "t3") }
    expect((await call("PUT", "/floors/fl-q1-1/layout", { as: MANAGER, body: { expectedVersion: draft.version, layout: missing } })).json.title).toContain("A3")
    const saved = await call("PUT", "/floors/fl-q1-1/layout", { as: MANAGER, body: { expectedVersion: draft.version, layout: draft.layout } })
    expect(saved.json.version, JSON.stringify(saved.json).slice(0, 600)).toBe(draft.version + 1)
    expect((await call("PUT", "/floors/fl-td-1/layout", { as: MANAGER, body: {} })).status).toBe(404)
    const pub = await call("POST", "/floors/fl-q1-1/publish", { as: MANAGER })
    expect(pub.json.version).toBe(draft.version + 1)
    expect(fdb.floorAudit[0].action).toBe("publish")
    expect((await call("POST", "/floors/none/publish", { as: MANAGER })).status).toBe(404)
  })

  it("manages tables on a floor", async () => {
    expect((await call("GET", "/floors/fl-q1-1/tables", { as: CASHIER })).json).toHaveLength(3)
    expect((await call("GET", "/floors/fl-td-1/tables", { as: CASHIER })).status).toBe(403)
    expect((await call("POST", "/floors/fl-q1-1/tables", { as: MANAGER, body: { code: " " } })).status).toBe(422)
    expect((await call("POST", "/floors/fl-q1-1/tables", { as: MANAGER, body: { code: "a1" } })).json.code).toBe("duplicate_code")
    const t = (await call("POST", "/floors/fl-q1-1/tables", { as: MANAGER, body: { code: "A9", seats: 99 } })).json
    expect(t.seats).toBe(20)
    expect((await call("PATCH", `/tables/${t.id}`, { as: MANAGER, body: { code: "A1" } })).status).toBe(422)
    expect((await call("PATCH", `/tables/${t.id}`, { as: MANAGER, body: { code: " " } })).status).toBe(422)
    expect((await call("PATCH", `/tables/${t.id}`, { as: MANAGER, body: { code: "A8", seats: 4 } })).json).toMatchObject({ code: "A8", seats: 4 })
    expect((await call("PATCH", "/tables/none", { as: MANAGER, body: {} })).status).toBe(404)
    const regen = await call("POST", `/tables/${t.id}/qr/regenerate`, { as: MANAGER })
    expect(regen.status).toBeLessThan(500)
    expect((await call("DELETE", `/tables/${t.id}`, { as: MANAGER })).status).toBeLessThan(500)
  })

  it("protects tables that have an open session", async () => {
    const open = odb.orders.find((o) => o.tableId === "t1" && !o.completedAtUtc)
    expect(open).toBeTruthy()
    expect((await call("PATCH", "/tables/t1", { as: MANAGER, body: { code: "A1X" } })).json.code).toBe("open_session")
    expect((await call("PATCH", "/tables/t1", { as: MANAGER, body: { isActive: false } })).status).toBe(409)
    expect((await call("DELETE", "/floors/fl-q1-1", { as: MANAGER })).json.code).toBe("open_session")
  })
})
