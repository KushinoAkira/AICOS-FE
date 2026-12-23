/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, http } from "../http"
import { tokenStore } from "../tokenStore"
import { beLoyaltyApi, beNoticeApi, beStaffApi } from "./staff"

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

const employees = [{ id: "e1", userId: "u1" }, { id: "e2", userId: "u2" }]
const assignment = (over: Record<string, unknown> = {}) => ({
  id: "a1", employeeId: "e1", employeeName: "An", branchId: "b1", workDate: "2026-12-07T00:00:00", startTime: "07:00:00", endTime: "11:00:00",
  workShiftId: "ws1", shiftName: "Sáng", status: "Assigned", checkInAtUtc: "in", checkOutAtUtc: null, ...over,
})

describe("beStaffApi roster", () => {
  it("lists the week's assignments, maps users and the worked times", async () => {
    routes["GET /workforce/employees"] = () => employees
    routes["GET /workforce/attendance/report"] = () => ({
      rows: [
        { shift: assignment({ adjustedCheckInAtUtc: "fixed", reviewStatus: "Approved" }) },
        { shift: assignment({ id: "a2", employeeId: "e9", startTime: "13:00:00", status: "Confirmed", isAbsent: true }) },
        { shift: assignment({ id: "a3", status: "Replaced" }) },
      ],
    })
    const list = await beStaffApi.shifts("2026-12-07")
    expect(calls.find((c) => c.path.endsWith("/report"))!.opts.query).toEqual({ from: "2026-12-07", to: "2026-12-13" })
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({ userId: "u1", date: "2026-12-07", period: "morning", startTime: "07:00", checkInAtUtc: "fixed", reviewed: true, shiftName: "Sáng" })
    expect(list[1]).toMatchObject({ userId: "e9", period: "afternoon", absent: true, checkInAtUtc: null, checkOutAtUtc: null })
  })

  it("skips the employee lookup for counter staff", async () => {
    as("Cashier")
    routes["GET /workforce/attendance/report"] = () => ({ rows: [{ shift: assignment() }] })
    expect((await beStaffApi.shifts("2026-12-07"))[0]!.userId).toBe("e1")
    expect(calls.some((c) => c.path === "/workforce/employees")).toBe(false)
  })

  it("assigns by template or period and explains what is missing", async () => {
    routes["GET /workforce/employees"] = () => employees
    routes["GET /workforce/work-shifts"] = () => [{ id: "ws1", startTime: "07:00:00" }, { id: "ws2", startTime: "13:00:00", isActive: false }, { id: "ws3", startTime: "14:00:00" }]
    routes["POST /workforce/shift-assignments"] = (c) => assignment({ employeeId: c.body.employeeId, workShiftId: c.body.workShiftId, startTime: c.body.workShiftId === "ws3" ? "14:00:00" : "07:00:00" })
    const s = await beStaffApi.assign({ date: "2026-12-08", period: "afternoon", userId: "u2" })
    expect(calls.at(-1)!.body).toEqual({ employeeId: "e2", workShiftId: "ws3", workDate: "2026-12-08" })
    expect(s).toMatchObject({ userId: "u2", period: "afternoon" })
    await beStaffApi.assign({ date: "2026-12-08", period: "afternoon", userId: "u1", workShiftId: "ws1" })
    expect(calls.at(-1)!.body.workShiftId).toBe("ws1")
    await expect(beStaffApi.assign({ date: "d", period: "morning", userId: "nobody" })).rejects.toThrow(/hồ sơ nhân sự/)
    routes["GET /workforce/work-shifts"] = () => []
    await expect(beStaffApi.assign({ date: "d", period: "morning", userId: "u1" })).rejects.toThrow(/ca mẫu/)
  })

  it("unassigns, lists my shifts and checks in and out", async () => {
    as("Cashier", "me")
    routes["DELETE /workforce/shift-assignments/a1"] = () => ({})
    routes["GET /workforce/shift-assignments/mine"] = () => ({ items: [assignment()] })
    routes["POST /workforce/attendance/check-in"] = (c) => assignment({ id: c.body.assignmentId })
    routes["POST /workforce/attendance/check-out"] = () => assignment({ checkOutAtUtc: "out" })
    expect(await beStaffApi.unassign("a1")).toEqual({ ok: true })
    expect((await beStaffApi.myShifts())[0]!.userId).toBe("me")
    expect((await beStaffApi.checkIn("a9")).id).toBe("a9")
    expect((await beStaffApi.checkOut("a1")).checkOutAtUtc).toBe("out")
  })
})

