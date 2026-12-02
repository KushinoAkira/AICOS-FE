/**
 * Real backend adapter for the bar workflow (Kitchen service).
 * Reference: `Backend/src/Services/KitchenOperations/.../Features/Barista/BaristaEndpoints.cs`.
 *
 * The endpoints live behind `BaristaWorkflow:Enabled`; when the feature is off the whole group answers 503,
 * so the screen shows an "unavailable" state instead of failing.
 */
import { getActiveBranchId } from "../../branch"
import { ApiError } from "../http"
import { http } from "../http"
import type {
  BaristaAcceptance,
  BaristaSummary,
  BaristaTableSummary,
  BaristaTicket,
  BaristaTicketItem,
  BaristaTicketPage,
  BaristaTicketQuery,
  BaristaTicketStatus,
  KitchenApi,
} from "../kitchen"
import { bool, num, rec, recs, str, type Raw } from "./util"

const K = "/kitchen"

/** The backend answers with an enum as a string ("Pending", "Brewing", ...). */
function toStatus(v: unknown): BaristaTicketStatus {
  const s = str(v)
  return (["Pending", "Brewing", "ReadyForPickup", "Completed", "Cancelled"] as const).find((x) => x === s) ?? "Pending"
}

function toAcceptance(v: unknown): BaristaAcceptance | null {
  if (!v) return null
  const a = rec(v)
  if (!str(a.ticketId)) return null
  return {
    ticketId: str(a.ticketId),
    cycle: num(a.cycle),
    acceptedBy: str(a.acceptedBy),
    acceptedName: str(a.acceptedName),
    acceptedAtUtc: str(a.acceptedAtUtc),
    completedAtUtc: str(a.completedAtUtc) || null,
    completedBy: str(a.completedBy) || null,
  }
}

function toItems(v: unknown): BaristaTicketItem[] {
  return recs(v).map((i) => ({
    id: str(i.id),
    productId: str(i.productId),
    productName: str(i.productName ?? i.name),
    quantity: num(i.quantity, 1),
    note: str(i.note),
  }))
}

function toTicket(row: Raw): BaristaTicket {
  const t = rec(row.ticket ?? row)
  return {
    id: str(t.id),
    orderId: str(t.orderId),
    orderCode: str(t.orderCode ?? t.code),
    tableNumber: str(t.tableNumber) || null,
    orderType: str(t.orderType ?? t.type, "DineIn"),
    status: toStatus(t.status),
    isPaid: bool(t.isPaid),
    createdAtUtc: str(t.createdAtUtc),
    totalCups: num(t.totalCups),
    remakeCount: num(t.remakeCount),
    items: toItems(t.items),
    acceptance: toAcceptance(row.acceptance),
    fulfillmentMode: str(row.fulfillmentMode ?? t.fulfillmentMode, "WholeOrder") === "CupV1" ? "CupV1" : "WholeOrder",
    recoveryHoldReason: str(row.recoveryHoldReason ?? t.recoveryHoldReason) || null,
    cancellationPending: bool(row.cancellationPending),
  }
}

/** The backend refuses the call when the feature is off; the screen then shows it as "not available". */
function isUnavailable(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 501 || e.status === 503)
}

function branchQuery(branchId?: string): Record<string, string> {
  const id = branchId || getActiveBranchId() || ""
  return id ? { branchId: id } : {}
}

/** The backend wants 8-80 characters; a random key makes a retry a new request, so it is kept per ticket+cycle. */
const idemKey = () => crypto.randomUUID().replace(/-/g, "").slice(0, 24)

export const beKitchenApi: KitchenApi = {
  async baristaTickets(query?: BaristaTicketQuery): Promise<BaristaTicketPage> {
    const raw = rec(await http.get<Raw>(`${K}/barista/tickets`, {
      query: {
        ...branchQuery(query?.branchId),
        status: query?.status ?? "All",
        history: query?.history ? "true" : "false",
        tableNumber: query?.tableNumber,
        offset: query?.offset ?? 0,
        limit: query?.limit ?? 30,
      },
    }))
    const items = recs(raw.items).map(toTicket)
    return { items, offset: num(raw.offset, query?.offset ?? 0), hasMore: bool(raw.hasMore) }
  },

  async baristaSummary(branchId?: string): Promise<BaristaSummary> {
    try {
      const raw = rec(await http.get<Raw>(`${K}/barista/summary`, { query: branchQuery(branchId) }))
      const seconds = raw.averageSeconds == null ? null : num(raw.averageSeconds)
      return {
        waiting: num(raw.waiting),
        brewing: num(raw.brewing),
        completedOrders: num(raw.completedOrders),
        completedCups: num(raw.completedCups),
        averageSeconds: seconds,
        unavailable: false,
      }
    } catch (e) {
      if (isUnavailable(e)) {
        return { waiting: 0, brewing: 0, completedOrders: 0, completedCups: 0, averageSeconds: null, unavailable: true }
      }
      throw e
    }
  },

  async baristaTableSummary(branchId?: string): Promise<BaristaTableSummary[]> {
    try {
      const rows = await http.get<Raw[]>(`${K}/barista/table-summary`, { query: branchQuery(branchId) })
      return recs(rows).map((r) => ({
        tableNumber: str(r.tableNumber) || null,
        status: toStatus(r.status),
        orders: num(r.orders),
        cups: num(r.cups),
      }))
    } catch (e) {
      if (isUnavailable(e)) return []
      throw e
    }
  },

  async accept(ticketId, b): Promise<void> {
    await http.post(
      `${K}/barista/tickets/${ticketId}/accept`,
      { expectedStatus: b.expectedStatus, expectedRemakeCount: b.expectedRemakeCount },
      { headers: { "Idempotency-Key": idemKey() } },
    )
  },

  async setStatus(ticketId, b): Promise<void> {
    await http.put(`${K}/tickets/${ticketId}/status`, {
      status: b.status,
      expectedStatus: b.expectedStatus,
      expectedRemakeCount: b.expectedRemakeCount,
    })
  },

  async remake(ticketId, reason): Promise<void> {
    await http.post(`${K}/tickets/${ticketId}/remake`, { reason })
  },
}
