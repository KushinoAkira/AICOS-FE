/**
 * Real backend adapter for the cashier operational extras (Ordering service).
 *
 * - `GET /orders/staff/capabilities` — what the counter may do. `DurableTableTransfer` is the flag the
 *   mobile app reads before it offers "Chuyển bàn"; without it the screen must not offer the action.
 * - `GET /orders/qr/transfers?branchId=` — the branch's table-transfer history. It sits behind the same
 *   `TableTransfer:Enabled` switch, so it answers 503 when the feature is off.
 */
import { ApiError } from "../http"
import { http } from "../http"
import type { BranchTransferRow, CashierOpsApi, StaffCapabilities } from "../cashierOps"
import { itemsOf, rec, str, type Raw } from "./util"

function isUnavailable(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 501 || e.status === 503)
}

function toTransfer(r: Raw): BranchTransferRow {
  return {
    id: str(r.id),
    sessionId: str(r.sessionId),
    sourceCode: str(r.sourceCode),
    tableCode: str(r.tableCode),
    createdAtUtc: str(r.createdAtUtc),
    syncStatus: str(r.syncStatus, "COMPLETED"),
  }
}

export const beCashierOpsApi: CashierOpsApi = {
  async capabilities(): Promise<StaffCapabilities> {
    try {
      const raw = rec(await http.get<Raw>("/orders/staff/capabilities"))
      return { durableTableTransfer: raw.durableTableTransfer === true }
    } catch (e) {
      if (isUnavailable(e)) return { durableTableTransfer: false }
      throw e
    }
  },

  async branchTransfers(branchId: string): Promise<BranchTransferRow[]> {
    try {
      const rows = await http.get<Raw[]>("/orders/qr/transfers", { query: { branchId } })
      return itemsOf(rows).map(toTransfer)
    } catch (e) {
      if (isUnavailable(e)) return []
      throw e
    }
  },
}
