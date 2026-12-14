/**
 * Staff table-session operations (parity with Mobile table detail / session bill / cashier home).
 * Separate from ordersApi so mock vs BE can degrade when Payments SessionBill is off.
 */
import { env } from "../../config/env"
import { beSessionOpsApi } from "./be/sessionOps"
import type { DigitalCharge, Order, TableRow } from "./orders"
import { ordersApi } from "./orders"
import { seatingStore } from "../seatingStore"

export interface TableSessionSummary {
  id: string
  branchId: string
  tableId: string
  tableCode: string
  status: "Open" | "Closed"
  openedAtUtc: string
  lastActivityAtUtc: string
  orderCount: number
  due: number
  billRequestedAtUtc: string | null
  billRequestedMethod: "Cash" | "Transfer" | null
}

export interface SessionCloseEligibility {
  sessionId: string
  canClose: boolean
  unservedCount: number
  reasons: string[]
}

/** Unified bill view: Payments SessionBill when on; Ordering quote + order-level pay as fallback. */
export interface SessionBillView {
  mode: "session-bill" | "order-pay"
  sessionId: string
  branchId: string
  tableCode: string
  /** Payments bill id when mode is session-bill. */
  billId: string | null
  fingerprint: string | null
  status: string
  subtotal: number
  discount: number
  total: number
  paid: number
  due: number
  qrAvailable: boolean
  qrProviderCode: string | null
  canCollect: boolean
  unavailable: boolean
  unavailableMessage: string | null
  payment: {
    id: string
    method: string
    status: string
    amount: number
    checkoutUrl: string | null
    change: number | null
  } | null
  lines: {
    orderCode: string
    name: string
    qty: number
    unitPrice: number
    total: number
    size?: string
    sugar?: string
    ice?: string
    toppings?: string[]
    note?: string
  }[]
}

/** One confirmed collection of the branch (the backend sends the receipt as it was stored). */
export interface CashierCollectionRow {
  eventId: string
  billId: string | null
  orderId: string | null
  method: string
  amount: number
  paidAtUtc: string
  reference: string
  recovered: boolean
}

export interface CashierCollections {
  branchId: string
  from: string
  to: string
  /** Money that was actually confirmed — not net sales. */
  total: number
  cashTotal: number
  qrTotal: number
  otherTotal: number
  receiptCount: number
  /** The 100 newest receipts of the range; the server answers at most 100. */
  rows: CashierCollectionRow[]
  /** More receipts than the ones that came with the answer. */
  hasMore: boolean
  /** The backend has the receipt inbox turned off. */
  unavailable: boolean
}

export interface CashierPendingBill {
  sessionId: string
  tableCode: string
  tableId: string
  due: number
  openedAtUtc: string
  billRequested: boolean
  billMethod: "Cash" | "Transfer" | null
}

export interface TransferHistoryRow {
  id: string
  sessionId: string
  sourceCode: string
  tableCode: string
  createdAtUtc: string
  syncStatus: string
}

export type SeatingBillMode = "separate" | "combined"

export interface SeatingLinkView {
  sessionId: string
  groupId: string | null
  members: { sessionId: string; tableId: string; tableCode: string }[]
  /** Cashier preference: combined = show/sum group dues; payments still settle per session unless Payments session-bill is on. */
  billMode: SeatingBillMode | null
  unavailable: boolean
}

export interface SessionDiscountView {
  sessionId: string
  branchId: string
  tableCode: string
  fingerprint: string
  revision: number
  subtotal: number
  discount: number
  total: number
  canEdit: boolean
  reasonCode: string | null
  mode: "percent" | "amount" | null
  value: number | null
  unavailable: boolean
  unavailableMessage: string | null
}

export interface SplitPlanLine {
  orderItemId: string
  orderCode: string
  name: string
  quantity: number
  unitPrice: number
}

export interface SplitPlanGroup {
  id: string
  name: string
  items: { orderItemId: string; quantity: number }[]
  subtotal: number
}

export interface SplitPlanView {
  billId: string
  sessionId: string
  version: number
  fingerprint: string
  editable: boolean
  unavailable: boolean
  unavailableMessage: string | null
  lines: SplitPlanLine[]
  groups: SplitPlanGroup[]
  allocatedSubtotal: number
  unallocatedSubtotal: number
  allocationComplete: boolean
  paymentBlockedReason: string | null
}

function mockSessionOf(t: TableRow, held: boolean): TableSessionSummary {
  const now = new Date().toISOString()
  return {
    id: `mock-session-${t.code}`,
    branchId: t.branchId,
    tableId: t.dbId ?? t.id,
    tableCode: t.code,
    status: "Open",
    openedAtUtc: t.orders[0]?.createdAtUtc ?? now,
    lastActivityAtUtc: t.orders[0]?.createdAtUtc ?? now,
    orderCount: t.orders.length,
    due: t.orders.reduce((s, o) => s + (o.paymentStatus === "Unpaid" ? o.total : 0), 0),
    billRequestedAtUtc: t.billRequested ? now : null,
    billRequestedMethod: t.billMethod ?? null,
    // held-only sessions exist so empty tables can join a seating group before the first order
    ...(held && t.orders.length === 0 ? {} : {}),
  }
}

