/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { seatingStore } from "../../seatingStore"
import { ApiError, http } from "../http"
import { tokenStore } from "../tokenStore"
import { beSessionOpsApi as api } from "./sessionOps"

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
  tokenStore.set({ accessToken: "a", accessTokenExpiresAtUtc: "2099", refreshToken: "r", refreshTokenExpiresAtUtc: "2099", user: { id: "u", role: "Cashier" } } as never)
})
afterEach(() => { vi.restoreAllMocks(); tokenStore.clear() })

const fail = (status: number, code?: string) => () => { throw new ApiError(status, "x", code) }

describe("sessions", () => {
  it("maps sessions, filters pending bills and finds one by table", async () => {
    sessionStorage.setItem("aicos.branchId", "b1")
    routes["GET /orders/qr/sessions"] = () => ({ items: [
      { id: "s1", branchId: "b1", tableId: "t1", tableCode: "A1", status: "Open", orders: 2, due: 50, billRequestedAtUtc: "t", billRequestedMethod: "Cash" },
      { id: "s2", tableCode: "A2", status: "Closed", orderCount: 1, due: 10, billRequestedMethod: "Card" },
      { id: "s3", tableCode: "A3", status: "Open", due: 0 },
    ] })
    const list = await api.sessions()
    expect(calls[0]!.opts.query).toEqual({ branchId: "b1" })
    expect(list[0]).toMatchObject({ status: "Open", orderCount: 2, billRequestedMethod: "Cash" })
    expect(list[1]).toMatchObject({ status: "Closed", orderCount: 1, billRequestedMethod: null, billRequestedAtUtc: null })
    expect(await api.pendingBills("b9")).toEqual([{ sessionId: "s1", tableCode: "A1", tableId: "t1", due: 50, openedAtUtc: "", billRequested: true, billMethod: "Cash" }])
    expect(calls.at(-1)!.opts.query).toEqual({ branchId: "b9" })
    expect((await api.sessionByTable("A3"))!.id).toBe("s3")
    expect(await api.sessionByTable("ZZ")).toBeNull()
  })

  it("answers an empty list when the feature is off and rethrows other errors", async () => {
    routes["GET /orders/qr/sessions"] = fail(503)
    expect(await api.sessions()).toEqual([])
    expect(calls[0]!.opts.query).toEqual({})
    routes["GET /orders/qr/sessions"] = fail(500)
    await expect(api.sessions()).rejects.toBeInstanceOf(ApiError)
  })
})