describe("beStaffApi replacements", () => {
  const rep = (over: Record<string, unknown> = {}) => ({
    id: "r1", reason: "ốm", status: "Open", originalAssignmentId: "a1", workDate: "2026-12-09", startTime: "13:00:00", branchId: "b1", originalEmployeeName: "An", applications: 2, ...over,
  })

  it("loads applicants for a manager and drops cancelled rows", async () => {
    routes["GET /workforce/employees"] = () => employees
    routes["GET /workforce/replacement-shifts"] = () => [rep(), rep({ id: "r2", status: "Cancelled" }), rep({ id: "r3", status: "Filled", approvedEmployeeName: "Bình", applications: 0 })]
    routes["GET /workforce/replacement-shifts/r1/applications"] = () => [{ employeeId: "e2", employeeName: "Bình", status: "Pending" }, { employeeId: "e1", status: "Rejected" }]
    const list = await beStaffApi.replacements()
    expect(list.map((r) => r.id)).toEqual(["r1", "r3"])
    expect(list[0]).toMatchObject({ status: "open", applicants: [{ userId: "u2", name: "Bình", branchName: "" }], applications: 2 })
    expect(list[0]!.shift).toMatchObject({ id: "a1", period: "afternoon", userName: "An" })
    expect(list[1]).toMatchObject({ status: "filled", filledBy: "Bình", applicants: [] })
  })

  it("keeps the requests a manager turned down but drops the ones the employee took back", async () => {
    routes["GET /workforce/employees"] = () => employees
    routes["GET /workforce/replacement-shifts"] = () => [rep({ id: "r2", status: "Cancelled", managerNote: "ca này thiếu người" }), rep({ id: "r4", status: "Cancelled", managerNote: "Taken back by the employee." }), rep({ id: "r5", status: "Cancelled" })]
    const list = await beStaffApi.replacements()
    expect(list.map((r) => r.id)).toEqual(["r2"])
    expect(list[0]).toMatchObject({ status: "rejected", rejectReason: "ca này thiếu người" })
  })

  it("does not ask for applicants as counter staff and marks my application", async () => {
    as("Barista")
    routes["GET /workforce/replacement-shifts"] = () => [rep({ myApplication: "Pending" }), rep({ id: "r4", myApplication: "Rejected" })]
    const list = await beStaffApi.replacements()
    expect(list.map((r) => r.applied)).toEqual([true, false])
    expect(calls.some((c) => c.path.endsWith("/applications"))).toBe(false)
  })

  it("opens, retracts and applies", async () => {
    routes["GET /workforce/employees"] = () => { throw new ApiError(403, "no") }
    routes["POST /workforce/replacement-shifts"] = (c) => rep({ originalAssignmentId: c.body.assignmentId, reason: c.body.reason })
    routes["POST /workforce/replacement-shifts/r1/retract"] = () => rep({ status: "Cancelled" })
    routes["POST /workforce/replacement-shifts/r1/register"] = () => rep()
    expect(await beStaffApi.openReplacement({ shiftId: "a7", reason: "bận" })).toMatchObject({ reason: "bận", shift: { id: "a7" } })
    expect((await beStaffApi.retract("r1")).status).toBe("open")
    expect((await beStaffApi.apply("r1")).applied).toBe(true)
  })

  it("approves a registered applicant, or puts an employee on directly", async () => {
    routes["GET /workforce/employees"] = () => employees
    routes["GET /workforce/replacement-shifts/r1/applications"] = () => [{ id: "ap1", employeeId: "e2", status: "Pending" }]
    routes["POST /workforce/replacement-shifts/r1/approve"] = (c) => rep({ status: "Filled", body: c.body })
    await beStaffApi.approve("r1", "u2")
    expect(calls.at(-1)!.body).toEqual({ applicationId: "ap1", note: null })
    await beStaffApi.approve("r1", "u1")
    expect(calls.at(-1)!.body).toEqual({ employeeId: "e1", note: null })
    await expect(beStaffApi.approve("r1", "ghost")).rejects.toThrow(/hồ sơ nhân sự/)
  })
})

