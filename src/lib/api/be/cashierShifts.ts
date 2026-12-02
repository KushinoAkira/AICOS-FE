/**
 * Real backend adapter for the cashier money shifts (Payments service).
 * Reference: `Backend/src/Services/Payments/.../Features/CashierShifts/CashierShiftEndpoints.cs`.
 *
 * The group is behind `CashierShifts:Enabled`; when the feature is off it answers 503 and the screen keeps
 * working with the attendance-only handover.
 */
import { getActiveBranchId } from "../../branch"
import { ApiError } from "../http"
import { http } from "../http"
import type { CashierMoneyShift, CashierShiftTransaction, CashierShiftsApi } from "../cashierShifts"
import { bool, num, rec, recs, str, type Raw } from "./util"

/** The backend wants 8-80 characters; a retry with the same key returns the same shift. */
const idemKey = () => crypto.randomUUID().replace(/-/g, "").slice(0, 24)

function isUnavailable(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 501 || e.status === 503)
}

function toShift(v: unknown): CashierMoneyShift {
  const s = rec(v)
  const status = str(s.status).toUpperCase() === "CLOSED" ? "CLOSED" : "OPEN"
  return {
    id: str(s.id),
    code: str(s.code),
    branchId: str(s.branchId),
    cashierId: str(s.cashierId),
    status,
    openedAtUtc: str(s.openedAtUtc),
    closedAtUtc: str(s.closedAtUtc) || null,
    openingCash: num(s.openingCash),
    cashCollected: num(s.cashCollected),
    expectedCash: num(s.expectedCash),
    countedCash: s.countedCash == null ? null : num(s.countedCash),
    difference: s.difference == null ? null : num(s.difference),
    closingNote: str(s.closingNote) || null,
    note: str(s.note) || null,
    transactions: num(s.transactions),
    paidBills: num(s.paidBills),
    canClose: bool(s.canClose),
    needsReconciliation: bool(s.needsReconciliation),
    blocker: str(s.blocker) || null,
    version: num(s.version),
  }
}

function toTransaction(v: unknown): CashierShiftTransaction {
  const r = rec(v)
  return {
    eventId: str(r.eventId),
    billId: str(r.billId) || null,
    orderId: str(r.orderId) || null,
    method: str(r.method),
    amount: num(r.amount),
    paidAtUtc: str(r.paidAtUtc),
    reference: str(r.reference),
    recovered: bool(r.recovered),
  }
}

export const beCashierShiftsApi: CashierShiftsApi = {
  async list(query): Promise<CashierMoneyShift[]> {
    const branchId = query?.branchId || getActiveBranchId() || ""
    const rows = await http.get<Raw[]>("/payments/cashier-shifts", {
      query: {
        branchId: branchId || undefined,
        status: query?.status,
        from: query?.from,
        to: query?.to,
      },
    })
    return recs(rows).map(toShift)
  },

  async detail(id): Promise<CashierMoneyShift> {
    return toShift(await http.get<Raw>(`/payments/cashier-shifts/${id}`))
  },

  async open(b): Promise<CashierMoneyShift> {
    const raw = await http.post(
      "/payments/cashier-shifts",
      { branchId: b.branchId, openingCash: b.openingCash, note: b.note ?? null },
      { headers: { "Idempotency-Key": idemKey() } },
    )
    return toShift(raw)
  },

  async close(id, b): Promise<CashierMoneyShift> {
    const raw = await http.post(
      `/payments/cashier-shifts/${id}/close`,
      { version: b.version, countedCash: b.countedCash, note: b.note ?? null },
      { headers: { "Idempotency-Key": idemKey() } },
    )
    return toShift(raw)
  },

  async transactions(id): Promise<CashierShiftTransaction[]> {
    const rows = await http.get<Raw[]>(`/payments/cashier-shifts/${id}/transactions`)
    return recs(rows).map(toTransaction)
  },
}

export { isUnavailable as isCashierShiftUnavailable }
