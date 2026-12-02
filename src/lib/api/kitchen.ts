/**
 * Barista workflow of the bar (Kitchen service) — parity with Mobile `MainBaristaRepository` / `MainBaristaTicketRepository`.
 *
 * The bar has its own ticket list (`/kitchen/barista/tickets`), not the order list: a ticket is what the bar
 * actually prepares. When `BaristaWorkflow:Enabled` is on, the backend refuses a status change before the
 * barista accepted the preparation cycle (`barista.accept_required`), so accepting is the first step of every
 * ticket, exactly like on Mobile.
 *
 * Separate from `ordersApi` so the screen can degrade when the feature is off (the group answers 503).
 */
import { env } from "../../config/env"
import { beKitchenApi } from "./be/kitchen"
import { ordersApi, type Order } from "./orders"

export type BaristaTicketStatus = "Pending" | "Brewing" | "ReadyForPickup" | "Completed" | "Cancelled"

/** What the bar does with a ticket: the whole order at once, or cup by cup. */
export type FulfillmentMode = "WholeOrder" | "CupV1"

export interface BaristaTicketItem {
  id: string
  productId: string
  productName: string
  quantity: number
  note: string
}

/** Who took the ticket over, and when it was finished. */
export interface BaristaAcceptance {
  ticketId: string
  cycle: number
  acceptedBy: string
  acceptedName: string
  acceptedAtUtc: string
  completedAtUtc: string | null
  completedBy: string | null
}

export interface BaristaTicket {
  id: string
  orderId: string
  orderCode: string
  /** null = takeaway. */
  tableNumber: string | null
  orderType: string
  status: BaristaTicketStatus
  isPaid: boolean
  createdAtUtc: string
  totalCups: number
  /** How many times the ticket was brewed again; the acceptance belongs to one cycle. */
  remakeCount: number
  items: BaristaTicketItem[]
  acceptance: BaristaAcceptance | null
  fulfillmentMode: FulfillmentMode
  /** Set when a manager has to look at the ticket before the bar may work on it. */
  recoveryHoldReason: string | null
  /** The order is being cancelled and the backend is still checking it. */
  cancellationPending: boolean
}

export interface BaristaTicketPage {
  items: BaristaTicket[]
  offset: number
  hasMore: boolean
}

/** The four numbers the barista screen shows (Mobile `BaristaSummaryPanel`). */
export interface BaristaSummary {
  waiting: number
  brewing: number
  completedOrders: number
  completedCups: number
  /** Average seconds from acceptance to completion; null when nothing was finished yet. */
  averageSeconds: number | null
  unavailable: boolean
}

/** How much work each table still has (Mobile `_tableCounts`). */
export interface BaristaTableSummary {
  tableNumber: string | null
  status: BaristaTicketStatus
  orders: number
  cups: number
}

export interface BaristaTicketQuery {
  branchId?: string
  status?: "All" | "Waiting" | "Pending" | "Brewing" | "ReadyForPickup"
  /** Closed tickets instead of the open ones. */
  history?: boolean
  tableNumber?: string
  offset?: number
  limit?: number
}

export interface KitchenApi {
  baristaTickets(query?: BaristaTicketQuery): Promise<BaristaTicketPage>
  baristaSummary(branchId?: string): Promise<BaristaSummary>
  baristaTableSummary(branchId?: string): Promise<BaristaTableSummary[]>
  /** Takes the preparation cycle over; the backend prints the slip. */
  accept(ticketId: string, b: { expectedStatus: BaristaTicketStatus; expectedRemakeCount: number }): Promise<void>
  /** Brewing / ReadyForPickup for the current cycle. */
  setStatus(ticketId: string, b: { status: "Brewing" | "ReadyForPickup"; expectedStatus: BaristaTicketStatus; expectedRemakeCount: number }): Promise<void>
  /** "Pha lại": the ticket goes back to brewing with a new cycle. */
  remake(ticketId: string, reason: string): Promise<void>
}

/** Where the mock keeps the tickets it derived from the demo orders. */
const mockTickets = new Map<string, BaristaTicket>()
const mockAcceptances = new Map<string, BaristaAcceptance>()

function mockTicketOf(o: Order): BaristaTicket {
  const id = `mock-ticket-${o.id}`
  const existing = mockTickets.get(id)
  if (existing) return existing
  const status: BaristaTicketStatus = o.status === "Preparing" ? "Brewing" : o.status === "Ready" ? "ReadyForPickup" : o.status === "Pending" ? "Pending" : "Completed"
  const ticket: BaristaTicket = {
    id,
    orderId: o.id,
    orderCode: o.code,
    tableNumber: o.tableCode || null,
    orderType: o.channel === "takeaway" ? "Takeaway" : "DineIn",
    status,
    isPaid: o.paymentStatus === "Paid",
    createdAtUtc: o.createdAtUtc,
    totalCups: o.lines.reduce((s, l) => s + l.qty, 0),
    remakeCount: 0,
    items: o.lines.map((l, i) => ({ id: `${id}-i${i}`, productId: l.productId, productName: l.name, quantity: l.qty, note: l.note })),
    acceptance: mockAcceptances.get(id) ?? null,
    fulfillmentMode: "WholeOrder",
    recoveryHoldReason: null,
    cancellationPending: false,
  }
  mockTickets.set(id, ticket)
  return ticket
}

