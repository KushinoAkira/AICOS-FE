import type { LayoutElement } from "./schema"

export const FACILITY_GRID = 40

type PlacedType = Exclude<LayoutElement["type"], "wall" | "table" | "window">

const FACILITY_ELEMENT_BY_KIND: Record<string, { type: PlacedType; label: string }> = {
  Wc: { type: "restroom", label: "WC" },
  Bar: { type: "counter", label: "Quầy" },
  Cashier: { type: "counter", label: "Thu ngân" },
  Stairs: { type: "stairs", label: "Cầu thang" },
  Entrance: { type: "door", label: "Cửa vào" },
  AirConditioned: { type: "zone", label: "Máy lạnh" },
  Outdoor: { type: "zone", label: "Ngoài trời" },
  Balcony: { type: "zone", label: "Ban công" },
}

export interface FacilityLike {
  type: string
  positionX: number
  positionY: number
  width: number
  height: number
  note?: string | null
}

export function facilityToElement(f: FacilityLike, id: string): LayoutElement | null {
  const mapped = FACILITY_ELEMENT_BY_KIND[f.type]
  if (!mapped) return null
  const scale = f.positionX < FACILITY_GRID && f.positionY < FACILITY_GRID ? FACILITY_GRID : 1
  return {
    id,
    type: mapped.type,
    x: f.positionX * scale,
    y: f.positionY * scale,
    w: Math.max(scale, f.width * scale),
    h: Math.max(scale, f.height * scale),
    rotation: 0,
    label: f.note?.trim() || mapped.label,
  }
}
