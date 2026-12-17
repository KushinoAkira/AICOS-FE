import type { OrderStatus, PaymentStatus } from "../../orderStateMachine"
import { getActiveBranchId } from "../../branch"
import { currentBrandSlug } from "../../brand"
import { ApiError, http } from "../http"
import type { CancelInput, Recommendations } from "../orders"
import type { CupLabel, DigitalCharge, GuestMenu, PayMethod, LineInput, Order, PayOutcome, PickupCheck, PickupInfo, ProviderStatus, TableRow, VoucherQuote } from "../orders"
import { isKioskOrder } from "../../kiosk"
import { tokenStore } from "../tokenStore"
import { toProduct } from "./brand"
import { indexOptions, optionIdsOf, optionOf } from "./optionIndex"
import { itemsOf, num, rec, recs, str, unsupported, type Raw } from "./util"

/**
 * Real backend ordering (reference sections 3, 5, 6, 7). Differences from the screens' model:
 * - A table's id is its code (`T1`); an order carries `tableNumber` only.
 * - Statuses: backend `Pending > Confirmed > Preparing > Ready > Completed` is mapped onto the app's status set.
 * - Guest QR orders send the chosen option ids, so the server prices size / topping surcharges. Counter (POS) orders still carry
 *   size / sugar / ice in the line `note` and are priced at the menu price.
 */

function toStatus(o: Raw): OrderStatus {
  const dineIn = str(o.type) === "DineIn"
  switch (str(o.status)) {
    case "Pending": return !dineIn && str(o.paymentStatus) !== "Paid" ? "PendingPayment" : "Pending"
    case "Confirmed": return "Pending"
    case "Preparing": return "Preparing"
    case "Ready": return "Ready"
    case "Completed": return dineIn ? "Served" : "PickedUp"
    case "PickedUp": return "PickedUp"
    case "Served": return "Served"
    case "Cancelled": return "Cancelled"
    case "NoShow": return "NoShow"
    case "Unfulfillable": return "Unfulfillable"
    default: return "Pending"
  }
}

function toPayment(o: Raw): PaymentStatus {
  switch (str(o.refundStatus)) {
    case "Refunded": return "Refunded"
    case "Needed": case "RefundPending": return "RefundPending"
    case "RefundFailed": return "RefundFailed"
    default: return str(o.paymentStatus) === "Paid" ? "Paid" : "Unpaid"
  }
}

export function toOrder(o: Raw): Order {
  const table = str(o.tableNumber)
  const paid = str(o.paymentStatus) === "Paid" || str(o.paymentStatus) === "Refunded"
  return {
    id: str(o.id), code: str(o.orderCode), tableId: table, tableCode: table, channel: str(o.type) === "DineIn" ? "dine-in" : "takeaway",
    status: toStatus(o), paymentStatus: toPayment(o), total: num(o.finalAmount),
    lines: recs(o.items).map((i) => ({ productId: str(i.productId), name: str(i.productName), size: "", sugar: "", ice: "", qty: num(i.quantity), unitPrice: num(i.unitPrice), note: str(i.note) })),
    createdAtUtc: str(o.createdAtUtc), source: "pos", paidAmount: paid ? num(o.finalAmount) : 0, refundedAmount: num(o.refundedAmount),
    paymentMethod: str(o.paymentProvider) ? (str(o.paymentProvider) === "Cash" ? "cash" : "online") : undefined,
    sessionId: str(o.tableSessionId) || undefined,
    customerId: str(o.customerId) || undefined, completedAtUtc: str(o.completedAtUtc) || undefined,
    deliveredAtUtc: str(o.deliveredAtUtc) || undefined,
    pickupSlot: str(o.pickupSlotStartUtc) || undefined,
    originalAmount: o.originalAmount === undefined ? undefined : num(o.originalAmount),
    promotionCode: str(o.promotionCode) || undefined,
    discountAmount: num(o.discountAmount) || undefined,
  }
}

const detail = async (id: string) => toOrder(rec(await http.get<Raw>(`/orders/${id}`)))
/** The list answers with the items of every order, so no extra request per order is needed. */
const withLines = (rows: Raw[]) => rows.map(toOrder)
const listOrders = async (query: Record<string, string | number> = {}) => withLines(recs(itemsOf(await http.get<Raw[]>("/orders", { query: { limit: 100, ...query } }))))

/** Counter orders send the chosen options like the other channels, so the server prices the size that was picked. `promotionCode`: the voucher typed at the counter; the server checks it and takes the discount when it saves the order. */
const orderBody = (type: string, table: string | null, lines: LineInput[], promotionCode?: string) => ({
  type, tableNumber: table, promotionCode: promotionCode || null, items: lines.map((l) => ({ productId: l.productId, quantity: l.qty, note: l.note.trim() || null, optionIds: optionIdsOf(l) })),
})

async function transactionOf(orderId: string): Promise<Raw | undefined> {
  return recs(itemsOf(await http.get<Raw[]>("/payments/transactions", { query: { orderId, limit: 5 } })))[0]
}

async function ticketOf(orderId: string): Promise<string> {
  const ticket = recs(itemsOf(await http.get<Raw[]>("/kitchen/queue"))).find((t) => str(t.orderId) === orderId)
  return ticket ? str(ticket.id) : unsupported("đơn này chưa có phiếu pha chế (đơn mang đi chỉ vào bếp sau khi trả tiền)")
}

