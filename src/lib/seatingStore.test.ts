import { beforeEach, describe, expect, it } from "vitest"
import { seatingStore } from "./seatingStore"

const mem = new Map<string, string>()

beforeEach(() => {
  mem.clear()
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => mem.clear(),
    },
  })
})

describe("seatingStore", () => {
  it("dissolves the whole group", () => {
    seatingStore.link({
      host: { sessionId: "s1", tableId: "1", tableCode: "A01" },
      targets: [
        { sessionId: "s2", tableId: "2", tableCode: "A02" },
        { sessionId: "s3", tableId: "3", tableCode: "A03" },
      ],
      billMode: "combined",
    })
    expect(seatingStore.groupOf("A02")?.members).toHaveLength(3)
    seatingStore.dissolve("A02")
    expect(seatingStore.groupOf("A01")).toBeNull()
    expect(seatingStore.groupOf("A02")).toBeNull()
    expect(seatingStore.groupOf("A03")).toBeNull()
    expect(seatingStore.heldTableCodes()).toEqual([])
  })

  it("unlinks only one seat and keeps the rest", () => {
    seatingStore.link({
      host: { sessionId: "s1", tableId: "1", tableCode: "A01" },
      targets: [
        { sessionId: "s2", tableId: "2", tableCode: "A02" },
        { sessionId: "s3", tableId: "3", tableCode: "A03" },
      ],
      billMode: "separate",
    })
    seatingStore.unlink("A02")
    const g = seatingStore.groupOf("A01")
    expect(g?.members.map((m) => m.tableCode)).toEqual(["A01", "A03"])
  })
})