describe("beStaffApi cash", () => {
  beforeEach(() => as("Cashier"))

  it("reports the expected cash of the running shift", async () => {
    routes["GET /workforce/shift-assignments/mine"] = () => [assignment(), assignment({ id: "a0", workDate: "2026-12-06T00:00:00", checkOutAtUtc: "out" })]
    routes["GET /workforce/cash-closings/mine"] = () => []
    routes["GET /workforce/cash-closings/expected"] = (c) => ({ expectedAmount: 500, openingAmount: 100, previousCashierName: "Bình", cashReceived: 450, cashRefunded: 50, at: c.opts.query.assignmentId })
    const e = await beStaffApi.cashExpected()
    expect(calls.at(-1)!.opts.query).toEqual({ assignmentId: "a1" })
    expect(e).toMatchObject({ expected: 500, closed: false, opening: 100, previousCashier: "Bình", previousAtUtc: undefined, received: 450, refunded: 50 })
    expect(e.shiftLabel).toBeTruthy()
  })

  it("says closed when every worked shift is closed, and no shift when none was worked", async () => {
    routes["GET /workforce/shift-assignments/mine"] = () => [assignment()]
    routes["GET /workforce/cash-closings/mine"] = () => ({ items: [{ assignmentId: "a1" }] })
    expect(await beStaffApi.cashExpected()).toEqual({ expected: 0, closed: true, noShift: false })
    routes["GET /workforce/shift-assignments/mine"] = () => [assignment({ checkInAtUtc: null })]
    expect(await beStaffApi.cashExpected()).toEqual({ expected: 0, closed: false, noShift: true })
    await expect(beStaffApi.closeCash({ counted: 1, reason: "" })).rejects.toThrow(/chưa vào ca/)
  })

  it("closes the cash of the running shift", async () => {
    routes["GET /workforce/shift-assignments/mine"] = () => [assignment()]
    routes["GET /workforce/cash-closings/mine"] = () => []
    routes["POST /workforce/cash-closings"] = (c) => ({ id: "c1", expectedAmount: 500, countedAmount: c.body.countedAmount, difference: -10 })
    expect(await beStaffApi.closeCash({ counted: 490, reason: "thiếu" })).toEqual({ id: "c1", date: "2026-12-07", userName: "An", expected: 500, counted: 490, variance: -10, reason: "thiếu" })
    expect(calls.at(-1)!.body).toEqual({ assignmentId: "a1", countedAmount: 490, note: "thiếu" })
  })

  it("lists closings from the cashier's own list or the manager's list", async () => {
    routes["GET /workforce/cash-closings/mine"] = () => [{ id: "c1", workDate: "2026-12-07T00:00:00", cashierName: "An", expectedAmount: 1, countedAmount: 1, difference: 0, note: "" }]
    expect((await beStaffApi.cashClosings())[0]).toMatchObject({ date: "2026-12-07", userName: "An" })
    as("BranchManager")
    routes["GET /workforce/cash-closings"] = () => ({ items: [{ id: "c2", createdAtUtc: "2026-12-06T10:00:00Z", employeeName: "Bình" }] })
    expect((await beStaffApi.cashClosings())[0]).toMatchObject({ date: "2026-12-06", userName: "Bình" })
    expect(calls.at(-1)!.opts).toEqual({ query: { pageSize: 50 } })
  })
})