async function floorTables(): Promise<{ areaId: string; areaName: string; branchId: string; t: Raw }[]> {
  // BrandAdmin has no JWT branch — use the branch picked in the sidebar.
  const branchId = tokenStore.get()?.user.branchId ?? getActiveBranchId() ?? ""
  if (!branchId) return []
  const raw = await http.get<Raw | Raw[]>("/tables/floor-plan", { query: { branchId } })
  const areas = Array.isArray(raw) ? raw : recs(rec(raw).areas ?? rec(raw).items)
  return recs(areas).flatMap((a) => recs(a.tables).map((t) => ({ areaId: str(a.id), areaName: str(a.name), branchId, t })))
}

const openTableOrders = async (code: string) =>
  (await listOrders({ paymentStatus: "Unpaid" })).filter((o) => o.tableCode === code && o.status !== "Cancelled" && o.status !== "Unfulfillable")

/** Open QR sessions for a table code (list DTOs often omit tableSessionId on orders). */
async function openSessionIdsForTable(tableCode: string): Promise<string[]> {
  try {
    const raw = await http.get<Raw[]>("/orders/qr/sessions")
    return recs(itemsOf(raw))
      .filter((s) => str(s.tableCode) === tableCode && str(s.status) !== "Closed")
      .map((s) => str(s.id))
      .filter(Boolean)
  } catch {
    return []
  }
}

async function startSessionBillQr(sessionId: string, provider: string, tableCode: string): Promise<DigitalCharge[]> {
  const bill = rec(await http.get<Raw>("/payments/bills", { query: { sessionId } }))
  const fingerprint = str(bill.fingerprint)
  const billId = str(bill.id)
  const status = str(bill.status).toUpperCase()
  const due = status === "UNPAID" || status === "DRAFT" ? num(rec(bill.quote).total ?? bill.total) : 0
  if (!billId || !fingerprint || due <= 0) return []
  try {
    const raw = rec(
      await http.post<Raw>(
        `/payments/bills/${billId}/payments/qr`,
        { sessionId, fingerprint, providerCode: provider },
        { headers: { "Idempotency-Key": `qr-${fingerprint.slice(0, 32)}-${provider}`.slice(0, 80) } },
      ),
    )
    const charge = billToCharge(billId, raw, str(rec(raw.quote).tableCode) || tableCode)
    return charge ? [charge] : []
  } catch (e) {
    if (e instanceof ApiError && (e.status === 503 || e.code === "dependency_unavailable")) {
      throw new ApiError(503, "PayOS cho hóa đơn phiên chưa sẵn sàng trên máy chủ. Thu tiền mặt, hoặc nhờ quản trị viên bật PayOS cho hóa đơn của nhân viên.", e.code ?? "dependency_unavailable")
    }
    throw e
  }
}

