// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import type { PlanPayment } from "./api/platform"
import { EMPTY_FORM, forgetPayment, readSavedPayment, savePayment, slugify, validateInfo } from "./registerBrand"

const payment = (expiresAtUtc: string): PlanPayment => ({ reference: "9007199254000001", amount: 490000, checkoutUrl: "https://pay.payos.vn/web/x", expiresAtUtc })

beforeEach(() => sessionStorage.clear())

describe("slugify", () => {
  it("turns a Vietnamese brand name into a brand code", () => {
    expect(slugify("Quán Cà Phê Sài Gòn")).toBe("quan-ca-phe-sai-gon")
    expect(slugify("  Đồng Xanh!! ")).toBe("dong-xanh")
    expect(slugify("A".repeat(80))).toHaveLength(50)
  })
})

describe("validateInfo", () => {
  const ok = { ...EMPTY_FORM, brandName: "Cafe", code: "cafe-1", ownerFullName: "Chủ Quán", phone: "0901234567", email: "a@b.vn", password: "Secret123", confirmPassword: "Secret123" }

  it("accepts a complete form", () => {
    expect(validateInfo(ok)).toEqual({})
  })

  it("names every field that is wrong", () => {
    const e = validateInfo({ ...EMPTY_FORM, code: "1x", phone: "123", email: "nope", password: "short", confirmPassword: "other" })
    expect(Object.keys(e).sort()).toEqual(["brandName", "code", "confirmPassword", "email", "ownerFullName", "password", "phone"])
  })

  it("wants a code that starts with a letter", () => {
    expect(validateInfo({ ...ok, code: "9cafe" }).code).toBeDefined()
    expect(validateInfo({ ...ok, code: "ca" }).code).toBeDefined()
  })
})

describe("saved plan payment", () => {
  const now = Date.parse("2026-12-16T10:00:00Z")

  it("comes back for the same plan while it has not expired", () => {
    savePayment("p1", payment("2026-12-16T10:30:00Z"))
    expect(readSavedPayment("p1", now)?.reference).toBe("9007199254000001")
  })

  it("is not offered for another plan or after it expired", () => {
    savePayment("p1", payment("2026-12-16T10:30:00Z"))
    expect(readSavedPayment("p2", now)).toBeNull()
    expect(readSavedPayment("p1", Date.parse("2026-12-16T11:00:00Z"))).toBeNull()
  })

  it("is gone once forgotten or when the stored text is broken", () => {
    savePayment("p1", payment("2026-12-16T10:30:00Z"))
    forgetPayment()
    expect(readSavedPayment("p1", now)).toBeNull()
    sessionStorage.setItem("aicos.planPayment", "{not json")
    expect(readSavedPayment("p1", now)).toBeNull()
  })
})
