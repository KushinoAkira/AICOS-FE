import { afterEach, describe, expect, it } from "vitest"
import { BRAND_STAFF, denyUnless, effectiveBranchId, issueSession } from "./auth"
import * as db from "./db"

/**
 * Approved Test Case IDs FE-MOCK-001..005 (FE-UT-05a effectiveBranchId / denyUnless — mock/auth.ts:80,114).
 * Oracle: SOURCE CONTRACT of the client-side mock (03_UNIT_TEST_EXPECTED_RESULTS.md). Not a backend authorization claim.
 * Two tenants (caphenha, trasuamay) and two branches per 04_TEST_DATA_AND_MOCK_STRATEGY.md.
 */

function req(token?: string, headers: Record<string, string> = {}) {
  return new Request("https://aicos.local/api/v1/x", { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } })
}
const tokenOf = (email: string, tenant = "caphenha") => issueSession(db.findUserByEmailInTenant(email, tenant)!).accessToken
const codeOf = async (res: Response | null) => (res ? ((await res.json()) as { code?: string }).code : null)

const restore: (() => void)[] = []
afterEach(() => { while (restore.length) restore.pop()!() })

describe("FE-UT-05a effectiveBranchId / denyUnless", () => {
  it("FE-MOCK-001 [N] a branch-locked cashier always resolves to the assigned branch", () => {
    const tok = tokenOf("cashier@aicos.local")
    expect(effectiveBranchId(req(tok))).toBe(db.BRANCH_Q1)
    expect(effectiveBranchId(req(tok, { "X-Branch": db.BRANCH_Q1 }))).toBe(db.BRANCH_Q1)
  })

  it("FE-MOCK-002 [A] a branch header that differs from the assigned branch is refused with 403 branch_forbidden", async () => {
    const tok = tokenOf("cashier@aicos.local")
    const res = denyUnless(req(tok, { "X-Branch": db.BRANCH_TD }), "authenticated")
    expect(res?.status).toBe(403)
    expect(await codeOf(res)).toBe("branch_forbidden")
  })

  it("FE-MOCK-003 [N] an authenticated caller with an allowed role is not denied", () => {
    expect(denyUnless(req(tokenOf("brand@aicos.local"), { "X-Branch": db.BRANCH_Q1 }), BRAND_STAFF)).toBeNull()
  })

  it("FE-MOCK-004 [A] anonymous → 401; locked, suspended tenant, tenant mismatch and wrong role → 403 with their codes", async () => {
    const anon = denyUnless(req(), "authenticated")
    expect(anon?.status).toBe(401)
    expect(await codeOf(anon)).toBe("unauthorized")

    const locked = { ...db.users.find((u) => u.id === "u5")!, id: "u-locked-test", status: "Locked" as const }
    db.users.push(locked)
    db.tenantSlugOfUserId[locked.id] = "caphenha"
    restore.push(() => { db.users.splice(db.users.indexOf(locked), 1); delete db.tenantSlugOfUserId[locked.id] })
    const lockedRes = denyUnless(req(issueSession(locked).accessToken), "authenticated")
    expect([lockedRes?.status, await codeOf(lockedRes)]).toEqual([403, "account_disabled"])

    const brand = db.users.find((u) => u.id === "u2")!
    const prevSlug = db.tenantSlugOfUserId[brand.id]
    db.tenantSlugOfUserId[brand.id] = "highlanddemo"
    restore.push(() => { db.tenantSlugOfUserId[brand.id] = prevSlug })
    const suspended = denyUnless(req(issueSession(brand).accessToken), "authenticated")
    expect([suspended?.status, await codeOf(suspended)]).toEqual([403, "tenant_suspended"])
    restore.pop()!()

    const mismatch = denyUnless(req(tokenOf("cashier@aicos.local"), { "X-Tenant": "trasuamay" }), "authenticated")
    expect([mismatch?.status, await codeOf(mismatch)]).toEqual([403, "tenant_mismatch"])

    const wrongRole = denyUnless(req(tokenOf("cashier@aicos.local")), BRAND_STAFF)
    expect([wrongRole?.status, await codeOf(wrongRole)]).toEqual([403, "forbidden"])
  })

  it("FE-MOCK-005 [B] no branch header, a foreign-tenant branch and an unknown session", () => {
    const admin = tokenOf("brand@aicos.local")
    expect(effectiveBranchId(req(admin))).toBeNull()
    expect(effectiveBranchId(req(admin, { "X-Branch": db.BRANCH_MAY }))).toBeNull()
    expect(effectiveBranchId(req("atk_unknown", { "X-Branch": db.BRANCH_TD }))).toBe(db.BRANCH_TD)
    expect(denyUnless(req("atk_unknown"), "authenticated")?.status).toBe(401)
  })
})
