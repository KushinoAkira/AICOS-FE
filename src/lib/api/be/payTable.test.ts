import { afterEach, describe, expect, it, vi } from "vitest"
import { http } from "../http"
import { beOrdersApi } from "./orders"

const order = (id: string, total: number, tableSessionId: string | null) => ({
  id, orderCode: `ORD-${id}`, type: "DineIn", status: "Ready", paymentStatus: "Unpaid", tableNumber: "A01", finalAmount: total, items: [], tableSessionId,
})

describe("collecting a table in cash", () => {
  afterEach(() => vi.restoreAllMocks())

  it("pays a counter order on its own and the QR orders through their session bill", async () => {
    vi.spyOn(http, "get").mockImplementation(async (path: string) => {
      if (path === "/orders") return [order("counter", 100_000, null), order("qr", 40_000, "s1")] as never
      if (path === "/payments/bills") return { id: "bill1", fingerprint: "f".repeat(64), status: "UNPAID", quote: { total: 40_000 } } as never
      throw new Error(path)
    })
    const post = vi.spyOn(http, "post").mockResolvedValue({} as never)

    const { change } = await beOrdersApi.payTable("A01", { method: "cash", received: 150_000 })

    expect(change).toBe(10_000)
    expect(post.mock.calls.map((c) => c[0])).toEqual(["/payments/transactions/cash", "/payments/bills/bill1/payments/cash"])
    expect(post.mock.calls[0][1]).toMatchObject({ orderId: "counter", amount: 100_000, amountTendered: 100_000 })
    expect(post.mock.calls[1][1]).toMatchObject({ sessionId: "s1", amountTendered: 50_000 })
  })
})
