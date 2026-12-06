import type { FloorLayoutJson, LayoutElement } from "./schema"

/** Cell size when public API positions look like grid indices (same as floors.ts). */
export const PUBLIC_GRID = 40

export type PublicFloorPlanTable = {
  tableCode: string
  capacity: number
  positionX: number | null
  positionY: number | null
}

export type PublicFloorPlanFacility = {
  type: string
  positionX: number
  positionY: number
  width: number
  height: number
  note: string | null
}

export type PublicFloorPlanArea = {
  id: string
  name: string
  sortOrder: number
  tables: PublicFloorPlanTable[]
  facilities: PublicFloorPlanFacility[]
}

export type PublicFloorPlanResponse = {
  branchId: string
  areas: PublicFloorPlanArea[]
}

export type PublicAreaView = {
  id: string
  name: string
  sortOrder: number
  widthUnits: number
  heightUnits: number
  layout: FloorLayoutJson
  tableMeta: Record<string, { code: string }>
}

type PlacedFacilityType = "door" | "restroom" | "stairs" | "counter" | "zone"

const FACILITY_MAP: Record<string, { type: PlacedFacilityType; label: string }> = {
  Wc: { type: "restroom", label: "WC" },
  Bar: { type: "counter", label: "Quầy bar" },
  Cashier: { type: "counter", label: "Thu ngân" },
  Stairs: { type: "stairs", label: "Cầu thang" },
  Entrance: { type: "door", label: "Cửa vào" },
  AirConditioned: { type: "zone", label: "Máy lạnh" },
  Outdoor: { type: "zone", label: "Ngoài trời" },
  Balcony: { type: "zone", label: "Ban công" },
}

function scaleCoords(
  points: { x: number; y: number }[],
): { scale: number; coords: { x: number; y: number }[] } {
  const asCells =
    points.length > 0 && points.every((p) => p.x < PUBLIC_GRID && p.y < PUBLIC_GRID)
  const scale = asCells ? PUBLIC_GRID : 1
  return {
    scale,
    coords: points.map((p) => ({ x: p.x * scale, y: p.y * scale })),
  }
}

function facilityElement(f: PublicFloorPlanFacility, index: number, scale: number): LayoutElement | null {
  const mapped = FACILITY_MAP[f.type]
  if (!mapped) return null
  const w = Math.max(scale, f.width * scale)
  const h = Math.max(scale, f.height * scale)
  return {
    id: `fac-${index}-${f.type}`,
    type: mapped.type,
    x: f.positionX * scale,
    y: f.positionY * scale,
    w,
    h,
    label: f.note?.trim() || mapped.label,
  }
}

/** Turns one public area (tables + facilities) into a canvas layout the guest can pan/zoom. */
export function areaToView(area: PublicFloorPlanArea): PublicAreaView {
  const placed = area.tables.filter((t) => t.positionX != null && t.positionY != null)
  const { scale, coords } = scaleCoords(
    placed.map((t) => ({ x: t.positionX!, y: t.positionY! })),
  )
  const used = new Set<string>()
  const tableMeta: Record<string, { code: string }> = {}
  const elements: LayoutElement[] = []

  let coordI = 0
  area.tables.forEach((t, i) => {
    let x: number
    let y: number
    if (t.positionX == null || t.positionY == null) {
      x = (i % 6) * PUBLIC_GRID
      y = Math.floor(i / 6) * PUBLIC_GRID
    } else {
      const c = coords[coordI++]
      x = c.x
      y = c.y
    }
    let key = `${x},${y}`
    while (used.has(key)) {
      x += PUBLIC_GRID
      key = `${x},${y}`
    }
    used.add(key)
    const tableId = t.tableCode
    tableMeta[tableId] = { code: t.tableCode }
    elements.push({
      id: `el-${area.id}-${t.tableCode}`,
      type: "table",
      tableId,
      x,
      y,
      w: PUBLIC_GRID - 4,
      h: PUBLIC_GRID - 4,
      shape: "round",
      seats: t.capacity,
    })
  })

  area.facilities.forEach((f, i) => {
    const el = facilityElement(f, i, scale)
    if (el) elements.push(el)
  })

  const maxX = Math.max(400, ...elements.map((e) => ("x" in e ? e.x + (e.w ?? PUBLIC_GRID) : 0)), 0) + PUBLIC_GRID
  const maxY = Math.max(280, ...elements.map((e) => ("y" in e ? e.y + (e.h ?? PUBLIC_GRID) : 0)), 0) + PUBLIC_GRID

  return {
    id: area.id,
    name: area.name,
    sortOrder: area.sortOrder,
    widthUnits: maxX,
    heightUnits: maxY,
    layout: { unit: "grid", gridSize: 10, elements },
    tableMeta,
  }
}

export function publicPlanToViews(plan: PublicFloorPlanResponse): PublicAreaView[] {
  return plan.areas
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map(areaToView)
}