describe("bill", () => {
  it("reads the session bill from payments", async () => {
    routes["GET /payments/bills"] = () => ({
      id: "bill1", sessionId: "s1", branchId: "b1", fingerprint: "fp", status: "unpaid", qrAvailable: true, qrProviderCode: "PAYOS",
      quote: { total: 90, discount: 10, tableCode: "A1", lines: [{ orderCode: "O1", productName: "Trà", qty: 2, unitPrice: 45 }] },
      payment: { id: "p1", method: "Cash", status: "Pending", amount: 90, change: 0 },
    })
    const b = await api.bill("s1")
    expect(b).toMatchObject({ mode: "session-bill", billId: "bill1", status: "UNPAID", subtotal: 100, discount: 10, total: 90, paid: 0, due: 90, canCollect: true, qrProviderCode: "PAYOS" })
    expect(b.lines[0]).toEqual({ orderCode: "O1", name: "Trà", qty: 2, unitPrice: 45, total: 90 })
    expect(b.payment).toEqual({ id: "p1", method: "Cash", status: "Pending", amount: 90, checkoutUrl: null, change: 0 })
  })

  it("treats a paid bill as settled and a reconciling one as not collectable", async () => {
    routes["GET /payments/bills"] = () => ({ id: "b", status: "PAID", total: 50, lines: [{ name: "x", quantity: 1, unitPrice: 50, total: 50 }] })
    expect(await api.bill("s1")).toMatchObject({ paid: 50, due: 0, canCollect: false, payment: null, fingerprint: null })
    routes["GET /payments/bills"] = () => ({ id: "b", status: "DRAFT", total: 50, needsReconciliation: true })
    expect((await api.bill("s1")).canCollect).toBe(false)
  })

  it("falls back to the ordering bill for legacy tables", async () => {
    routes["GET /payments/bills"] = fail(409, "billing.legacy_payment")
    routes["GET /orders/qr/sessions/s1/bill"] = () => ({
      branchId: "b1", tableCode: "A1", total: 100, paid: 100,
      orders: [{ orderCode: "O1", items: [{ productName: "Cà phê", quantity: 2, unitPrice: 50, size: "M", toppings: ["a"], note: "ít" }] }],
    })
    const b = await api.bill("s1")
    expect(b).toMatchObject({ mode: "order-pay", status: "PAID", due: 0, canCollect: false, branchId: "b1" })
    expect(b.lines[0]).toMatchObject({ total: 100, size: "M", toppings: ["a"], note: "ít", sugar: undefined })
  })

  it("derives the bill from the table row, or says it is unavailable", async () => {
    routes["GET /payments/bills"] = () => ({})
    routes["GET /orders/qr/sessions/s1/bill"] = fail(501)
    const table = {
      code: "A1", branchId: "b1",
      orders: [
        { code: "O1", total: 40, paymentStatus: "Unpaid", lines: [{ name: "x", qty: 2, unitPrice: 20 }] },
        { code: "O2", total: 30, paymentStatus: "Paid", lines: [] },
      ],
    } as never
    expect(await api.bill("s1", table)).toMatchObject({ mode: "order-pay", due: 40, paid: 30, total: 70, status: "UNPAID", canCollect: true })
    expect(await api.bill("s1")).toMatchObject({ status: "UNAVAILABLE", unavailable: true })
    routes["GET /payments/bills"] = fail(500)
    await expect(api.bill("s1")).rejects.toBeInstanceOf(ApiError)
  })

  it("never calls the server for locally held seats", async () => {
    expect(await api.bill("local-B2")).toMatchObject({ tableCode: "B2", due: 0, qrAvailable: false })
    const table = { code: "B2", branchId: "b1", orders: [{ code: "O", total: 10, paymentStatus: "Paid", lines: [] }] } as never
    expect(await api.bill("mock-session-B2", table)).toMatchObject({ status: "PAID", paid: 10 })
    expect(calls).toHaveLength(0)
  })
})

describe("payments", () => {
  it("collects cash on the session bill with a stable idempotency key", async () => {
    routes["POST /payments/bills/bill1/payments/cash"] = (c) => ({ id: "bill1", status: "PAID", total: c.body.amountTendered })
    const b = await api.payCash("s1", { billId: "bill1", fingerprint: "fp", received: 100, tableCode: "A1" } as never)
    expect(b.status).toBe("PAID")
    expect(calls[0]!.opts.headers["Idempotency-Key"]).toBe("cash-fp-100")
    routes["POST /payments/bills/bill1/payments/cash"] = fail(400)
    await expect(api.payCash("s1", { billId: "bill1", fingerprint: "fp", received: 1, tableCode: "A1" } as never)).rejects.toBeInstanceOf(ApiError)
  })

  it("starts a session QR and reads the bank details", async () => {
    routes["POST /payments/bills/bill1/payments/qr"] = () => ({
      quote: { tableCode: "A1", total: 90 },
      payment: { id: "p1", status: "Succeeded", checkoutUrl: "u", transactionRef: "ref", bankQrPayload: "000201", bankName: "VCB" },
    })
    const [c] = await api.payQrStart("s1", { billId: "bill1", fingerprint: "fp", provider: "PAYOS", tableCode: "A1" } as never)
    expect(c).toMatchObject({ id: "p1", orderCode: "A1", amount: 90, state: "Paid", bankQrFormat: "VietQR-EMV", bankName: "VCB", accountName: null, billId: "bill1" })
    expect(calls[0]!.opts.headers["Idempotency-Key"]).toBe("qr-fp-PAYOS")
  })

  it("loads the bill first when the caller has no credentials, and explains a missing PayOS", async () => {
    routes["GET /payments/bills"] = () => ({ id: "bill2", fingerprint: "f2", status: "UNPAID", total: 5 })
    routes["POST /payments/bills/bill2/payments/qr"] = fail(503)
    await expect(api.payQrStart("s1", { provider: "PAYOS", tableCode: "A1" } as never)).rejects.toThrow(/PayOS/)
    routes["POST /payments/bills/bill2/payments/qr"] = fail(422)
    await expect(api.payQrStart("s1", { provider: "PAYOS", tableCode: "A1" } as never)).rejects.toMatchObject({ status: 422 })
  })
})

