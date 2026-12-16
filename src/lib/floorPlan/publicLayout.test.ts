import { describe, expect, it } from "vitest"
import { areaToView, publicPlanToViews, type PublicFloorPlanResponse } from "./publicLayout"

describe("areaToView", () => {
  it("places tables and facilities on the canvas", () => {
    const view = areaToView({
      id: "a1",
      name: "Tầng trệt",
      sortOrder: 0,
      tables: [
        { tableCode: "A1", capacity: 2, positionX: 1, positionY: 2 },
        { tableCode: "A2", capacity: 4, positionX: 3, positionY: 2 },
      ],
      facilities: [
        { type: "Wc", positionX: 8, positionY: 5, width: 1, height: 1, note: null },
        { type: "Entrance", positionX: 4, positionY: 0, width: 2, height: 1, note: "Cửa chính" },
      ],
    })

    expect(view.name).toBe("Tầng trệt")
    expect(view.tableMeta.A1.code).toBe("A1")
    const tables = view.layout.elements.filter((e) => e.type === "table")
    expect(tables).toHaveLength(2)
    expect(tables[0]).toMatchObject({ tableId: "A1", x: 40, y: 80 })
    const wc = view.layout.elements.find((e) => e.type === "restroom")
    expect(wc).toMatchObject({ label: "WC", x: 320, y: 200 })
    const door = view.layout.elements.find((e) => e.type === "door")
    expect(door).toMatchObject({ label: "Cửa chính" })
  })

  it("keeps large layout units without multiplying by the grid", () => {
    const view = areaToView({
      id: "a1",
      name: "Lầu 1",
      sortOrder: 1,
      tables: [{ tableCode: "B1", capacity: 4, positionX: 120, positionY: 80 }],
      facilities: [],
    })
    const table = view.layout.elements.find((e) => e.type === "table")
    expect(table).toMatchObject({ x: 120, y: 80 })
  })
})

describe("areaToView zones", () => {
  it("scales zone facilities in cells even when tables use layout units", () => {
    const view = areaToView({
      id: "a1",
      name: "Tầng trệt",
      sortOrder: 0,
      tables: [{ tableCode: "A01", capacity: 4, positionX: 240, positionY: 600 }],
      facilities: [{ type: "Outdoor", positionX: 2, positionY: 1, width: 12, height: 8, note: "Sân vườn" }],
    })
    const zone = view.layout.elements.find((e) => e.type === "zone")
    expect(zone).toMatchObject({ label: "Sân vườn", x: 80, y: 40, w: 480, h: 320 })
    expect(view.heightUnits).toBeGreaterThan(600)
  })
})

describe("publicPlanToViews", () => {
  it("sorts areas by sortOrder", () => {
    const plan: PublicFloorPlanResponse = {
      branchId: "b1",
      areas: [
        { id: "2", name: "Tầng 2", sortOrder: 1, tables: [], facilities: [] },
        { id: "1", name: "Tầng trệt", sortOrder: 0, tables: [], facilities: [] },
      ],
    }
    expect(publicPlanToViews(plan).map((a) => a.name)).toEqual(["Tầng trệt", "Tầng 2"])
  })
})
