import { afterEach, describe, expect, it, vi } from "vitest"
import { http } from "../http"
import { beOrdersApi } from "./orders"

vi.mock("../../branch", async (original) => ({ ...(await original<typeof import("../../branch")>()), getActiveBranchId: () => "branch-1" }))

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

describe("starting a table QR payment", () => {
  afterEach(() => vi.restoreAllMocks())

  it("opens the aggregate session bill QR instead of per-order transactions", async () => {
    const fingerprint = "f".repeat(64)
    vi.spyOn(http, "get").mockImplementation(async (path: string) => {
      if (path === "/orders") return [order("qr", 35_000, "s1")] as never
      if (path === "/payments/bills") return { id: "bill1", fingerprint, status: "DRAFT", quote: { total: 35_000, tableCode: "A01" } } as never
      throw new Error(path)
    })
    const post = vi.spyOn(http, "post").mockResolvedValue({
      sessionId: "s1",
      quote: { total: 35_000, tableCode: "A01" },
      payment: { id: "pay1", amount: 35_000, status: "PENDING", transactionRef: "AICOS123", bankQrPayload: "000201", checkoutUrl: "" },
    } as never)

    const charges = await beOrdersApi.tablePayStart("A01", "PayOS")

    expect(post.mock.calls.map((c) => c[0])).toEqual(["/payments/bills/bill1/payments/qr"])
    expect(post.mock.calls[0][1]).toMatchObject({ sessionId: "s1", fingerprint, providerCode: "PayOS" })
    expect(charges).toHaveLength(1)
    expect(charges[0]).toMatchObject({ id: "pay1", amount: 35_000, billId: "bill1", bankQrPayload: "000201", state: "Pending" })
  })

  it("resolves the open table session when the order list omits tableSessionId", async () => {
    const fingerprint = "f".repeat(64)
    vi.spyOn(http, "get").mockImplementation(async (path: string) => {
      if (path === "/orders") return [order("orphan", 35_000, null)] as never
      if (path === "/orders/qr/sessions") return [{ id: "s1", tableCode: "A01", status: "Open" }] as never
      if (path === "/payments/bills") return { id: "bill1", fingerprint, status: "DRAFT", quote: { total: 35_000, tableCode: "A01" } } as never
      throw new Error(path)
    })
    const post = vi.spyOn(http, "post").mockResolvedValue({
      sessionId: "s1",
      quote: { total: 35_000, tableCode: "A01" },
      payment: { id: "pay1", amount: 35_000, status: "PENDING", transactionRef: "AICOS123", bankQrPayload: "000201", checkoutUrl: "" },
    } as never)

    const charges = await beOrdersApi.tablePayStart("A01", "PayOS")

    expect(post.mock.calls.map((c) => c[0])).toEqual(["/payments/bills/bill1/payments/qr"])
    expect(charges[0]).toMatchObject({ billId: "bill1", amount: 35_000 })
  })
})

describe("a dine-in order rung up at the counter", () => {
  afterEach(() => vi.restoreAllMocks())

  it("scans the table QR first, then places the order on that open session", async () => {
    vi.spyOn(http, "get").mockResolvedValue([{ id: "area", name: "Tầng 1", tables: [{ id: "t-b00", tableCode: "B00", qrToken: "qr-b00" }] }] as never)
    const post = vi.spyOn(http, "post").mockImplementation(async (path: string) => {
      if (path === "/orders/qr/scan") return { sessionId: "sess-b00", tableCode: "B00" } as never
      if (path === "/orders") return { id: "o1", orderCode: "ORD-1", type: "DineIn", tableNumber: "B00", items: [] } as never
      throw new Error(path)
    })

    await beOrdersApi.place("B00", [{ productId: "p1", qty: 1, note: "", size: "", sugar: "", ice: "", unitPrice: 32_000, name: "Bạc xỉu" }] as never)

    expect(post.mock.calls.map((c) => c[0])).toEqual(["/orders/qr/scan", "/orders"])
    expect(post.mock.calls[0][1]).toMatchObject({ qrToken: "qr-b00" })
    expect(post.mock.calls[1][1]).toMatchObject({
      type: "DineIn",
      tableNumber: "B00",
      tableId: "t-b00",
      tableQrToken: "qr-b00",
      expectedSessionId: "sess-b00",
    })
  })
})