const mockSessionOpsApi = {
  async sessions(_branchId?: string): Promise<TableSessionSummary[]> {
    const tables = await ordersApi.tables()
    const held = new Set(seatingStore.heldTableCodes())
    return tables
      .filter((t) => t.orders.length > 0 || held.has(t.code))
      .map((t) => mockSessionOf(t, held.has(t.code)))
  },

  async sessionByTable(tableCode: string, branchId?: string): Promise<TableSessionSummary | null> {
    const rows = await mockSessionOpsApi.sessions(branchId)
    const hit = rows.find((s) => s.tableCode === tableCode)
    if (hit) return hit
    // Soft-open: empty table about to be linked still resolves a stable session id.
    const t = (await ordersApi.tables()).find((x) => x.code === tableCode)
    if (!t) return null
    seatingStore.holdTable(tableCode)
    return mockSessionOf(t, true)
  },

  async bill(sessionId: string, table?: TableRow | null): Promise<SessionBillView> {
    const code = table?.code ?? sessionId.replace("mock-session-", "")
    const t = table ?? (await ordersApi.tables()).find((x) => x.code === code) ?? null
    const orders = t?.orders ?? []
    const unpaid = orders.filter((o) => o.paymentStatus === "Unpaid")
    const total = unpaid.reduce((s, o) => s + o.total, 0)
    const paid = orders.filter((o) => o.paymentStatus === "Paid").reduce((s, o) => s + o.total, 0)
    return {
      mode: "order-pay",
      sessionId,
      branchId: t?.branchId ?? "",
      tableCode: code,
      billId: null,
      fingerprint: null,
      status: total <= 0 && paid > 0 ? "PAID" : "UNPAID",
      subtotal: total + paid,
      discount: 0,
      total: total + paid,
      paid,
      due: total,
      qrAvailable: true,
      qrProviderCode: "PayOS",
      canCollect: total > 0,
      unavailable: false,
      unavailableMessage: null,
      payment: null,
      lines: orders.flatMap((o) =>
        o.lines.map((l) => ({
          orderCode: o.code,
          name: l.name,
          qty: l.qty,
          unitPrice: l.unitPrice,
          total: l.unitPrice * l.qty,
          size: l.size,
          sugar: l.sugar,
          ice: l.ice,
          toppings: l.toppings,
          note: l.note,
        })),
      ),
    }
  },

  async payCash(sessionId: string, b: { tableCode: string; received: number; fingerprint?: string | null; billId?: string | null }): Promise<SessionBillView> {
    await ordersApi.payTable(b.tableCode, { method: "cash", received: b.received })
    const tables = await ordersApi.tables()
    return mockSessionOpsApi.bill(sessionId, tables.find((t) => t.code === b.tableCode) ?? null)
  },

  async payQrStart(sessionId: string, b: { tableCode: string; provider: string; fingerprint?: string | null; billId?: string | null }): Promise<DigitalCharge[]> {
    void sessionId
    void b.fingerprint
    void b.billId
    return ordersApi.tablePayStart(b.tableCode, b.provider)
  },

  async closeEligibility(sessionId: string): Promise<SessionCloseEligibility> {
    return { sessionId, canClose: true, unservedCount: 0, reasons: [] }
  },

  async closeSession(sessionId: string, tableCode: string): Promise<void> {
    void sessionId
    // `tableCode` may be UUID or display code — completeTable resolves both in mock/BE.
    await ordersApi.completeTable(tableCode)
  },

  async transfer(sessionId: string, b: { expectedTableId: string; targetQrToken: string }): Promise<{ tableCode: string; syncStatus: string }> {
    void sessionId
    void b.expectedTableId
    const target = (await ordersApi.tables()).find((t) => t.qrToken === b.targetQrToken)
    if (!target) throw new Error("Không tìm thấy bàn đích.")
    return { tableCode: target.code, syncStatus: "COMPLETED" }
  },

  async collections(branchId: string, from: string, to: string): Promise<CashierCollections> {
    const orders = await ordersApi.orders()
    const paid = orders.filter((o) => o.paymentStatus === "Paid")
    const cash = paid.filter((o) => o.paymentMethod === "cash").reduce((s, o) => s + o.total, 0)
    const online = paid.filter((o) => o.paymentMethod === "online").reduce((s, o) => s + o.total, 0)
    return {
      branchId, from, to, total: cash + online, cashTotal: cash, qrTotal: online, otherTotal: 0,
      receiptCount: paid.length, rows: [], hasMore: false, unavailable: false,
    }
  },

  async pendingBills(branchId?: string): Promise<CashierPendingBill[]> {
    const sessions = await mockSessionOpsApi.sessions(branchId)
    return sessions
      .filter((s) => s.due > 0)
      .map((s) => ({
        sessionId: s.id,
        tableCode: s.tableCode,
        tableId: s.tableId,
        due: s.due,
        openedAtUtc: s.openedAtUtc,
        billRequested: !!s.billRequestedAtUtc,
        billMethod: s.billRequestedMethod,
      }))
  },

  async transferHistory(sessionId: string): Promise<TransferHistoryRow[]> {
    void sessionId
    return []
  },

  async seatingLink(sessionId: string): Promise<SeatingLinkView> {
    const code = sessionId.replace(/^mock-session-/, "")
    const view = seatingStore.viewFor(sessionId, code)
    return { ...view, unavailable: false }
  },

  async linkSeating(sessionId: string, targetSessionId: string, billMode: SeatingBillMode = "separate"): Promise<SeatingLinkView> {
    const hostCode = sessionId.replace(/^mock-session-/, "")
    const targetCode = targetSessionId.replace(/^mock-session-/, "")
    const tables = await ordersApi.tables()
    const host = tables.find((t) => t.code === hostCode)
    const target = tables.find((t) => t.code === targetCode)
    if (!host || !target) throw new Error("Không tìm thấy bàn để ghép.")
    seatingStore.holdTable(hostCode)
    seatingStore.holdTable(targetCode)
    const g = seatingStore.link({
      host: { sessionId, tableId: host.dbId ?? host.id, tableCode: host.code },
      targets: [{ sessionId: targetSessionId, tableId: target.dbId ?? target.id, tableCode: target.code }],
      billMode,
    })
    return {
      sessionId,
      groupId: g.groupId,
      members: g.members,
      billMode: g.billMode,
      unavailable: false,
    }
  },

  async unlinkSeating(sessionId: string): Promise<SeatingLinkView> {
    const code = sessionId.replace(/^mock-session-/, "")
    seatingStore.unlink(code)
    return { sessionId, groupId: null, members: [], billMode: null, unavailable: false }
  },

  async dissolveSeating(sessionId: string): Promise<SeatingLinkView> {
    const code = sessionId.replace(/^mock-session-/, "").replace(/^local-/, "")
    const g = seatingStore.groupBySession(sessionId) ?? seatingStore.groupOf(code)
    if (g?.members[0]) seatingStore.dissolve(g.members[0].tableCode)
    else if (code) seatingStore.dissolve(code)
    return { sessionId, groupId: null, members: [], billMode: null, unavailable: false }
  },

  async discount(sessionId: string): Promise<SessionDiscountView> {
    return {
      sessionId, branchId: "", tableCode: "", fingerprint: "mock", revision: 0,
      subtotal: 0, discount: 0, total: 0, canEdit: false, reasonCode: "discount.locked",
      mode: null, value: null, unavailable: true, unavailableMessage: "Giả lập: giảm giá phiên chưa bật.",
    }
  },

  async setDiscount(sessionId: string, b: { mode: "percent" | "amount"; value: number; reason: string; fingerprint: string; revision: number }): Promise<SessionDiscountView> {
    void b
    return mockSessionOpsApi.discount(sessionId)
  },

  async splitPlan(billId: string, sessionId: string): Promise<SplitPlanView> {
    void billId
    return {
      billId, sessionId, version: 0, fingerprint: "", editable: false, unavailable: true,
      unavailableMessage: "Giả lập: tách hóa đơn nháp chưa bật.",
      lines: [], groups: [], allocatedSubtotal: 0, unallocatedSubtotal: 0, allocationComplete: false,
      paymentBlockedReason: "Chỉ nhóm nháp — chưa thu tiền theo nhóm.",
    }
  },

  async saveSplitPlan(billId: string, body: { sessionId: string; version: number; fingerprint: string; groups: { id: string; name: string; items: { orderItemId: string; quantity: number }[] }[] }): Promise<SplitPlanView> {
    return mockSessionOpsApi.splitPlan(billId, body.sessionId)
  },
}

