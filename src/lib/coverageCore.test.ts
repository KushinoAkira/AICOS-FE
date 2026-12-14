import { beforeEach, describe, expect, it, vi } from "vitest"
import { addDays, mondayOf } from "./dates"
import { tierOf } from "./loyalty"
import { mediaUrl } from "./media"
import { branchOrderLink, brandCodeOf, tenantIdOfToken } from "./branchQr"
import { buildVietQrDynamic, transferContentOf, vietQrCrc } from "./vietQr"
import { toppingKey, toppingLibrary } from "./toppingCatalog"
import { aiChatKey, clearAiChatsForUser, loadAiChat, saveAiChat, type StoredChatMsg } from "./aiChatStore"
import { readGuestHistory, rememberGuestOrder } from "./guestHistory"
import { clearActiveBranchId, getActiveBranchId, setActiveBranchId } from "./branch"
import { isBranchSelectionPending, setBranchSelectionPending } from "./branchSelection"

class MemoryStorage implements Storage {
  private readonly rows = new Map<string, string>()

  get length() { return this.rows.size }
  clear() { this.rows.clear() }
  getItem(key: string) { return this.rows.get(key) ?? null }
  key(index: number) { return [...this.rows.keys()][index] ?? null }
  removeItem(key: string) { this.rows.delete(key) }
  setItem(key: string, value: string) { this.rows.set(key, String(value)) }
}

const session = new MemoryStorage()
const local = new MemoryStorage()

beforeEach(() => {
  session.clear()
  local.clear()
  vi.stubGlobal("sessionStorage", session)
  vi.stubGlobal("localStorage", local)
  vi.stubGlobal("window", { dispatchEvent: vi.fn() })
})

describe("calendar and membership decisions", () => {
  it("adds calendar days across month, leap-day and year boundaries", () => {
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29")
    expect(addDays("2024-02-29", 1)).toBe("2024-03-01")
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
  })

  it("finds Monday for Monday and Sunday keys", () => {
    expect(mondayOf("2026-06-08")).toBe("2026-06-08")
    expect(mondayOf("2026-06-14")).toBe("2026-06-08")
  })

  it("selects each loyalty tier at its threshold and caps progress at the top tier", () => {
    expect(tierOf(299)).toEqual({ name: "Thành viên", next: "Bạc", toNext: 1 })
    expect(tierOf(300)).toEqual({ name: "Bạc", next: "Vàng", toNext: 500 })
    expect(tierOf(800)).toEqual({ name: "Vàng", next: "Kim cương", toNext: 1200 })
    expect(tierOf(2000)).toEqual({ name: "Kim cương", next: null, toNext: 0 })
    expect(tierOf(2500)).toEqual({ name: "Kim cương", next: null, toNext: 0 })
  })
})

describe("tenant and branch scoped browser state", () => {
  it("normalizes branch ids and emits a change only when the stored value changes", () => {
    setActiveBranchId(" branch-1 ")
    expect(getActiveBranchId()).toBe("branch-1")
    expect(window.dispatchEvent).toHaveBeenCalledTimes(1)

    setActiveBranchId("branch-1")
    expect(window.dispatchEvent).toHaveBeenCalledTimes(1)
    setActiveBranchId("  ")
    expect(getActiveBranchId()).toBe("branch-1")

    clearActiveBranchId()
    expect(getActiveBranchId()).toBeNull()
    expect(window.dispatchEvent).toHaveBeenCalledTimes(2)
  })

  it("keeps pending branch selection in session storage", () => {
    expect(isBranchSelectionPending()).toBe(false)
    setBranchSelectionPending(true)
    expect(isBranchSelectionPending()).toBe(true)
    setBranchSelectionPending(false)
    expect(isBranchSelectionPending()).toBe(false)
  })

  it("builds encoded branch menu links and resolves tenant ids case-insensitively", () => {
    expect(branchOrderLink("cà phê", "branch / 1", "https://shop.test///"))
      .toBe("https://shop.test/b/c%C3%A0%20ph%C3%AA?branch=branch%20%2F%201")
    expect(brandCodeOf([{ id: "ABC-123", slug: "cafe" }], "abc-123")).toBe("cafe")
    expect(brandCodeOf([{ id: "ABC-123", slug: "cafe" }], "missing")).toBeNull()
  })

  it("reads only a string tenant_id claim and safely rejects malformed tokens", () => {
    const payload = btoa(JSON.stringify({ tenant_id: "tenant-1" }))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    expect(tenantIdOfToken(`header.${payload}.signature`)).toBe("tenant-1")
    expect(tenantIdOfToken(`header.${btoa(JSON.stringify({ tenant_id: 4 }))}.signature`)).toBeNull()
    expect(tenantIdOfToken("not-a-token")).toBeNull()
  })
})