describe("session lifecycle", () => {
  it("reads close eligibility, with an open default when the feature is off", async () => {
    routes["GET /orders/qr/sessions/s1/close-eligibility"] = () => ({ canClose: false, unserved: 2, reasons: ["Món chưa ra"] })
    expect(await api.closeEligibility("s1")).toEqual({ sessionId: "s1", canClose: false, unservedCount: 2, reasons: ["Món chưa ra"] })
    routes["GET /orders/qr/sessions/s1/close-eligibility"] = fail(404)
    expect(await api.closeEligibility("s1")).toEqual({ sessionId: "s1", canClose: true, unservedCount: 0, reasons: [] })
    routes["GET /orders/qr/sessions/s1/close-eligibility"] = fail(500)
    await expect(api.closeEligibility("s1")).rejects.toBeInstanceOf(ApiError)
  })

  it("transfers and lists the transfer history", async () => {
    routes["POST /orders/qr/sessions/s1/transfer"] = (c) => ({ tableCode: c.body.targetQrToken })
    expect(await api.transfer("s1", { expectedTableId: "t1", targetQrToken: "B5" })).toEqual({ tableCode: "B5", syncStatus: "COMPLETED" })
    routes["GET /orders/qr/sessions/s1/transfers"] = () => [{ id: "x", sourceCode: "A1", tableCode: "B5", syncStatus: "PENDING" }]
    expect(await api.transferHistory("s1")).toEqual([{ id: "x", sessionId: "s1", sourceCode: "A1", tableCode: "B5", createdAtUtc: "", syncStatus: "PENDING" }])
    routes["GET /orders/qr/sessions/s1/transfers"] = fail(501)
    expect(await api.transferHistory("s1")).toEqual([])
    routes["GET /orders/qr/sessions/s1/transfers"] = fail(500)
    await expect(api.transferHistory("s1")).rejects.toBeInstanceOf(ApiError)
  })

  it("sums the cashier's collections", async () => {
    routes["GET /reporting/collections"] = () => ({
      confirmedCollected: 150, cashCollected: 100, qrCollected: 50, otherCollected: 0, transactions: 2, hasMore: true,
      rows: [{ eventId: "e1", method: "Cash", amount: 100, recovered: true }],
    })
    const c = await api.collections("b1", "f", "t")
    expect(c).toMatchObject({ branchId: "b1", total: 150, cashTotal: 100, qrTotal: 50, receiptCount: 2, hasMore: true, unavailable: false })
    expect(c.rows[0]).toMatchObject({ eventId: "e1", billId: null, orderId: null, recovered: true })
    routes["GET /reporting/collections"] = fail(503)
    expect((await api.collections("b1", "f", "t")).unavailable).toBe(true)
    routes["GET /reporting/collections"] = fail(500)
    await expect(api.collections("b1", "f", "t")).rejects.toBeInstanceOf(ApiError)
  })
})

describe("seating links", () => {
  const members = [{ sessionId: "s1", tableId: "t1", tableCode: "A1" }, { sessionId: "s2", tableId: "t2", tableCode: "A2" }]

  it("links on the server, keeps the bill mode locally, then unlinks", async () => {
    routes["POST /orders/qr/sessions/s1/seating-link"] = () => ({ sessionId: "s1", groupId: "g1", members })
    const linked = await api.linkSeating("s1", "s2", "combined")
    expect(linked).toMatchObject({ groupId: "g1", billMode: "combined", members })
    expect(seatingStore.groupOf("A2")?.billMode).toBe("combined")
    routes["GET /orders/qr/sessions/s1/seating-link"] = () => ({ members })
    expect((await api.seatingLink("s1")).billMode).toBe("combined")
    routes["DELETE /orders/qr/sessions/s1/seating-link"] = () => ({ sessionId: "s1", members: [members[0]] })
    expect(await api.unlinkSeating("s1")).toMatchObject({ billMode: null, members: [members[0]] })
  })

  it("sets the bill mode of a lone member and falls back to the local store when the server is off", async () => {
    routes["POST /orders/qr/sessions/s1/seating-link"] = () => ({ members: [members[0]] })
    expect((await api.linkSeating("s1", "s2")).billMode).toBe("separate")
    routes["GET /orders/qr/sessions/s9/seating-link"] = fail(404)
    expect((await api.seatingLink("s9")).unavailable).toBe(false)
    routes["GET /orders/qr/sessions/s9/seating-link"] = fail(500)
    await expect(api.seatingLink("s9")).rejects.toBeInstanceOf(ApiError)
    routes["POST /orders/qr/sessions/s1/seating-link"] = fail(500)
    await expect(api.linkSeating("s1", "s2")).rejects.toBeInstanceOf(ApiError)
  })

  it("unlinks and dissolves locally when the server has no seating links", async () => {
    seatingStore.link({ host: members[0]!, targets: [members[1]!], billMode: "separate" })
    routes["DELETE /orders/qr/sessions/s1/seating-link"] = fail(501)
    expect(await api.unlinkSeating("s1")).toEqual({ sessionId: "s1", groupId: null, members: [], billMode: null, unavailable: false })
    routes["DELETE /orders/qr/sessions/s1/seating-link"] = fail(400)
    await expect(api.unlinkSeating("s1")).rejects.toBeInstanceOf(ApiError)
    seatingStore.link({ host: members[0]!, targets: [{ ...members[1]!, sessionId: "local-A2" }], billMode: "separate" })
    routes["DELETE /orders/qr/sessions/s1/seating-link"] = fail(409)
    expect(await api.dissolveSeating("s1")).toMatchObject({ groupId: null })
    expect(seatingStore.groupOf("A1")).toBeFalsy()
    expect(await api.dissolveSeating("local-Z1")).toMatchObject({ members: [] })
  })
})

