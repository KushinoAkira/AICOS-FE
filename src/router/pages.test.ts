import { afterEach, describe, expect, it, vi } from "vitest"

import { matchPage, PAGE_PATHS, pageNeedsTenant, pathFor } from "./pages"

describe("matchPage", () => {
  it("matches tenant staff login and app routes", () => {
    expect(matchPage("/caphenha/login")).toEqual({
      page: "login",
      params: { tenantSlug: "caphenha" },
    })

    expect(matchPage("/caphenha/brand/dashboard")?.page).toBe("brand-dashboard")

    expect(matchPage("/trasuamay/cashier/pos")?.params.tenantSlug).toBe(
      "trasuamay",
    )

    expect(matchPage("/caphenha/cashier")?.page).toBe("cashier-home")

    expect(matchPage("/caphenha/cashier/tables/A1")).toEqual({
      page: "cashier-table-detail",

      params: { tenantSlug: "caphenha", tableCode: "A1" },
    })

    expect(matchPage("/caphenha/cashier/tables/A1/bill")?.page).toBe(
      "cashier-session-bill",
    )

    expect(matchPage("/caphenha/cashier/tables/A1/split")?.page).toBe(
      "cashier-split-draft",
    )
  })

  it("matches admin, guest, and platform routes without tenant", () => {
    expect(matchPage("/admin/login")).toEqual({
      page: "admin-login",
      params: {},
    })

    expect(matchPage("/staff-login")?.page).toBe("staff-entry")

    expect(matchPage("/t/abc123")?.page).toBe("guest-menu")

    expect(matchPage("/t/abc123/status")).toEqual({
      page: "guest-order-status",
      params: { token: "abc123" },
    })

    expect(matchPage("/platform/tenants")?.page).toBe("platform-tenants")

    expect(matchPage("/b/caphenha/so-do")).toEqual({
      page: "brand-floor-plan",
      params: { brandSlug: "caphenha" },
    })

    expect(matchPage("/caphenha/so-do")?.page).toBe("customer-floor-plan")
  })

  it("marks tenant-scoped pages", () => {
    expect(pageNeedsTenant("login")).toBe(true)

    expect(pageNeedsTenant("admin-login")).toBe(false)

    expect(pageNeedsTenant("platform-tenants")).toBe(false)

    expect(PAGE_PATHS["guest-menu"]).toBe("/t/:token")
  })
})

describe("pathFor", () => {
  afterEach(() => vi.unstubAllGlobals())
  it("substitutes and URL-encodes explicit route parameters", () => {
    expect(pathFor("guest-menu", { token: "table / 1" })).toBe(
      "/t/table%20%2F%201",
    )

    expect(
      pathFor("cashier-table-detail", {
        tenantSlug: "caphenha",
        tableCode: "A 1",
      }),
    ).toBe(
      "/caphenha/cashier/tables/A%201",
    )
  })

  it("uses the documented fallback when the tenant slug is unavailable", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null })
    expect(pathFor("login", { tenantSlug: "" })).toBe("/staff-login")

    expect(pathFor("customer-menu", { tenantSlug: "" })).toBe("/customer/shops")
  })
})