describe("local convenience data", () => {
  it("upserts and removes toppings within the selected catalog key", () => {
    toppingLibrary.save({ id: "pearl", label: "Pearl", priceDelta: 5000 }, "cafe-a")
    toppingLibrary.save({ id: "pearl", label: "Black pearl", priceDelta: 7000 }, "cafe-a")
    toppingLibrary.save({ id: "pearl", label: "Pearl", priceDelta: 3000 }, "cafe-b")

    expect(toppingLibrary.list("cafe-a")).toEqual([{ id: "pearl", label: "Black pearl", priceDelta: 7000 }])
    expect(toppingLibrary.list("cafe-b")).toEqual([{ id: "pearl", label: "Pearl", priceDelta: 3000 }])
    expect(toppingLibrary.findByLabel(" BLACK PEARL ", "cafe-a")?.id).toBe("pearl")
    expect(toppingKey("  Oolong ")).toBe("oolong")

    toppingLibrary.remove("pearl", "cafe-a")
    expect(toppingLibrary.list("cafe-a")).toEqual([])
    expect(toppingLibrary.list("cafe-b")).toHaveLength(1)
  })

  it("returns an empty topping catalog for corrupt stored JSON", () => {
    local.setItem("aicos.toppingCatalog.cafe-a", "{")
    expect(toppingLibrary.list("cafe-a")).toEqual([])
  })

  it("keeps AI chats isolated by user, brand and branch and trims to the newest 60 messages", () => {
    const key = aiChatKey(" user-1 ", " Cafe-A ", " branch-1 ")
    expect(key).toBe("aicos.aiChat.user-1.cafe-a.branch-1")
    expect(key).not.toBe(aiChatKey("user-1", "cafe-a", "branch-2"))
    const messages: StoredChatMsg[] = Array.from({ length: 61 }, (_, i) => ({ role: "user", text: `${i}` }))
    saveAiChat(key, messages)
    expect(loadAiChat(key)).toHaveLength(60)
    expect(loadAiChat(key)?.[0].text).toBe("1")

    const other = aiChatKey("user-10", "cafe-a", "branch-1")
    saveAiChat(other, [{ role: "user", text: "separate" }])
    clearAiChatsForUser("user-1")
    expect(loadAiChat(key)).toBeNull()
    expect(loadAiChat(other)).not.toBeNull()
  })

  it("deduplicates remembered guest orders and reads corrupt history as empty", () => {
    const order = (code: string, total: number) => ({
      code, createdAtUtc: "2026-06-10T10:00:00Z", tableCode: "A1", total, lines: [],
    }) as never

    rememberGuestOrder(order("O-1", 10000))
    rememberGuestOrder(order("O-2", 20000))
    rememberGuestOrder(order("O-1", 30000))
    expect(readGuestHistory().map(({ code, total }) => [code, total]))
      .toEqual([["O-1", 30000], ["O-2", 20000]])

    local.setItem("aicos.guest.history", "[")
    expect(readGuestHistory()).toEqual([])
  })

  it("normalizes static media names to the versioned jpg URL", () => {
    expect(mediaUrl("latte")).toBe("/media/latte.jpg?v=lfs2")
    expect(mediaUrl("latte.jpg")).toBe("/media/latte.jpg?v=lfs2")
  })
})

describe("VietQR payload rules", () => {
  it("uses CRC-16/CCITT-FALSE and includes a rounded positive transfer amount", () => {
    expect(vietQrCrc("123456789")).toBe("29B1")
    const payload = buildVietQrDynamic({ bin: "970422", account: "0123456789", amount: 12500.6, content: "AICOS order-123" })
    expect(payload).toContain("540512501")
    expect(payload).toContain("AICOS order123")
    expect(payload?.slice(-8, -4)).toBe("6304")
    expect(payload?.slice(-4)).toBe(vietQrCrc(payload!.slice(0, -4)))
  })

  it.each([
    [{ bin: "97042", account: "123", amount: 1, content: "A" }],
    [{ bin: "970422", account: "abc", amount: 1, content: "A" }],
    [{ bin: "970422", account: "123", amount: 0, content: "A" }],
    [{ bin: "970422", account: "123", amount: Number.NaN, content: "A" }],
    [{ bin: "970422", account: "123", amount: 1, content: "---" }],
  ])("rejects invalid dynamic QR inputs: %o", (input) => {
    expect(buildVietQrDynamic(input)).toBeNull()
  })

  it("sanitizes transfer references and preserves the final eight alphanumeric characters", () => {
    expect(transferContentOf("order-12345678" )).toBe("AICOS 12345678")
    expect(transferContentOf("---")).toBe("AICOS PAY")
  })
})
