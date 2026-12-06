import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, http } from "../http"
import type { TableRow } from "../orders"
import { beSessionOpsApi } from "./sessionOps"
import { collectBlockedReason } from "../sessionOps"

const table = {
  code: "A01",
  branchId: "b1",
  orders: [
    { code: "ORD-1", total: 40_000, paymentStatus: "Unpaid", lines: [{ name: "Latte", qty: 1, unitPrice: 40_000 }] },
  ],
} as unknown as TableRow

describe("table bill with an order placed outside a QR session", () => {
  afterEach(() => vi.restoreAllMocks())

  it("is collected order by order instead of showing an error", async () => {
    vi.spyOn(http, "get").mockImplementation(async (path: string) => {
      if (path === "/payments/bills") {
        throw new ApiError(409, "Existing order payments require reconciliation before collecting a session bill.", "billing.legacy_payment")
      }
      throw new ApiError(404, "not found")
    })

    const bill = await beSessionOpsApi.bill("local-A01", table)

    expect(bill.mode).toBe("order-pay")
    expect(bill.due).toBe(40_000)
    expect(bill.canCollect).toBe(true)
  })

  it("still reports any other payments error", async () => {
    vi.spyOn(http, "get").mockRejectedValue(new ApiError(409, "Bill is paid or requires reconciliation.", "billing.not_collectible"))

    await expect(beSessionOpsApi.bill("s1", table)).rejects.toThrow("Bill is paid")
  })
})

describe("a table pays once its drinks are on the table", () => {
  const o = (code: string, status: string, deliveredAtUtc?: string, paymentStatus = "Unpaid") => ({ code, status, deliveredAtUtc, paymentStatus }) as never

  it("holds the bill while an order is still being made or waiting to be brought out", () => {
    expect(collectBlockedReason([o("ORD-1", "Ready", "2026-12-05T10:00:00Z"), o("ORD-2", "Ready")])).toContain("ORD-2")
    expect(collectBlockedReason([o("ORD-3", "Preparing")])).toContain("chưa mang ra bàn")
  })

  it("lets the cashier collect once everything was brought out", () => {
    expect(collectBlockedReason([o("ORD-1", "Ready", "2026-12-05T10:00:00Z"), o("ORD-2", "Served"), o("ORD-3", "Cancelled")])).toBeNull()
  })
})
