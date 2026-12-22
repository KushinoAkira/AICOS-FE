import { describe, expect, it } from "vitest"
import { vietnameseError } from "./errorText"

describe("vietnameseError", () => {
  it("keeps a message the server already wrote in Vietnamese", () => {
    expect(vietnameseError("Mã thương hiệu 'abc' đã được sử dụng.", "tenant.duplicate_code", 409)).toContain("Mã thương hiệu 'abc'")
  })
  it("replaces an English message by its error code", () => {
    expect(vietnameseError("Email is not a valid email address.", "validation_failed", 400)).toBe(
      "Thông tin chưa hợp lệ. Hãy kiểm tra lại các ô báo lỗi.",
    )
    expect(vietnameseError("Verification code is wrong", "auth.verification_code_invalid", 400)).toBe(
      "Mã xác thực chưa đúng hoặc đã hết hạn.",
    )
  })
  it("falls back to the HTTP status when the code is unknown", () => {
    expect(vietnameseError("Something odd", "x.unknown", 409)).toContain("trùng")
    expect(vietnameseError(undefined, undefined, 500)).toContain("sự cố")
    expect(vietnameseError("Too Many Requests", undefined, 429)).toContain("quá nhanh")
  })
})