describe("discounts and split plans", () => {
  it("reads and saves the manual discount", async () => {
    routes["GET /orders/qr/sessions/s1/manual-discount"] = () => ({ fingerprint: "fp", revision: 2, subtotal: 100, discount: 10, total: 90, canEdit: 1, mode: "percent", value: 10, reasonCode: "VIP" })
    expect(await api.discount("s1")).toMatchObject({ sessionId: "s1", canEdit: true, mode: "percent", value: 10, reasonCode: "VIP" })
    routes["GET /orders/qr/sessions/s1/manual-discount"] = fail(404)
    expect(await api.discount("s1")).toMatchObject({ unavailable: true, mode: null, value: null })
    routes["GET /orders/qr/sessions/s1/manual-discount"] = fail(500)
    await expect(api.discount("s1")).rejects.toBeInstanceOf(ApiError)
    routes["PUT /orders/qr/sessions/s1/manual-discount"] = (c) => ({ ...c.body, mode: "other" })
    const saved = await api.setDiscount("s1", { fingerprint: "fp", revision: 2, mode: "amount", value: 5, reason: "r" } as never)
    expect(saved.mode).toBeNull()
    expect(calls.at(-1)!.body).toEqual({ expectedFingerprint: "fp", expectedRevision: 2, mode: "amount", value: 5, reason: "r" })
    expect(calls.at(-1)!.opts.headers["Idempotency-Key"]).toHaveLength(24)
  })

  it("reads and saves the split plan", async () => {
    const plan = {
      billId: "b1", sessionId: "s1", version: 3, fingerprint: "fp", editable: true, allocationComplete: true, allocatedSubtotal: 50,
      currentLines: [{ orderItemId: "i1", orderCode: "O1", productName: "Trà", unitPrice: 25 }],
      groups: [{ id: "g1", name: "Nhóm 1", items: [{ orderItemId: "i1" }], subtotal: 25 }],
    }
    routes["GET /payments/bills/b1/split-plan"] = () => plan
    const v = await api.splitPlan("b1", "s1")
    expect(v.lines[0]).toEqual({ orderItemId: "i1", orderCode: "O1", name: "Trà", quantity: 1, unitPrice: 25 })
    expect(v.groups[0]!.items[0]!.quantity).toBe(1)
    expect(v).toMatchObject({ version: 3, editable: true, paymentBlockedReason: null })
    routes["GET /payments/bills/b1/split-plan"] = fail(503)
    expect(await api.splitPlan("b1", "s1")).toMatchObject({ unavailable: true, editable: false })
    routes["GET /payments/bills/b1/split-plan"] = fail(500)
    await expect(api.splitPlan("b1", "s1")).rejects.toBeInstanceOf(ApiError)
    routes["PUT /payments/bills/b1/split-plan"] = (c) => ({ ...plan, version: c.body.version + 1, paymentBlockedReason: "x" })
    expect(await api.saveSplitPlan("b1", { sessionId: "s1", version: 3, fingerprint: "fp", groups: [] } as never)).toMatchObject({ version: 4, paymentBlockedReason: "x" })
  })
})
