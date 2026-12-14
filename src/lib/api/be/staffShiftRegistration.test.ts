/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, http } from "../http"
import { tokenStore } from "../tokenStore"
import { beStaffApi } from "./staff"

type Call = { method: string; path: string; body?: any; opts?: any }
let routes: Record<string, (c: Call) => unknown>
let calls: Call[]

function as(role: string, id = "u-me") {
  tokenStore.set({ accessToken: "a", accessTokenExpiresAtUtc: "2099", refreshToken: "r", refreshTokenExpiresAtUtc: "2099", user: { id, role } } as never)
}

beforeEach(() => {
  routes = {}
  calls = []
  localStorage.clear()
  const run = (method: string) => async (path: string, a?: any, b?: any) => {
    const call: Call = method === "GET" || method === "DELETE" ? { method, path, opts: a } : { method, path, body: a, opts: b }
    calls.push(call)
    const h = routes[`${method} ${path}`]
    if (!h) throw new ApiError(404, `no route ${method} ${path}`)
    return h(call)
  }
  for (const m of ["get", "post", "put", "patch", "delete"] as const) vi.spyOn(http, m).mockImplementation(run(m.toUpperCase()) as never)
  as("BranchManager")
})
afterEach(() => { vi.restoreAllMocks(); tokenStore.clear() })

const employees = [{ id: "e1", userId: "u1" }]
const assignment = (over: Record<string, unknown> = {}) => ({
  id: "a1", employeeId: "e1", employeeName: "An", branchId: "b1", workDate: "2026-12-07T00:00:00", startTime: "07:00:00", endTime: "11:00:00",
  workShiftId: "ws1", shiftName: "Sáng", status: "Assigned", checkInAtUtc: null, checkOutAtUtc: null, ...over,
})

describe("beStaffApi shift registration", () => {
  it("registers as the signed-in employee and keeps the pending status", async () => {
    as("Barista", "u-me")
    routes["POST /workforce/shift-assignments/register"] = (c) => assignment({ id: "r1", status: "Requested", workShiftId: c.body.workShiftId, workDate: `${c.body.workDate}T00:00:00` })
    const s = await beStaffApi.registerShift({ workShiftId: "ws1", date: "2026-12-08" })
    expect(calls[0].body).toEqual({ workShiftId: "ws1", workDate: "2026-12-08" })
    expect(s).toMatchObject({ id: "r1", userId: "u-me", status: "requested", date: "2026-12-08" })
  })

  it("lists the registrations waiting for the manager and decides them", async () => {
    routes["GET /workforce/employees"] = () => employees
    routes["GET /workforce/shift-assignments"] = () => [assignment({ id: "r1", status: "Requested" })]
    routes["POST /workforce/shift-assignments/r1/approve"] = () => assignment({ id: "r1", status: "Confirmed" })
    routes["POST /workforce/shift-assignments/r1/reject"] = (c) => assignment({ id: "r1", status: "Rejected", declineReason: c.body.reason })
    const pending = await beStaffApi.pendingShifts("2026-12-07")
    expect(calls.find((c) => c.path === "/workforce/shift-assignments")?.opts.query).toMatchObject({ status: "Requested", from: "2026-12-07" })
    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({ userId: "u1", status: "requested" })
    expect((await beStaffApi.approveShift("r1")).status).toBe("confirmed")
    expect(await beStaffApi.rejectShift("r1", "Đủ người")).toMatchObject({ status: "rejected", rejectReason: "Đủ người" })
  })
})
