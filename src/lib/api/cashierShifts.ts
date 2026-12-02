/**
 * Money shifts of the cashier (Payments service) — parity with Mobile `MainCashierShiftRepository`.
 *
 * A money shift is the cash drawer: it is opened with the money the cashier counted and closed with the
 * money that was actually in the drawer. When the counted cash differs from the expected cash the backend
 * wants a note explaining the difference; the ledger is never adjusted automatically.
 *
 * The endpoints sit behind `CashierShifts:Enabled`; when the feature is off the group answers 503 and the
 * screen shows the shift card as "not available".
 */
import { env } from "../../config/env"
import { beCashierShiftsApi } from "./be/cashierShifts"

/** One confirmed collection of the drawer (the backend sends the receipt as it was stored). */
export interface CashierShiftTransaction {
  eventId: string
  /** A session bill has a bill id; an order-level payment does not. */
  billId: string | null
  orderId: string | null
  method: string
  amount: number
  paidAtUtc: string
  reference: string
  /** A recovered receipt is not booked into the old shift. */
  recovered: boolean
}

export interface CashierMoneyShift {
  id: string
  code: string
  branchId: string
  cashierId: string
  status: "OPEN" | "CLOSED"
  openedAtUtc: string
  closedAtUtc: string | null
  openingCash: number
  /** Cash collected in this shift. */
  cashCollected: number
  /** The cash the drawer should hold: opening + collected. */
  expectedCash: number
  /** What the cashier counted when closing (null while the shift is open). */
  countedCash: number | null
  /** counted - expected; null while the shift is open. */
  difference: number | null
  closingNote: string | null
  note: string | null
  transactions: number
  paidBills: number
  /** The backend refuses the closing while a payment still needs reconciliation. */
  canClose: boolean
  needsReconciliation: boolean
  blocker: string | null
  version: number
}

export interface CashierShiftsApi {
  list(query?: { branchId?: string; status?: "OPEN" | "CLOSED"; from?: string; to?: string }): Promise<CashierMoneyShift[]>
  detail(id: string): Promise<CashierMoneyShift>
  /** Opens the drawer with the counted money. */
  open(b: { branchId: string; openingCash: number; note?: string }): Promise<CashierMoneyShift>
  /** Closes the drawer: `version` guards against a stale screen. */
  close(id: string, b: { version: number; countedCash: number; note?: string }): Promise<CashierMoneyShift>
  transactions(id: string): Promise<CashierShiftTransaction[]>
}

const mockShifts = new Map<string, CashierMoneyShift>()
let mockSeq = 0

const mockCashierShiftsApi: CashierShiftsApi = {
  async list(query): Promise<CashierMoneyShift[]> {
    const rows = [...mockShifts.values()]
    return rows
      .filter((s) => (query?.status ? s.status === query.status : true))
      .sort((a, b) => b.openedAtUtc.localeCompare(a.openedAtUtc))
  },

  async detail(id): Promise<CashierMoneyShift> {
    const s = mockShifts.get(id)
    if (!s) throw new Error("Không tìm thấy ca thu ngân.")
    return s
  },

  async open(b): Promise<CashierMoneyShift> {
    const open = [...mockShifts.values()].find((s) => s.status === "OPEN")
    if (open) throw new Error("Đã có ca thu ngân đang mở.")
    const id = `mock-shift-${++mockSeq}`
    const shift: CashierMoneyShift = {
      id,
      code: `CA-MOCK${String(mockSeq).padStart(3, "0")}`,
      branchId: b.branchId,
      cashierId: "me",
      status: "OPEN",
      openedAtUtc: new Date().toISOString(),
      closedAtUtc: null,
      openingCash: b.openingCash,
      cashCollected: 0,
      expectedCash: b.openingCash,
      countedCash: null,
      difference: null,
      closingNote: null,
      note: b.note ?? null,
      transactions: 0,
      paidBills: 0,
      canClose: true,
      needsReconciliation: false,
      blocker: null,
      version: 1,
    }
    mockShifts.set(id, shift)
    return shift
  },

  async close(id, b): Promise<CashierMoneyShift> {
    const s = mockShifts.get(id)
    if (!s) throw new Error("Không tìm thấy ca thu ngân.")
    const difference = b.countedCash - s.expectedCash
    if (difference !== 0 && !(b.note ?? "").trim()) throw new Error("Cần ghi lý do chênh lệch.")
    const closed: CashierMoneyShift = {
      ...s,
      status: "CLOSED",
      closedAtUtc: new Date().toISOString(),
      countedCash: b.countedCash,
      difference,
      closingNote: b.note ?? null,
      version: s.version + 1,
    }
    mockShifts.set(id, closed)
    return closed
  },

  async transactions(): Promise<CashierShiftTransaction[]> {
    return []
  },
}

export const cashierShiftsApi: CashierShiftsApi = env.useMock ? mockCashierShiftsApi : beCashierShiftsApi
