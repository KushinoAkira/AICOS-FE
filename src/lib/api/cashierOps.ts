/**
 * Operational extras of the cashier screen (Mobile `MainCashierDashboardRepository` parity).
 *
 * Two things the backend answers about the counter itself:
 *  - what the counter may do (`durableTableTransfer` — the backend can move a whole session to another table
 *    and keep the history; without it the screen hides "Chuyển bàn" instead of offering a broken action);
 *  - the branch's table-transfer history (a transfer is an operational event, never money).
 *
 * Both are optional: when the backend does not offer them the screen keeps working and says so.
 */
import { env } from "../../config/env"
import { beCashierOpsApi } from "./be/cashierOps"

/** What the counter of this brand may do. */
export interface StaffCapabilities {
  /** The backend can move a whole session to another table and keep the transfer history. */
  durableTableTransfer: boolean
}

/** One table transfer of the branch (Mobile `CashierActivity` "Chuyển bàn"). */
export interface BranchTransferRow {
  id: string
  sessionId: string
  sourceCode: string
  tableCode: string
  createdAtUtc: string
  /** "COMPLETED" once the kitchen confirmed, "PENDING_SYNC" while it waits. */
  syncStatus: string
}

export interface CashierOpsApi {
  capabilities(): Promise<StaffCapabilities>
  branchTransfers(branchId: string): Promise<BranchTransferRow[]>
}

const mockCashierOpsApi: CashierOpsApi = {
  async capabilities(): Promise<StaffCapabilities> {
    return { durableTableTransfer: true }
  },
  async branchTransfers(): Promise<BranchTransferRow[]> {
    return []
  },
}

export const cashierOpsApi: CashierOpsApi = env.useMock ? mockCashierOpsApi : beCashierOpsApi
