import { describe, expect, it, vi } from "vitest"
import { decideTenant } from "./tenantDecision"

const api = () => ({ approveTenant: vi.fn().mockResolvedValue(1), rejectTenant: vi.fn().mockResolvedValue(2), setTenantStatus: vi.fn().mockResolvedValue(3) })

describe("decideTenant", () => {
  it("approves a pending registration through the approve endpoint, not the status endpoint", async () => {
    const a = api()
    await decideTenant(a, { id: "t1", from: "Pending", to: "Active" })
    expect(a.approveTenant).toHaveBeenCalledWith("t1")
    expect(a.setTenantStatus).not.toHaveBeenCalled()
  })

  it("rejects a pending registration with the reason through the reject endpoint", async () => {
    const a = api()
    await decideTenant(a, { id: "t1", from: "Pending", to: "Rejected", reason: "Thiếu giấy tờ" })
    expect(a.rejectTenant).toHaveBeenCalledWith("t1", "Thiếu giấy tờ")
    expect(a.setTenantStatus).not.toHaveBeenCalled()
  })

  it("keeps suspend, reactivate and close on the status endpoint", async () => {
    const a = api()
    await decideTenant(a, { id: "t1", from: "Active", to: "Suspended" })
    await decideTenant(a, { id: "t1", from: "Suspended", to: "Active" })
    expect(a.setTenantStatus).toHaveBeenNthCalledWith(1, "t1", "Suspended", undefined)
    expect(a.setTenantStatus).toHaveBeenNthCalledWith(2, "t1", "Active", undefined)
    expect(a.approveTenant).not.toHaveBeenCalled()
  })
})
