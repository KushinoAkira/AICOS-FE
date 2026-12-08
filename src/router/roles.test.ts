import { describe, expect, it } from "vitest"
import type { UserDto } from "../lib/api/identity"
import { normalizeRole } from "./roles"

const user = (role: UserDto["role"]): UserDto => ({
  id: "test-user",
  fullName: "Test User",
  email: "test@example.invalid",
  username: null,
  phone: null,
  role,
  branchId: null,
  tenantId: null,
  status: "Active",
  mustChangePassword: false,
  lockoutEndUtc: null,
  lastLoginAtUtc: null,
  createdAtUtc: "2026-01-01T00:00:00Z",
  updatedAtUtc: null,
})

describe("normalizeRole", () => {
  it("returns null for a missing user and a role with no frontend equivalent", () => {
    expect(normalizeRole(null)).toBeNull()
    expect(normalizeRole(user("Guest"))).toBeNull()
  })

  it.each([
    ["SuperAdmin", "superAdmin"],
    ["SystemAdmin", "superAdmin"],
    ["BrandAdmin", "brandAdmin"],
    ["BranchManager", "branchManager"],
    ["Manager", "branchManager"],
    ["Barista", "barista"],
    ["WarehouseStaff", "barista"],
    ["Cashier", "cashier"],
    ["Customer", "customer"],
  ] as const)("maps backend role %s to %s", (apiRole, expected) => {
    expect(normalizeRole(user(apiRole))).toBe(expected)
  })
})