describe("beLoyaltyApi and beNoticeApi", () => {
  const loyalty = (over: Record<string, unknown> = {}) => ({
    pointsBalance: 120, tier: "Member", nextTierAt: 200, pointsToNextTier: 80, minPointsToRedeem: 50,
    history: { items: [{ id: "h1", points: 10, type: "Earn", createdAtUtc: "t" }] }, ...over,
  })

  it("keeps only usable vouchers and labels discounts", async () => {
    routes["GET /customers/me/loyalty"] = () => loyalty()
    routes["GET /customers/me/vouchers"] = () => [
      { id: "v1", code: "A", discountType: "Percentage", value: 10, minOrderAmount: 50_000 },
      { id: "v2", code: "B", discountType: "Fixed", value: 20_000 },
      { id: "v3", isExpired: true },
      { id: "v4", expiresAtUtc: "2000-01-01T00:00:00Z" },
      { id: "v5", status: "Used" },
    ]
    const me = await beLoyaltyApi.me()
    expect(me).toMatchObject({ points: 120, tier: "Member", nextTier: "Silver", pointsToNext: 80, redeemPoints: 50, nextTierAt: 200 })
    expect(me.vouchers.map((v) => v.id)).toEqual(["v1", "v2"])
    expect(me.vouchers[0]!.label).toBe("Giảm 10%")
    expect(me.vouchers[1]!.label).toMatch(/^Giảm 20.000 ₫$/)
    expect(me.history).toEqual([{ id: "h1", delta: 10, reason: "Earn", atUtc: "t" }])
  })

  it("knows the top tier and the next tier after silver", async () => {
    routes["GET /customers/me/vouchers"] = () => []
    routes["GET /customers/me/loyalty"] = () => loyalty({ tier: "Silver" })
    expect((await beLoyaltyApi.me()).nextTier).toBe("Gold")
    routes["GET /customers/me/loyalty"] = () => loyalty({ tier: "Gold", nextTierAt: null, minPointsToRedeem: undefined })
    const top = await beLoyaltyApi.me()
    expect(top).toMatchObject({ nextTier: null, nextTierAt: undefined, redeemPoints: 10 })
  })

  it("maps hunts, claims and redeems", async () => {
    routes["GET /customers/vouchers/hunt"] = () => ({ items: [{ id: "h1", code: "HUNT", discountType: "Percentage", value: 5, requiredOrders: 3, countedOrders: 1, canClaim: false, claimed: true, claimedCode: "X1" }] })
    routes["POST /customers/vouchers/hunt/h1/claim"] = () => ({ code: "X2" })
    routes["GET /customers/me/loyalty"] = () => loyalty()
    routes["GET /customers/me/vouchers"] = () => []
    routes["POST /customers/me/redemptions"] = (c) => c.body
    expect((await beLoyaltyApi.hunts())[0]).toMatchObject({ discountLabel: "Giảm 5%", requiredOrders: 3, counted: 1, claimed: true, claimedCode: "X1", canClaim: false })
    expect(await beLoyaltyApi.claim("h1")).toEqual({ code: "X2" })
    await beLoyaltyApi.redeem()
    expect(calls.find((c) => c.path === "/customers/me/redemptions")!.body).toEqual({ points: 50 })
  })

  it("reads the inbox and marks it read", async () => {
    routes["GET /customers/me/notifications"] = () => [{ id: "n1", title: "T", body: "B", createdAtUtc: "t", readAtUtc: "r" }, { id: "n2" }]
    routes["POST /customers/me/notifications/read-all"] = () => ({})
    expect((await beNoticeApi.mine()).map((n) => n.read)).toEqual([true, false])
    expect(await beNoticeApi.readAll()).toEqual({ ok: true })
  })
})