export type SessionOpsApi = typeof mockSessionOpsApi

export const sessionOpsApi: SessionOpsApi = env.useMock ? mockSessionOpsApi : beSessionOpsApi

/** Helpers shared by cashier table UI. */
export function billOfOrders(orders: Order[]): number {
  return orders.filter((o) => o.paymentStatus === "Unpaid").reduce((s, o) => s + o.total, 0)
}

export function isTableSettled(t: TableRow): boolean {
  return t.orders.length > 0 && t.orders.every((o) => o.paymentStatus === "Paid" || o.paymentStatus === "Refunded")
}

/** Unpaid dine-in orders not yet on the table: a table pays once its drinks are brought out, so these hold the bill. */
export function unservedOrders(orders: Order[]): Order[] {
  return orders.filter((o) => o.paymentStatus === "Unpaid" && !o.deliveredAtUtc
    && o.status !== "Served" && o.status !== "PickedUp" && o.status !== "Cancelled" && o.status !== "Unfulfillable" && o.status !== "NoShow")
}

/** Why the cashier cannot take the money of this table yet, or null when it can. */
export function collectBlockedReason(orders: Order[]): string | null {
  const waiting = unservedOrders(orders)
  return waiting.length === 0 ? null : `Chưa thu được: còn ${waiting.length} đơn chưa mang ra bàn (${waiting.map((o) => o.code).join(", ")}). Bấm "Đã mang ra bàn" ở Phục vụ và giao món trước.`
}
