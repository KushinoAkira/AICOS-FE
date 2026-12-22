import type { TenantStatus } from "../../lib/api/platform"

interface DecisionApi {
  approveTenant: (id: string) => Promise<unknown>
  rejectTenant: (id: string, reason: string) => Promise<unknown>
  setTenantStatus: (id: string, status: TenantStatus, reason?: string) => Promise<unknown>
}

/**
 * A registration waiting for review (Pending) is decided with the approve and reject endpoints: the generic status endpoint refuses it
 * ("tenant.use_review"). Every other change of an existing brand (suspend, reactivate, close) goes through the status endpoint.
 */
export function decideTenant(api: DecisionApi, v: { id: string; from: TenantStatus; to: TenantStatus; reason?: string }) {
  if (v.from === "Pending" && v.to === "Active") return api.approveTenant(v.id)
  if (v.from === "Pending" && v.to === "Rejected") return api.rejectTenant(v.id, v.reason ?? "")
  return api.setTenantStatus(v.id, v.to, v.reason)
}