const mockKitchenApi: KitchenApi = {
  async baristaTickets(query?: BaristaTicketQuery): Promise<BaristaTicketPage> {
    const orders = await ordersApi.orders()
    const rows = orders.filter((o) => o.paymentStatus === "Paid").map(mockTicketOf)
    const filtered = rows.filter((t) => {
      if (query?.history) return t.status === "Completed" || t.status === "Cancelled"
      if (t.status === "Completed" || t.status === "Cancelled") return false
      if (query?.tableNumber && t.tableNumber !== query.tableNumber) return false
      if (query?.status === "Waiting") return t.acceptance === null
      if (query?.status && query.status !== "All" && t.status !== query.status) return false
      return true
    })
    const offset = query?.offset ?? 0
    const limit = query?.limit ?? 30
    const items = filtered.slice(offset, offset + limit)
    return { items, offset, hasMore: filtered.length > offset + items.length }
  },

  async baristaSummary(): Promise<BaristaSummary> {
    const page = await mockKitchenApi.baristaTickets({ limit: 100 })
    const done = Array.from(mockAcceptances.values())
    const seconds = done.map((a) => (a.completedAtUtc ? (Date.parse(a.completedAtUtc) - Date.parse(a.acceptedAtUtc)) / 1000 : null)).filter((x): x is number => x != null)
    return {
      waiting: page.items.filter((t) => t.acceptance === null && t.status === "Pending").length,
      brewing: page.items.filter((t) => t.status === "Brewing").length,
      completedOrders: done.length,
      completedCups: done.length,
      averageSeconds: seconds.length ? seconds.reduce((s, x) => s + x, 0) / seconds.length : null,
      unavailable: false,
    }
  },

  async baristaTableSummary(): Promise<BaristaTableSummary[]> {
    const page = await mockKitchenApi.baristaTickets({ limit: 100 })
    const map = new Map<string, BaristaTableSummary>()
    for (const t of page.items) {
      const key = `${t.tableNumber ?? "takeaway"}|${t.status}`
      const row = map.get(key)
      if (row) {
        row.orders += 1
        row.cups += t.totalCups
      } else {
        map.set(key, { tableNumber: t.tableNumber, status: t.status, orders: 1, cups: t.totalCups })
      }
    }
    return [...map.values()]
  },

  async accept(ticketId, b): Promise<void> {
    const ticket = mockTickets.get(ticketId)
    if (!ticket) throw new Error("Không tìm thấy phiếu.")
    if (ticket.remakeCount !== b.expectedRemakeCount) throw new Error("Phiếu đã thay đổi. Tải lại.")
    const acceptance: BaristaAcceptance = {
      ticketId,
      cycle: b.expectedRemakeCount,
      acceptedBy: "me",
      acceptedName: "Nhân viên",
      acceptedAtUtc: new Date().toISOString(),
      completedAtUtc: null,
      completedBy: null,
    }
    mockAcceptances.set(ticketId, acceptance)
    ticket.acceptance = acceptance
    // Accepting a whole-order ticket starts the brewing, like the backend does.
    if (ticket.fulfillmentMode === "WholeOrder" && ticket.status === "Pending") ticket.status = "Brewing"
  },

  async setStatus(ticketId, b): Promise<void> {
    const ticket = mockTickets.get(ticketId)
    if (!ticket) throw new Error("Không tìm thấy phiếu.")
    if (!ticket.acceptance) throw new Error("Phải tiếp nhận phiếu trước.")
    ticket.status = b.status === "ReadyForPickup" ? "ReadyForPickup" : "Brewing"
    if (b.status === "ReadyForPickup" && ticket.acceptance) {
      ticket.acceptance.completedAtUtc = new Date().toISOString()
      ticket.acceptance.completedBy = "me"
    }
  },

  async remake(ticketId, reason): Promise<void> {
    const ticket = mockTickets.get(ticketId)
    if (!ticket) throw new Error("Không tìm thấy phiếu.")
    ticket.remakeCount += 1
    ticket.status = "Brewing"
    ticket.acceptance = null
    mockAcceptances.delete(ticketId)
    void reason
  },
}

export type { KitchenApi as KitchenOperationsApi }

export const kitchenApi: KitchenApi = env.useMock ? mockKitchenApi : beKitchenApi
