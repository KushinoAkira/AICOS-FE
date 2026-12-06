import { http } from "./http"
import {
  publicPlanToViews,
  type PublicFloorPlanResponse,
  type PublicAreaView,
} from "../floorPlan/publicLayout"

export type { PublicFloorPlanResponse, PublicAreaView }

/** Guest-facing map of a branch: areas, table places, facilities. No QR tokens or live status. */
export const publicFloorPlanApi = {
  get: (branchId: string) =>
    http.get<PublicFloorPlanResponse>(`/tables/public/branches/${branchId}/floor-plan`, { anonymous: true }),
}

export function toAreaViews(plan: PublicFloorPlanResponse): PublicAreaView[] {
  return publicPlanToViews(plan)
}