export const beOrdersApi = {
  async tables(): Promise<TableRow[]> {
    const [tables, orders, sessions] = await Promise.all([floorTables(), listOrders({ paymentStatus: "Unpaid" }), http.get<Raw[]>("/orders/qr/sessions").catch(() => [] as Raw[])])
    const asked = new Map(recs(itemsOf(sessions)).filter((s) => str(s.billRequestedAtUtc)).map((s) => [str(s.tableCode), str(s.billRequestedMethod)]))
    return tables.map(({ t, areaId, areaName, branchId }) => {
      const code = str(t.tableCode)
      return {
        id: code, code, seats: num(t.capacity),
        // UUID for floor-plan canvas elements; `id` stays the code for pay/complete.
        dbId: str(t.id) || undefined,
        branchId: str(t.branchId) || branchId, floor: num(t.floor, 1) || 1,
        // Floor plan editor maps each area ↔ one “tầng”; keep both keys for viewers.
        floorId: areaId,
        areaId, areaName,
        positionX: typeof t.positionX === "number" ? t.positionX : null,
        positionY: typeof t.positionY === "number" ? t.positionY : null,
        qrToken: str(t.qrToken),
        billRequested: asked.has(code),
        billMethod: (asked.get(code) as "Cash" | "Transfer" | undefined),
        orders: orders.filter((o) => o.tableCode === code && o.status !== "Cancelled" && o.status !== "Unfulfillable"),
      }
    })
  },
  /** Adds a table to the floor (area) the manager picked; with no area given, to the first floor of the branch. */
  async addTable(b: { code: string; seats: number; floor: number; areaId?: string }): Promise<TableRow> {
    const branchId = tokenStore.get()?.user.branchId ?? getActiveBranchId() ?? ""
    const areas = recs(itemsOf(await http.get<Raw[]>("/tables/areas", { query: branchId ? { branchId } : undefined })))
    const area = areas.find((a) => str(a.id) === b.areaId) ?? areas[0]
    if (!area) return unsupported("chưa có tầng nào — tạo tầng trong Sơ đồ tầng trước")
    // The new table goes below what is already on that floor of the plan, so it never sits on top of another table.
    const onFloor = (await floorTables()).filter((x) => x.areaId === str(area.id)).map((x) => x.t)
    const ys = onFloor.map((t) => (typeof t.positionY === "number" ? t.positionY : 0))
    const cells = onFloor.length > 0 && onFloor.every((t) => num(t.positionX) < 40 && num(t.positionY) < 40)
    const positionY = onFloor.length === 0 ? 0 : Math.max(...ys) + (cells ? 1 : 40)
    const t = rec(await http.post<Raw>("/tables/dining-tables", { branchId, areaId: str(area.id), tableCode: b.code, capacity: b.seats, positionX: 0, positionY }))
    const code = str(t.tableCode) || b.code
    return { id: code, code, seats: b.seats, branchId, floor: b.floor || 1, areaId: str(area.id), floorId: str(area.id), areaName: str(area.name), qrToken: str(t.qrToken), billRequested: false, orders: [] }
  },
  orders: () => listOrders(),
  ordersBetween: (from: string, to: string) => listOrders({ from, to, includePaid: "true", limit: 200 }),
  /** Every order of the days, page by page (the server answers at most 200 at a time); stops at 2,000. */
  async ordersInRange(from: string, to: string): Promise<Order[]> {
    const all: Order[] = []
    for (let offset = 0; offset < 2000; offset += 200) {
      const page = await listOrders({ from, to, includePaid: "true", limit: 200, offset })
      all.push(...page)
      if (page.length < 200) break
    }
    return all
  },
  async cupLabels(id: string): Promise<CupLabel[]> {
    const r = rec(await http.get<Raw>(`/kitchen/tickets/${await ticketOf(id)}/stickers`))
    return recs(r.stickers).map((s) => ({
      id: str(s.stickerId), code: str(s.orderCode), table: str(s.tableNumber), product: str(s.productName),
      cup: `${num(s.cupIndex)}/${num(s.totalCupsInOrder)}`, details: str(s.customizations),
    }))
  },
  async transition(id: string, b: { status: OrderStatus; reason?: string }): Promise<Order> {
    const current = await detail(id)
    if (b.status === "Preparing" && current.status === "Pending") await http.put<Raw>(`/kitchen/tickets/${await ticketOf(id)}/status`, { status: "Brewing" })
    else if (b.status === "Preparing" && current.status === "Ready") await http.post<Raw>(`/kitchen/tickets/${await ticketOf(id)}/remake`, { reason: b.reason ?? "Pha lại" })
    else if (b.status === "Ready") await http.put<Raw>(`/kitchen/tickets/${await ticketOf(id)}/status`, { status: "ReadyForPickup" })
    else if (b.status === "Served" || b.status === "PickedUp") await http.post<Raw>(`/orders/${id}/deliver`, {})
    else if (b.status === "Unfulfillable") await http.post<Raw>(`/orders/${id}/unfulfillable`, { reason: b.reason })
    else if (b.status === "NoShow") await http.post<Raw>(`/orders/${id}/no-show`, { reason: b.reason ?? "Khách không đến nhận" })
    else if (b.status === "Cancelled") {
      const reason = b.reason ?? "Hủy đơn"
      if (current.paymentStatus === "Unpaid") await http.post<Raw>(`/orders/${id}/cancel`, { reason })
      else await http.post<Raw>(`/orders/${id}/exception`, { reason, refundKind: "Cancellation", amount: null })
    } else return unsupported(`chuyển đơn sang "${b.status}"`)
    return detail(id)
  },
  async place(tableId: string, lines: LineInput[], promotionCode?: string): Promise<Order> {
    // SessionBilling needs a verified QR + open TableSession. Scan first so the session is
    // already persisted (local Ordering still rejects "create session + first order" in one save).
    const floor = await floorTables()
    const match = floor.find(({ t }) => str(t.tableCode) === tableId || str(t.id) === tableId)
    const code = match ? str(match.t.tableCode) : tableId
    const dbId = match ? str(match.t.id) : ""
    const qrToken = match ? str(match.t.qrToken) : ""
    if (!dbId || !qrToken) {
      throw new ApiError(422, `Không tìm thấy mã QR bàn ${code}. Kiểm tra sơ đồ bàn / tạo lại QR.`, "table.qr_missing")
    }
    const scanned = rec(await http.post<Raw>("/orders/qr/scan", { qrToken }, { anonymous: true }))
    const sessionId = str(scanned.sessionId)
    const body = {
      ...orderBody("DineIn", code, lines, promotionCode),
      tableId: dbId,
      tableQrToken: qrToken,
      expectedSessionId: sessionId || null,
    }
    return toOrder(rec(await http.post<Raw>("/orders", body)))
  },
  async completeTable(tableId: string): Promise<{ completed: number }> {
    // `tableId` may be table code (A01) or dining-table UUID from floor plan.
    const floor = await floorTables()
    const match = floor.find(({ t }) => str(t.tableCode) === tableId || str(t.id) === tableId)
    const code = match ? str(match.t.tableCode) : tableId
    const paid = (await listOrders({ paymentStatus: "Paid", includePaid: "true" }).catch(() => listOrders({ paymentStatus: "Paid" }))).filter(
      (o) => o.tableCode === code && o.status !== "Cancelled" && o.status !== "Served" && o.status !== "PickedUp",
    )
    const ready = paid.filter((o) => o.status === "Ready")
    await Promise.all(ready.map((o) => http.post<Raw>(`/orders/${o.id}/deliver`, {}).catch(() => null)))
    // Free the seat after settlement even when kitchen had not reached Ready yet (counter close-after-pay).
    // Idempotent: also clears a stuck Occupied seat when every order is already Served/Completed.
    if (match) await http.patch<Raw>(`/tables/dining-tables/${str(match.t.id)}/status`, { status: "Available" })
    return { completed: Math.max(ready.length, paid.length > 0 ? 1 : match ? 1 : 0) }
  },
  async payTable(tableId: string, b: { method: "cash"; received: number }): Promise<{ change: number }> {
    const orders = await openTableOrders(tableId)
    // Orders a guest placed by QR are paid through their session's bill; an order rung up at the counter has no session and is paid on its own.
    const charges: { amount: number; pay: (tendered: number) => Promise<unknown> }[] = []
    for (const o of orders.filter((x) => !x.sessionId)) {
      charges.push({ amount: o.total, pay: (tendered) => http.post<Raw>("/payments/transactions/cash", { orderId: o.id, amount: o.total, amountTendered: tendered, branchId: null }) })
    }
    for (const sessionId of new Set(orders.flatMap((x) => (x.sessionId ? [x.sessionId] : [])))) {
      const bill = rec(await http.get<Raw>("/payments/bills", { query: { sessionId } }))
      const fingerprint = str(bill.fingerprint)
      const status = str(bill.status).toUpperCase()
      const due = status === "UNPAID" || status === "DRAFT" ? num(rec(bill.quote).total ?? bill.total) : 0
      if (!str(bill.id) || !fingerprint || due <= 0) continue
      charges.push({
        amount: due,
        pay: (tendered) => http.post<Raw>(`/payments/bills/${str(bill.id)}/payments/cash`, { sessionId, fingerprint, amountTendered: tendered, confirmReceived: true },
          { headers: { "Idempotency-Key": `cash-${fingerprint.slice(0, 32)}-${tendered}` } }),
      })
    }
    const total = charges.reduce((s, c) => s + c.amount, 0)
    if (b.received < total) return unsupported("thu tiền: số tiền khách đưa chưa đủ")
    for (const [i, c] of charges.entries()) await c.pay(c.amount + (i === charges.length - 1 ? b.received - total : 0))
    return { change: b.received - total }
  },

  // ----- guest QR (/orders/qr/*): the table session, the shared cart, checkout and the bill -----
  async guest(token: string): Promise<GuestMenu> {
    const t = rec(await http.get<Raw>(`/tables/public/qr/${token}`, { anonymous: true }))
    const branchId = str(t.branchId)
    const tenantId = str(t.tenantId)
    const tenantSlug = (await tenantCodeOf(tenantId)) || undefined
    return {
      ...(await publicMenu(branchId, str(t.branchName) || (await branchName(branchId, tenantId)))),
      tableCode: str(t.tableCode),
      tenantId,
      branchId,
      tenantSlug,
    }
  },
  async guestPlace(token: string, lines: LineInput[], promotionCodeOrAsCustomer?: string | boolean, _asCustomer = false): Promise<Order> {
    const promotionCode = typeof promotionCodeOrAsCustomer === "string" ? promotionCodeOrAsCustomer : undefined
    const items = lines.map((l) => ({ productId: l.productId, quantity: l.qty, note: l.note.trim() || null, optionIds: optionIdsOf(l) }))
    return withSession(token, async (headers) => {
      // The cart belongs to the whole table. Lines added by this call are taken back if one of them is refused, so nothing is left behind.
      const added: string[] = []
      try {
        let known = new Set(recs(rec(await http.get<Raw>("/orders/qr/cart", { anonymous: true, headers })).lines).map((l) => str(l.lineId)))
        for (const item of items) {
          const cart = rec(await http.post<Raw>("/orders/qr/cart/items", item, { anonymous: true, headers }))
          const now = recs(cart.lines).map((l) => str(l.lineId))
          added.push(...now.filter((id) => !known.has(id)))
          known = new Set(now)
        }
      } catch (e) {
        await Promise.allSettled(added.map((id) => http.delete<Raw>(`/orders/qr/cart/items/${id}`, { anonymous: true, headers })))
        throw e
      }
      // Sent with the member's token when there is one, so the order earns points.
      const order = rec(await http.post<Raw>("/orders/qr/checkout", { note: null, promotionCode: promotionCode || null }, { headers }))
      return toQrOrder(order, str(order.tableNumber))
    })
  },
  async guestOrders(token: string): Promise<Order[]> {
    const bill = rec(await withSession(token, (headers) => http.get<Raw>("/orders/qr/session/bill", { anonymous: true, headers })))
    const past = await Promise.all(pastSessions(token).map((session) =>
      http.get<Raw>("/orders/qr/session/bill", { anonymous: true, headers: { "X-Table-Session": session } }).then(rec).catch(() => ({} as Raw))))
    return [...past.reverse(), bill].flatMap((b) => recs(b.orders).map((o) => toQrOrder({ ...o, id: o.orderId }, str(b.tableCode))))
  },
  async requestBill(token: string, method: "Cash" | "Transfer" = "Cash"): Promise<{ ok: true }> {
    await withSession(token, (headers) => http.post<Raw>("/orders/qr/session/bill-request", { method }, { anonymous: true, headers }))
    return { ok: true }
  },
  async guestPayMethods(token: string): Promise<PayMethod[]> {
    const access = await tableAccess(token)
    return toMethods(await http.get<Raw[]>("/payments/merchant-settings/available", { anonymous: true, headers: access.auth, query: { branchId: access.branchId } }))
  },
  /** One payment for each unpaid order of the table, made with the table's short-lived token. */
  async guestPayStart(token: string, provider: string): Promise<DigitalCharge[]> {
    const access = await tableAccess(token)
    const bill = rec(await withSession(token, (headers) => http.get<Raw>("/orders/qr/session/bill", { anonymous: true, headers })))
    const unpaid = recs(bill.orders).filter((o) => str(o.paymentStatus) === "Unpaid" && !["Cancelled", "NoShow", "Unfulfillable"].includes(str(o.status)))
    const charges: DigitalCharge[] = []
    for (const o of unpaid) {
      const tx = await http.post<Raw>("/payments/transactions", { orderId: str(o.orderId), branchId: access.branchId, amount: num(o.finalAmount), providerCode: provider }, { anonymous: true, headers: access.auth })
      charges.push(toCharge(rec(tx), str(o.orderCode)))
    }
    return charges
  },
  async guestPayCheck(token: string, c: DigitalCharge): Promise<DigitalCharge> {
    const access = await tableAccess(token)
    return toCharge(rec(await http.post<Raw>(`/payments/transactions/${c.id}/query`, {}, { anonymous: true, headers: access.auth })), c.orderCode)
  },
  async guestPaySimulate(token: string, c: DigitalCharge): Promise<DigitalCharge> {
    const access = await tableAccess(token)
    return toCharge(rec(await http.post<Raw>(`/payments/transactions/${c.id}/simulate`, { outcome: "success", notify: true }, { anonymous: true, headers: access.auth })), c.orderCode)
  },
  counterPayMethods: async (): Promise<PayMethod[]> => toMethods(await http.get<Raw[]>("/payments/merchant-settings/available")),
  async tablePayStart(tableId: string, provider: string): Promise<DigitalCharge[]> {
    const orders = await openTableOrders(tableId)
    const charges: DigitalCharge[] = []
    // Order list often omits tableSessionId even when the order is on an open QR session.
    // Prefer the open session for this table so we never hit billing.session_required.
    const sessionIds = new Set(orders.flatMap((x) => (x.sessionId ? [x.sessionId] : [])))
    if (sessionIds.size === 0) {
      for (const sid of await openSessionIdsForTable(tableId)) sessionIds.add(sid)
    }
    if (sessionIds.size === 0 && orders.some((o) => o.channel === "dine-in")) {
      for (const o of orders.filter((x) => x.channel === "dine-in" && !x.sessionId)) {
        try {
          const detail = await http.get<Raw>(`/orders/${o.id}`)
          const sid = str(rec(detail).tableSessionId)
          if (sid) sessionIds.add(sid)
        } catch { /* keep trying other orders */ }
      }
    }

    for (const sessionId of sessionIds) {
      charges.push(...(await startSessionBillQr(sessionId, provider, tableId)))
    }
    if (sessionIds.size > 0) {
      if (charges.length === 0) {
        throw new ApiError(503, "PayOS cho hóa đơn phiên chưa sẵn sàng trên máy chủ. Thu tiền mặt, hoặc nhờ quản trị viên bật PayOS cho hóa đơn của nhân viên.", "dependency_unavailable")
      }
      return charges
    }

    // Truly no session (counter / takeaway leftovers): per-order QR is allowed.
    for (const o of orders) {
      charges.push(...(await beOrdersApi.orderPayStart(o, provider)))
    }
    return charges
  },
  async orderPayStart(order: Order, provider: string): Promise<DigitalCharge[]> {
    return [toCharge(rec(await http.post<Raw>("/payments/transactions", { orderId: order.id, amount: order.total, providerCode: provider })), order.code)]
  },
  /** Asks the gateway again how a payment stands (after coming back from its page). */
  paymentState: async (paymentId: string): Promise<DigitalCharge["state"]> => toCharge(rec(await http.post<Raw>(`/payments/transactions/${paymentId}/query`, {})), "").state,
  chargeCheck: async (c: DigitalCharge): Promise<DigitalCharge> => {
    if (c.billId) {
      const raw = rec(await http.post<Raw>(`/payments/bills/${c.billId}/payments/${c.id}/query`, {}))
      return billToCharge(c.billId, raw, c.orderCode) ?? { ...c, state: "Pending" }
    }
    return toCharge(rec(await http.post<Raw>(`/payments/transactions/${c.id}/query`, {})), c.orderCode)
  },
  chargeSimulate: async (c: DigitalCharge): Promise<DigitalCharge> => {
    if (c.billId) throw new ApiError(501, "Hóa đơn phiên không hỗ trợ giả lập thanh toán. Dùng «Kiểm tra giao dịch» sau khi khách chuyển khoản.", "not_implemented")
    return toCharge(rec(await http.post<Raw>(`/payments/transactions/${c.id}/simulate`, { outcome: "success", notify: true })), c.orderCode)
  },
  /** A walk-in at the counter: no table, paid before the bar starts. */
  async placeCounter(lines: LineInput[], promotionCode?: string): Promise<Order> {
    return toOrder(rec(await http.post<Raw>("/orders", orderBody("Takeaway", null, lines, promotionCode))))
  },
  /**
   * The self-order kiosk at the counter: drinks for here with no table, paid at the cashier or by QR on the kiosk.
   * `branchId`: the branch chosen on the kiosk (a brand admin must send it; staff can only send their own).
   * `memberId`: the member's user id, so the order earns points and shows in their history.
   */
  async placeKiosk(lines: LineInput[], opts: { branchId?: string; memberId?: string; promotionCode?: string } = {}): Promise<Order> {
    return toOrder(rec(await http.post<Raw>("/orders", { ...orderBody("DineIn", null, lines, opts.promotionCode), branchId: opts.branchId || null, customerId: opts.memberId || null, note: "Gọi tại máy gọi món" })))
  },
  /** Orders placed at the kiosk that the cashier still has to collect. */
  kioskQueue: async (): Promise<Order[]> => (await listOrders({ paymentStatus: "Unpaid" })).filter(isKioskOrder),
  /** Staff preview of a voucher (no redemption). The amount is the cart estimate; the order is priced again by the server. */
  async previewVoucher(code: string, orderAmount: number, branchId?: string): Promise<VoucherQuote> {
    const q = rec(await http.post<Raw>("/customers/vouchers/validate", { code, orderAmount, branchId: branchId || null }))
    return { code: str(q.code) || code, orderAmount: num(q.orderAmount, orderAmount), discount: num(q.discount), amountToPay: num(q.amountToPay, orderAmount) }
  },
  async payOrderCash(id: string, received: number): Promise<{ change: number }> {
    const order = await detail(id)
    if (received < order.total) throw new ApiError(422, "Số tiền khách đưa chưa đủ.", "payment.not_enough")
    await http.post<Raw>("/payments/transactions/cash", { orderId: id, amount: order.total, amountTendered: received })
    return { change: received - order.total }
  },
  takeawayMenu: (branchId: string) => publicMenu(branchId, ""),
  /** A signed-in customer also gets what they ordered before, so the token goes along when there is one. */
  async recommendations(branchId: string): Promise<Recommendations> {
    const r = rec(await http.get<Raw>("/orders/recommendations", { query: { branchId, limit: 12 }, anonymous: !tokenStore.get() }))
    const items = (v: unknown) => recs(v).map((p) => ({ productId: str(p.productId), quantity: num(p.quantity) }))
    return { forYou: items(r.forYou), bestSellers: items(r.bestSellers) }
  },
  async pickupInfo(branchId: string): Promise<PickupInfo> {
    const day = await pickupDay(branchId, new Date())
    const slots = recs(day.slots)
    const first = slots[0], last = slots[slots.length - 1]
    return {
      open: first ? hhmm(new Date(str(first.startUtc))) : "07:00", close: last ? hhmm(new Date(str(last.endUtc))) : "22:00",
      slotMinutes: num(day.slotMinutes, 15), cutoffMinutes: num(day.cutoffMinutes, 15), capacityPerSlot: num(day.capacityPerSlot, 10),
    }
  },
  async pickupCheck(branchId: string, at: string): Promise<PickupCheck> {
    const when = new Date(at)
    if (Number.isNaN(when.getTime())) return { ok: false, remaining: 0, message: "Giờ nhận không hợp lệ" }
    const day = await pickupDay(branchId, when)
    const slot = slotOf(day, when)
    if (!slot) return { ok: false, remaining: 0, message: "Quán không nhận đơn mang đi vào giờ này" }
    if (slot.available !== true) {
      return { ok: false, remaining: 0, message: slot.locked === true ? `Cần đặt trước ít nhất ${num(day.cutoffMinutes)} phút` : "Khung giờ này đã đầy, vui lòng chọn giờ khác" }
    }
    return { ok: true, remaining: num(slot.remaining), message: null }
  },
  async placeTakeaway(b: { branchId: string; slot: string; lines: LineInput[]; promotionCode?: string }): Promise<Order> {
    const when = new Date(b.slot)
    const slot = slotOf(await pickupDay(b.branchId, when), when)
    if (!slot) throw new ApiError(422, "Quán không nhận đơn mang đi vào giờ này.", "pickup.slot_invalid")
    const items = b.lines.map((l) => ({ productId: l.productId, quantity: l.qty, note: l.note.trim() || null, optionIds: optionIdsOf(l) }))
    // One key per attempt: a retry after a lost answer returns the same order instead of booking the slot twice.
    const key = crypto.randomUUID()
    return toOrder(rec(await http.post<Raw>("/orders/pickup", { branchId: b.branchId, slotStartUtc: str(slot.startUtc), promotionCode: b.promotionCode || null, note: null, items }, { headers: { "Idempotency-Key": key } })))
  },
  async payOnline(id: string, outcome: PayOutcome): Promise<Order> {
    const raw = rec(await http.get<Raw>(`/orders/${id}`))
    const order = toOrder(raw)
    // A customer's account belongs to no branch, so the payment names the branch of the order.
    const branchId = str(raw.branchId)
    // A gateway the platform and the brand have switched on that can be played here (not payOS, which has its own page).
    const methods = toMethods(await http.get<Raw[]>("/payments/merchant-settings/available", { query: { branchId } }))
    const method = methods.find((m) => !HOSTED_GATEWAYS.includes(m.code)) ?? methods[0]
    if (!method) throw new ApiError(422, "Quán chưa bật cổng thanh toán trực tuyến.", "payment.no_method")
    const tx = rec(await http.post<Raw>("/payments/transactions", { orderId: id, amount: order.total, providerCode: method.code, branchId }))
    const paid = rec(await http.post<Raw>(`/payments/transactions/${str(tx.id)}/simulate`, { outcome: outcome === "failed" ? "failed" : "success", notify: outcome !== "lost" }))
    // The order hears about the payment through an event, a moment after the gateway answered.
    for (let i = 0; i < 6 && outcome !== "lost" && str(paid.status) === "Succeeded"; i++) {
      const now = await detail(id)
      if (now.paymentStatus === "Paid") return now
      await new Promise((r) => setTimeout(r, 500))
    }
    return detail(id)
  },
  /**
   * Starts the payment on a gateway with its own payment page (payOS) and returns that page, or null when the brand has no such gateway
   * and the payment is played with the simulated one. payOS sends the customer back to /thanh-toan/ket-qua.
   */
  async hostedCheckout(id: string): Promise<string | null> {
    const raw = rec(await http.get<Raw>(`/orders/${id}`))
    const branchId = str(raw.branchId)
    const methods = toMethods(await http.get<Raw[]>("/payments/merchant-settings/available", { query: { branchId } }))
    const hosted = methods.find((m) => HOSTED_GATEWAYS.includes(m.code))
    if (!hosted) return null
    const tx = rec(await http.post<Raw>("/payments/transactions", { orderId: id, amount: toOrder(raw).total, providerCode: hosted.code, branchId }))
    const url = str(tx.checkoutUrl)
    return /^https?:\/\//.test(url) ? url : null
  },
  async mine(): Promise<Order[]> { return withLines(recs(itemsOf(await http.get<Raw[]>("/orders/mine")))) },
  async cancelMine(id: string, b: CancelInput): Promise<Order> {
    await http.post<Raw>(`/orders/${id}/cancel`, { reason: b.reason, bankName: b.bankName ?? null, bankAccountNumber: b.bankAccountNumber ?? null, bankAccountHolder: b.bankAccountHolder ?? null })
    return detail(id)
  },
  /** Orders whose online payment is waiting or failed: the ones the counter may have to ask the provider about. */
  async payments(): Promise<Order[]> {
    const [pending, failed] = await Promise.all(["Pending", "Failed"].map((status) => http.get<Raw[]>("/payments/transactions", { query: { status, limit: 50 } })))
    const ids = [...new Set([...recs(itemsOf(pending)), ...recs(itemsOf(failed))].filter((t) => str(t.method) !== "Cash").map((t) => str(t.orderId)))]
    const orders = await Promise.all(ids.map((id) => detail(id)))
    return orders.filter((o) => o.paymentStatus === "Unpaid" && o.status !== "Cancelled")
  },
  async lookup(id: string): Promise<{ providerStatus: ProviderStatus; order: Order }> {
    const tx = await transactionOf(id)
    const queried = tx ? rec(await http.post<Raw>(`/payments/transactions/${str(tx.id)}/query`, {})) : {}
    const s = str(queried.status)
    const providerStatus: ProviderStatus = s === "Succeeded" || s === "PartiallyRefunded" || s === "Refunded" ? "Success" : s === "Failed" || s === "Expired" || s === "Cancelled" ? "Failed" : "Pending"
    return { providerStatus, order: await detail(id) }
  },
  async refund(id: string, b: { amount: number; reason: string }): Promise<Order> {
    const tx = await transactionOf(id)
    if (!tx) return unsupported("hoàn tiền: đơn này chưa có giao dịch thanh toán")
    await http.post<Raw>(`/payments/transactions/${str(tx.id)}/refunds`, { kind: "Exception", amount: b.amount, reason: b.reason })
    return detail(id)
  },
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** The pickup slots of the branch on the local day of `when`. */
async function pickupDay(branchId: string, when: Date): Promise<Raw> {
  return rec(await http.get<Raw>("/orders/pickup-slots/available", { query: { branchId, date: localDay(when) } }))
}

/** The slot that contains `when`: any minute inside opening hours belongs to a slot, and the order is booked on the slot's start. */
function slotOf(day: Raw, when: Date): Raw | undefined {
  return recs(day.slots).find((s) => new Date(str(s.startUtc)).getTime() <= when.getTime() && when.getTime() < new Date(str(s.endUtc)).getTime())
}


async function publicMenu(branchId: string, name: string): Promise<GuestMenu> {
  const menu = rec(await http.get<Raw>(`/menu/public/branches/${branchId}/menu`, { anonymous: true }))
  const products = recs(menu.categories).flatMap((c) =>
    recs(c.products).map((p) => {
      indexOptions(p)
      return { ...toProduct({ ...p, categoryName: str(c.name) }, new Map()), soldOut: p.isAvailable === false, price: num(p.price ?? p.basePrice) }
    }))
  return { branchName: name || str(menu.branchName), tableCode: "", products }
}

/** Brand code (slug) from the public brand list — needed so AI scopes chat to the table's shop. */
async function tenantCodeOf(tenantId: string): Promise<string> {
  if (!tenantId) return ""
  try {
    const brands = recs(itemsOf(await http.get<Raw[]>("/identity/public/brands", { anonymous: true })))
    return str(brands.find((b) => str(b.id) === tenantId)?.code)
  } catch {
    return ""
  }
}

/** The public lookup of a table has no branch name; the public branches of the table's brand have it. */
async function branchName(branchId: string, tenantId: string): Promise<string> {
  try {
    const code = (await tenantCodeOf(tenantId)) || currentBrandSlug()
    if (!code) return ""
    const rows = recs(itemsOf(await http.get<Raw[]>("/identity/branches/active", { anonymous: true, query: { tenantCode: code } })))
    return str(rows.find((b) => str(b.id) === branchId)?.name)
  } catch { return "" }
}

// ---------- guest QR helpers ----------



/** Gateways whose payment happens on their own page: the customer is sent there instead of the simulated one. */
/** Gateways that take the payment on their own page (the customer is sent there and comes back to /thanh-toan/ket-qua). */
const HOSTED_GATEWAYS = ["PayOS", "Momo", "ZaloPay"]

const toMethods = (list: unknown): PayMethod[] => recs(itemsOf(list as Raw[])).map((m) => ({ code: str(m.providerCode), name: str(m.displayName) || str(m.providerCode) }))

function toCharge(t: Raw, orderCode: string): DigitalCharge {
  const s = str(t.status)
  const bankQr = str(t.bankQrPayload || t.qrCode || t.vietQrPayload)
  return {
    id: str(t.id),
    orderId: str(t.orderId),
    orderCode,
    amount: num(t.amount),
    checkoutUrl: str(t.checkoutUrl),
    reference: str(t.transactionRef),
    bankQrPayload: bankQr || null,
    bankQrFormat: bankQr ? "VietQR-EMV" : null,
    bankName: str(t.bankName) || null,
    accountName: str(t.accountName || t.accountHolder) || null,
    accountNumber: str(t.accountNumber) || null,
    state: s === "Succeeded" || s === "PartiallyRefunded" || s === "Refunded" ? "Paid" : s === "Failed" || s === "Expired" || s === "Cancelled" ? "Failed" : "Pending",
  }
}

/** Maps a session-bill Collect/Query answer onto the counter QR card. */
function billToCharge(billId: string, raw: Raw, orderCode: string): DigitalCharge | null {
  const payment = rec(raw.payment)
  if (!str(payment.id)) return null
  const bankQr = str(payment.bankQrPayload || raw.bankQrPayload || payment.qrCode)
  const status = str(payment.status).toUpperCase()
  return {
    id: str(payment.id),
    orderId: str(raw.sessionId),
    orderCode,
    amount: num(payment.amount ?? rec(raw.quote).total),
    checkoutUrl: str(payment.checkoutUrl),
    reference: str(payment.transactionRef),
    bankQrPayload: bankQr || null,
    bankQrFormat: bankQr ? "VietQR-EMV" : null,
    bankName: str(payment.bankName) || null,
    accountName: str(payment.accountName) || null,
    accountNumber: str(payment.accountNumber) || null,
    state: status === "SUCCEEDED" ? "Paid" : status === "FAILED" || status === "CANCELLED" || status === "EXPIRED" ? "Failed" : "Pending",
    billId,
  }
}

/** The short-lived token that lets this table pay its own orders; asked for each time, so an expired one is never used. */
async function tableAccess(token: string): Promise<{ auth: Record<string, string>; branchId: string }> {
  const a = rec(await withSession(token, (headers) => http.post<Raw>("/orders/qr/session/payment-access", {}, { anonymous: true, headers })))
  return { auth: { Authorization: `Bearer ${str(a.accessToken)}` }, branchId: str(a.branchId) }
}

const sessionKey = (token: string) => `aicos.qr.session.${token}`
const pastKey = (token: string) => `aicos.qr.past.${token}`

function pastSessions(token: string): string[] {
  try { return JSON.parse(sessionStorage.getItem(pastKey(token)) ?? "[]") as string[] } catch { return [] }
}

/** Scanning the table code gives the token that identifies the table's sitting; every guest call sends it in `X-Table-Session`. */
async function scanTable(token: string): Promise<string> {
  const scanned = rec(await http.post<Raw>("/orders/qr/scan", { qrToken: token }, { anonymous: true }))
  const session = str(scanned.sessionToken)
  try {
    // A paid sitting closes by itself. This phone keeps its token, so the guest still sees the e-bill and how far the drinks are.
    const before = sessionStorage.getItem(sessionKey(token))
    if (before && before !== session) sessionStorage.setItem(pastKey(token), JSON.stringify([before, ...pastSessions(token)].slice(0, 2)))
    sessionStorage.setItem(sessionKey(token), session)
  } catch { /* private mode: the table is scanned again on the next call */ }
  return session
}

/** Runs a guest call with the table session; a session that is unknown or closed is renewed once by scanning the code again. */
async function withSession<T>(token: string, run: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  const headersOf = (session: string) => ({ "X-Table-Session": session })
  let stored: string | null = null
  try { stored = sessionStorage.getItem(sessionKey(token)) } catch { /* see scanTable */ }
  try {
    return await run(headersOf(stored ?? (await scanTable(token))))
  } catch (e) {
    if (e instanceof ApiError && (e.code === "qr.session_invalid" || e.code === "qr.session_closed")) return run(headersOf(await scanTable(token)))
    throw e
  }
}

/** An order as the table sees it. The bill lists orders without `type` and `tableNumber`, so they are filled in here. */
function toQrOrder(o: Raw, tableCode: string): Order {
  const order = toOrder({ ...o, type: o.type ?? "DineIn", tableNumber: o.tableNumber ?? tableCode })
  const lines = recs(o.items).map((i, n) => {
    const options = recs(i.options)
    const known = options.every((x) => optionOf(str(x.optionId)) !== undefined)
    const label = (kind: string) => options.map((x) => optionOf(str(x.optionId))).find((x) => x?.kind === kind)?.label ?? ""
    return {
      ...order.lines[n]!,
      // Options of a menu this tab has not opened (the page was reloaded) are listed by name so the line still tells what was ordered.
      size: known ? [label("size"), ...options.map((x) => optionOf(str(x.optionId))).filter((x) => x?.kind === "topping").map((x) => `+${x!.label}`)].filter(Boolean).join(", ") : options.map((x) => str(x.name)).join(", "),
      sugar: known ? label("sugar") : "",
      ice: known ? label("ice") : "",
    }
  })
  return { ...order, lines, source: "qr" }
}

/** The table-session token of a scanned table, scanning the code first if there is none yet (the real-time channel needs it). */
export async function guestSessionToken(token: string, renew = false): Promise<string> {
  let stored: string | null = null
  try { stored = renew ? null : sessionStorage.getItem(sessionKey(token)) } catch { /* see scanTable */ }
  return stored ?? scanTable(token)
}
