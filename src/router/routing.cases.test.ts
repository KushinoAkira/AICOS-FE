import { afterEach, describe, expect, it, vi } from "vitest"
import type { UserDto } from "../lib/api/identity"
import { matchPage, pathFor } from "./pages"
import { canAccess } from "./rbac"
import { normalizeRole } from "./roles"

/**
 * Approved Test Case IDs from 01_UNIT_TEST_CASE_DESIGN.md (FE-UT-01..04).
 * Oracle: SOURCE CONTRACT per 03_UNIT_TEST_EXPECTED_RESULTS.md (current behavior, no backend authorization claim).
 */

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("FE-UT-01 matchPage(pathname) — pages.ts:169", () => {
  it("FE-ROUTE-001 [N] registered exact path returns the page with no params", () => {
    expect(matchPage("/admin/login")).toEqual({ page: "admin-login", params: {} })
  })

  it("FE-ROUTE-002 [N] registered slug path returns the decoded tenant param", () => {
    expect(matchPage("/caphenha/cashier/tables/A1")).toEqual({ page: "cashier-table-detail", params: { tenantSlug: "caphenha", tableCode: "A1" } })
  })

  it("FE-ROUTE-003 [A] unknown path returns undefined", () => {
    expect(matchPage("/khong/ton/tai/o/day")).toBeUndefined()
  })

  // Encoded-param decoding is left out: observed "/t/table%20%2F%201" → token "table%20/%201" (partial decode); contract needs clarification.
  it("FE-ROUTE-004 [B] trailing slashes are stripped before matching", () => {
    expect(matchPage("/caphenha/cashier///")).toEqual({ page: "cashier-home", params: { tenantSlug: "caphenha" } })
  })
})

describe("FE-UT-02 pathFor(page, params?) — pages.ts:194", () => {
  it("FE-ROUTE-005 [N] route with required params builds the path", () => {
    expect(pathFor("cashier-table-detail", { tenantSlug: "caphenha", tableCode: "A1" })).toBe("/caphenha/cashier/tables/A1")
  })

  // Decided as a defect (05_TEST_CASE_APPROVAL_SUMMARY.md, condition 3): expected /staff-login, source returns //login.
  it("FE-ROUTE-006 [A] missing tenant slug falls back to the staff entry", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null })
    expect(pathFor("login", { tenantSlug: "" })).toBe("/staff-login")
  })

  it("FE-ROUTE-007 [B] reserved and unicode characters are percent-encoded", () => {
    expect(pathFor("guest-menu", { token: "bàn/1?x=#" })).toBe("/t/b%C3%A0n%2F1%3Fx%3D%23")
  })
})

describe("FE-UT-03 canAccess(page, role) — rbac.ts:138", () => {
  it("FE-ROUTE-008 [N] public page is open to a null role and an allowed role opens its protected page", () => {
    expect(canAccess("landing", null)).toBe(true)
    expect(canAccess("cashier-pos", "cashier")).toBe(true)
  })

  it("FE-ROUTE-009 [A] null and disallowed roles are denied a protected page", () => {
    expect(canAccess("cashier-pos", null)).toBe(false)
    expect(canAccess("cashier-pos", "customer")).toBe(false)
  })
})

const user = (role: string, email = "Staff@Example.Invalid"): UserDto => ({
  id: "u-test", fullName: "Test", email, username: null, phone: null, role: role as UserDto["role"], branchId: null, tenantId: null,
  status: "Active", mustChangePassword: false, lockoutEndUtc: null, lastLoginAtUtc: null, createdAtUtc: "2026-01-01T00:00:00Z", updatedAtUtc: null,
})

describe("FE-UT-04 normalizeRole(user) — roles.ts:46", () => {
  it("FE-ROUTE-010 [N] API role maps to the frontend role", () => {
    expect(normalizeRole(user("BranchManager"))).toBe("branchManager")
  })

  it("FE-ROUTE-011 [A] null user and an unmapped role return null", () => {
    expect(normalizeRole(null)).toBeNull()
    expect(normalizeRole(user("Guest"))).toBeNull()
    expect(normalizeRole(user("NoSuchRole"))).toBeNull()
  })

  it("FE-ROUTE-012 [B] dev override matches the lower-cased email only while DEV is on", () => {
    vi.stubEnv("VITE_DEV_ROLE_OVERRIDES", JSON.stringify({ "staff@example.invalid": "brandAdmin" }))
    vi.stubEnv("DEV", true)
    expect(normalizeRole(user("Cashier"))).toBe("brandAdmin")
    vi.stubEnv("DEV", false)
    expect(normalizeRole(user("Cashier"))).toBe("cashier")
  })
})
