/* eslint-disable @typescript-eslint/no-explicit-any -- test reads untyped JSON bodies */
import { setupServer } from "msw/node"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { issueSession } from "./auth"
import * as db from "./db"
import { staffHandlers } from "./staffHandlers"

Object.assign(globalThis, { window: globalThis.window ?? Object.assign(new EventTarget(), { location: { origin: "http://mock.test" } }) })

const server = setupServer(...staffHandlers)
beforeAll(() => server.listen({ onUnhandledFrame: "error" }))
afterAll(() => server.close())

const BASE = "http://mock.test/api/v1"
const MANAGER = "u3", BARISTA = "u4"

async function call(method: string, path: string, as: string, body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${issueSession(db.users.find((u) => u.id === as)!).accessToken}` }
  if (body !== undefined) headers["Content-Type"] = "application/json"
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null }
}

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` }

describe("staff shift registration mock", () => {
  it("keeps a registration off the roster until the manager approves it", async () => {
    const date = day(9)
    const reg = (await call("POST", "/staff/shifts/register", BARISTA, { workShiftId: "ws-morning", date })).json
    expect(reg).toMatchObject({ status: "requested", userId: BARISTA, date })
    expect((await call("POST", "/staff/shifts/register", BARISTA, { workShiftId: "ws-morning", date })).status).toBe(409)
    expect((await call("GET", `/staff/shifts?from=${date}`, MANAGER)).json).toHaveLength(0)
    expect((await call("GET", "/staff/my-shifts", BARISTA)).json.some((s: any) => s.id === reg.id && s.status === "requested")).toBe(true)
    expect((await call("GET", `/staff/shifts/pending?from=${date}`, MANAGER)).json.map((s: any) => s.id)).toEqual([reg.id])
    expect((await call("POST", `/staff/shifts/${reg.id}/check-in`, BARISTA)).status).toBe(404)

    const moved = (await call("PUT", `/staff/shifts/${reg.id}`, MANAGER, { workShiftId: "ws-afternoon", date })).json
    expect(moved).toMatchObject({ period: "afternoon", status: "requested" })
    expect((await call("POST", `/staff/shifts/${reg.id}/approve`, MANAGER)).json.status).toBe("confirmed")
    expect((await call("GET", `/staff/shifts?from=${date}`, MANAGER)).json).toHaveLength(1)
    expect((await call("DELETE", `/staff/shifts/${reg.id}/registration`, BARISTA)).status).toBe(409)
  })

  it("lets the employee withdraw and the manager reject with a reason", async () => {
    const date = day(10)
    const a = (await call("POST", "/staff/shifts/register", BARISTA, { workShiftId: "ws-morning", date })).json
    expect((await call("DELETE", `/staff/shifts/${a.id}/registration`, BARISTA)).status).toBe(200)
    const b = (await call("POST", "/staff/shifts/register", BARISTA, { workShiftId: "ws-morning", date })).json
    expect((await call("POST", `/staff/shifts/${b.id}/reject`, MANAGER, { reason: "Đủ người" })).json).toMatchObject({ status: "rejected", rejectReason: "Đủ người" })
    expect((await call("GET", "/staff/my-shifts", BARISTA)).json.find((s: any) => s.id === b.id)?.status).toBe("rejected")
    expect((await call("POST", "/staff/shifts/register", BARISTA, { workShiftId: "ws-morning", date: day(-2) })).status).toBe(400)
  })
  it("shows colleagues' shifts on the team calendar with name and role only", async () => {
    const date = day(12)
    const reg = (await call("POST", "/staff/shifts/register", BARISTA, { workShiftId: "ws-afternoon", date })).json
    const rows = (await call("GET", `/staff/team-shifts?from=${day(0)}`, "u5")).json as any[]
    const seeded = rows.find((r) => r.workShiftId === "ws-morning")
    expect(seeded).toMatchObject({ userName: "Thu ngân Lan", role: "cashier", isMine: true })
    const pending = rows.find((r) => r.id === reg.id)
    expect(pending).toBeUndefined()
    const later = (await call("GET", `/staff/team-shifts?from=${date}`, "u5")).json as any[]
    expect(later.find((r) => r.id === reg.id)).toMatchObject({ role: "barista", status: "requested", isMine: false })
    expect(Object.keys(later[0]).sort()).toEqual(["date", "id", "isMine", "role", "status", "userName", "workShiftId"])
  })
})
