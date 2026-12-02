/**
 * The data the cashier dashboard and the overview screen share (Mobile `CashierDashboardController` parity).
 *
 * Every piece is optional in the sense that the backend may not offer it: the money shifts, the receipt
 * inbox and the table-transfer history each sit behind a feature switch. A missing feature is reported
 * as such — never as zero money.
 */
import { useQuery } from "@tanstack/react-query"
import { cashierOpsApi } from "../lib/api/cashierOps"
import { cashierShiftsApi, type CashierMoneyShift } from "../lib/api/cashierShifts"
import { sessionOpsApi, type CashierCollectionRow } from "../lib/api/sessionOps"
import { useActiveBranch } from "./useActiveBranch"
import { pollWhile, useBranchRealtime } from "../lib/realtime"
import type { CashierActivityItem } from "../components/cashier/CashierMoney"
import { collectionMethodLabel } from "../components/cashier/CashierMoney"

export interface CashierDashboardData {
  /** The open money shift of this cashier, if any. */
  openShift: CashierMoneyShift | null
  /** The last closed money shift of this cashier. */
  lastClosedShift: CashierMoneyShift | null
  /** Every money shift of the branch (the cashier's own when the backend scopes it). */
  shifts: CashierMoneyShift[]
  /** The confirmed receipts of the period. */
  rows: CashierCollectionRow[]
  /** The branch's table transfers (only when the backend confirms the durable transfer feature). */
  transfers: { id: string; sourceCode: string; tableCode: string; createdAtUtc: string; syncStatus: string }[]
  /** The backend did not answer the money shifts (feature off). */
  shiftsUnavailable: boolean
  /** The backend did not answer the receipt inbox (feature off). */
  collectionsUnavailable: boolean
  /** The backend did not confirm the durable table transfer. */
  transferEnabled: boolean
  /** The backend did not answer the capabilities at all. */
  capabilitiesUnavailable: boolean
}

/**
 * The activity feed of the cashier screens: confirmed collections (money), table transfers and closed
 * shifts (operations). Sorted newest first.
 */
export function buildActivities(
  rows: CashierCollectionRow[],
  transfers: CashierDashboardData["transfers"],
  shifts: CashierMoneyShift[],
  period?: { from: string; to: string },
): CashierActivityItem[] {
  const inPeriod = (at: string) => !period || (at >= period.from && at < period.to)
  const items: CashierActivityItem[] = [
    ...rows.map((r) => ({
      id: `payment:${r.eventId}`,
      title: collectionMethodLabel(r.method),
      subtitle: `${Math.round(r.amount).toLocaleString("vi-VN")} ₫ · ${r.reference}`,
      atUtc: r.paidAtUtc,
      financial: true,
    })),
    ...transfers.filter((t) => inPeriod(t.createdAtUtc)).map((t) => ({
      id: `transfer:${t.id}`,
      title: `Chuyển bàn ${t.sourceCode} → ${t.tableCode}`,
      subtitle: t.syncStatus === "COMPLETED" ? "Đã đồng bộ · Không phải khoản thu" : "Đang chờ đồng bộ",
      atUtc: t.createdAtUtc,
      financial: false,
    })),
    ...shifts
      .filter((s) => s.closedAtUtc && inPeriod(s.closedAtUtc))
      .map((s) => ({
        id: `shift:${s.id}`,
        title: `Kết ca ${s.code}`,
        subtitle: "Lịch sử ca · Không cộng thêm vào tổng thu",
        atUtc: s.closedAtUtc!,
        financial: false,
      })),
  ]
  return items.sort((a, b) => b.atUtc.localeCompare(a.atUtc))
}

/**
 * Loads the cashier dashboard data of the active branch for a period.
 *
 * `from`/`to` are the UTC instants of the Vietnam business days of the period.
 */
export function useCashierDashboard(from: string, to: string, enabled = true) {
  const { branchId } = useActiveBranch()
  const live = useBranchRealtime()
  const on = enabled && !!branchId

  const shifts = useQuery({
    queryKey: ["cashier-money-shifts", branchId],
    queryFn: () => cashierShiftsApi.list({ branchId: branchId ?? undefined }),
    enabled: on,
    retry: false,
  })

  const collections = useQuery({
    queryKey: ["cashier-collections", branchId, from, to],
    queryFn: () => sessionOpsApi.collections(branchId!, from, to),
    enabled: on,
    refetchInterval: pollWhile(live, 20000),
  })

  const capabilities = useQuery({
    queryKey: ["cashier-capabilities"],
    queryFn: () => cashierOpsApi.capabilities(),
    staleTime: 5 * 60_000,
    retry: false,
  })

  const transfers = useQuery({
    queryKey: ["cashier-transfers", branchId],
    queryFn: () => cashierOpsApi.branchTransfers(branchId!),
    enabled: !!branchId && capabilities.data?.durableTableTransfer === true,
    retry: false,
  })

  const shiftRows = shifts.data ?? []
  const openShift = shiftRows.find((s) => s.status === "OPEN") ?? null
  const lastClosedShift = shiftRows.find((s) => s.status === "CLOSED") ?? null

  return {
    branchId,
    openShift,
    lastClosedShift,
    shifts: shiftRows,
    rows: collections.data?.rows ?? [],
    /** The confirmed money of the period, split by method. */
    cashTotal: collections.data?.cashTotal ?? 0,
    qrTotal: collections.data?.qrTotal ?? 0,
    otherTotal: collections.data?.otherTotal ?? 0,
    totalCollected: collections.data?.total ?? 0,
    receiptCount: collections.data?.receiptCount ?? 0,
    transfers: transfers.data ?? [],
    shiftsUnavailable: shifts.isError,
    collectionsUnavailable: collections.data?.unavailable ?? collections.isError,
    transferEnabled: capabilities.data?.durableTableTransfer === true,
    capabilitiesUnavailable: capabilities.isError,
    isLoading: shifts.isPending || collections.isPending,
  }
}
