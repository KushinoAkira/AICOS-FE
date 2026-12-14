import { describe, expect, it } from "vitest"
import { filterBrands } from "./brandSearch"
import { rangeDays, rangeFits } from "./cashierPeriod"
import { earliestPickup } from "./earliestPickup"
import { discountNote, isVoucherError, normalizePromotionCode, orderErrorMessage, promotionCodeProblem, voucherCheckMessage, voucherDiscount } from "./promotionCode"

/**
 * Approved Test Case IDs from 01_UNIT_TEST_CASE_DESIGN.md: FE-PICKUP (FE-UT-16), FE-VOUCHER (AT-FE-05..11), FE-RANGE (FE-UT-20a),
 * FE-SEARCH (FE-UT-25). Oracle: SOURCE CONTRACT per 03_UNIT_TEST_EXPECTED_RESULTS.md. FE-PICKUP-003/005, FE-VOUCHER-013/014 and
 * FE-RANGE-004 have no confirmed oracle: see the last block; PICKUP-005 and VOUCHER-014 assert the stated expected result.
 */

const hours = { open: "07:00", close: "22:00", slotMinutes: 15, cutoffMinutes: 30 }
const at = (h: number, m: number) => new Date(2026, 11, 8, h, m)

describe("FE-UT-16 earliestPickup(now, h) — earliestPickup.ts:15", () => {
  it("FE-PICKUP-001 [N] before opening the answer is today's opening slot", () => {
    expect(earliestPickup(at(6, 0), hours)).toEqual({ day: "today", time: "07:00" })
  })

  it("FE-PICKUP-002 [N] in service the answer is the first slot start after the cutoff", () => {
    expect(earliestPickup(at(10, 5), hours)).toEqual({ day: "today", time: "10:45" })
  })

  it("FE-PICKUP-004 [B] when the next slot would end after closing the answer is tomorrow's opening", () => {
    expect(earliestPickup(at(21, 20), hours)).toEqual({ day: "tomorrow", time: "07:00" })
  })
})

describe("AT-FE-05..11 promotion helpers — promotionCode.ts", () => {
  it("FE-VOUCHER-001 [N] normalizePromotionCode removes all whitespace and upper-cases", () => {
    expect(normalizePromotionCode("  save 10\t")).toBe("SAVE10")
  })

  it("FE-VOUCHER-002 [B] empty, whitespace-only and Vietnamese input", () => {
    expect(normalizePromotionCode("")).toBe("")
    expect(normalizePromotionCode(" \n ")).toBe("")
    expect(normalizePromotionCode("khuyến mãi")).toBe("KHUYẾNMÃI")
  })

  it("FE-VOUCHER-003 [N] promotionCodeProblem accepts an empty code and allowed characters", () => {
    expect(promotionCodeProblem("")).toBeNull()
    expect(promotionCodeProblem("SAVE_10-A")).toBeNull()
  })

  it("FE-VOUCHER-004 [A] over 40 characters or disallowed punctuation gives a problem", () => {
    expect(promotionCodeProblem("A".repeat(41))).toBe("Mã giảm giá tối đa 40 ký tự.")
    expect(promotionCodeProblem("SAVE!")).toBe("Mã giảm giá chỉ gồm chữ, số, dấu - và _.")
  })

  it("FE-VOUCHER-005 [B] exactly 40 characters is accepted and 41 is refused", () => {
    expect(promotionCodeProblem("A".repeat(40))).toBeNull()
    expect(promotionCodeProblem("A".repeat(41))).not.toBeNull()
  })

  it("FE-VOUCHER-006 [N] isVoucherError is true for voucher.* and false otherwise", () => {
    expect(isVoucherError("voucher.expired")).toBe(true)
    expect(isVoucherError("order.invalid")).toBe(false)
  })

  it("FE-VOUCHER-007 [A] an undefined or empty code is not a voucher error", () => {
    expect(isVoucherError(undefined)).toBe(false)
    expect(isVoucherError("")).toBe(false)
  })

  it("FE-VOUCHER-008 [N] orderErrorMessage maps each configured voucher code to its message", () => {
    const configured: Record<string, string> = {
      "voucher.invalid": "Mã giảm giá không tồn tại hoặc không dùng được.",
      "voucher.not_found": "Mã giảm giá không tồn tại.",
      "voucher.expired": "Mã giảm giá đã hết hạn.",
      "voucher.redeemed": "Mã giảm giá đã được sử dụng.",
      "voucher.already_redeemed": "Mã giảm giá đã được sử dụng.",
      "voucher.revoked": "Mã giảm giá đã bị thu hồi.",
      "voucher.invalid_status": "Mã giảm giá không còn dùng được.",
      "voucher.min_order_not_met": "Đơn chưa đạt giá trị tối thiểu để dùng mã này.",
      "voucher.wrong_branch": "Mã này không dùng được ở chi nhánh này.",
      "voucher.sign_in_required": "Đăng nhập để dùng mã giảm giá tại bàn.",
      "voucher.not_yours": "Mã này thuộc tài khoản khác. Hãy đăng nhập đúng tài khoản đã nhận mã giảm giá.",
    }
    for (const [code, message] of Object.entries(configured)) expect(orderErrorMessage({ message: "server", code }), code).toBe(message)
  })

  it("FE-VOUCHER-009 [A] an unknown voucher code gets the generic voucher message; other unknown codes keep the server message", () => {
    expect(orderErrorMessage({ message: "server", code: "voucher.something_new" })).toBe("Mã giảm giá không dùng được cho đơn này.")
    expect(orderErrorMessage({ message: "Lỗi máy chủ", code: "order.unknown" })).toBe("Lỗi máy chủ")
  })

  it("FE-VOUCHER-010 [N] voucherCheckMessage maps 404, 403 and the voucher namespace", () => {
    expect(voucherCheckMessage({ message: "x", status: 404 })).toBe("Mã giảm giá không tồn tại.")
    expect(voucherCheckMessage({ message: "x", status: 403 })).toBe("Bạn không có quyền kiểm tra mã giảm giá.")
    expect(voucherCheckMessage({ message: "x", code: "voucher.expired" })).toBe("Mã giảm giá đã hết hạn.")
  })

  it("FE-VOUCHER-011 [B] with status and code both present, a voucher code wins, then 404 before 403", () => {
    expect(voucherCheckMessage({ message: "x", status: 404, code: "voucher.expired" })).toBe("Mã giảm giá đã hết hạn.")
    expect(voucherCheckMessage({ message: "x", status: 403, code: "not_found" })).toBe("Mã giảm giá không tồn tại.")
  })

  it("FE-VOUCHER-012 [N] voucherDiscount: zero for a non-positive amount or below minimum; percent rounds; fixed is clamped to the amount", () => {
    expect(voucherDiscount({ kind: "amount", value: 10_000, minOrder: 0 }, 0)).toBe(0)
    expect(voucherDiscount({ kind: "amount", value: 10_000, minOrder: 50_000 }, 40_000)).toBe(0)
    expect(voucherDiscount({ kind: "percent", value: 10, minOrder: 0 }, 45_000)).toBe(4_500)
    expect(voucherDiscount({ kind: "amount", value: 100_000, minOrder: 0 }, 30_000)).toBe(30_000)
  })

  it("FE-VOUCHER-015 [N] discountNote is empty without a code or discount, otherwise names value and code", () => {
    const fmt = (n: number) => `${n.toLocaleString("vi-VN")} ₫`
    expect(discountNote({ discountAmount: 10_000 }, fmt)).toBe("")
    expect(discountNote({ promotionCode: "SAVE10", discountAmount: 0 }, fmt)).toBe("")
    expect(discountNote({ promotionCode: "SAVE10", discountAmount: 10_000 }, fmt)).toBe(" Đã giảm 10.000 ₫ (mã SAVE10).")
  })

  it("FE-VOUCHER-016 [B] discountAmount 0 versus 1, and the formatter is applied once per call", () => {
    const calls: number[] = []
    const fmt = (n: number) => { calls.push(n); return `${n}đ` }
    expect(discountNote({ promotionCode: "A", discountAmount: 0 }, fmt)).toBe("")
    expect(discountNote({ promotionCode: "A", discountAmount: 1 }, fmt)).toBe(" Đã giảm 1đ (mã A).")
    expect(calls).toEqual([1])
  })
})

describe("FE-UT-20a rangeDays / rangeFits — cashierPeriod.ts:36,43", () => {
  it("FE-RANGE-001 [N] the same day counts 1 and fits", () => {
    expect(rangeDays("2026-12-08", "2026-12-08")).toBe(1)
    expect(rangeFits("2026-12-08", "2026-12-08")).toBe(true)
  })

  it("FE-RANGE-002 [B] 93 days inclusive fits and 94 does not", () => {
    expect(rangeDays("2026-01-01", "2026-04-03")).toBe(93)
    expect(rangeFits("2026-01-01", "2026-04-03")).toBe(true)
    expect(rangeFits("2026-01-01", "2026-04-04")).toBe(false)
  })

  it("FE-RANGE-003 [N] leap day and year boundary are counted by calendar date", () => {
    expect(rangeDays("2028-02-28", "2028-03-01")).toBe(3)
    expect(rangeDays("2026-12-31", "2027-01-01")).toBe(2)
  })
})

describe("FE-UT-25 filterBrands — brandSearch.ts:9", () => {
  const brands = [{ name: "Trà Xanh House", description: "Matcha Nhật" }, { name: "Cà Phê Nhà" }]

  it("FE-SEARCH-001 [N] every query word must match name or description, ignoring case and accents", () => {
    expect(filterBrands(brands, "TRA matcha")).toEqual([brands[0]])
  })

  it("FE-SEARCH-002 [A] a word that matches nothing gives an empty list", () => {
    expect(filterBrands(brands, "tra sua")).toEqual([])
  })

  it("FE-SEARCH-003 [B] an empty or whitespace query returns the original array; a missing description is handled", () => {
    expect(filterBrands(brands, "   ")).toBe(brands)
    expect(filterBrands(brands, "ca phe")).toEqual([brands[1]])
  })
})

describe("Current source behaviour, oracle unconfirmed", () => {
  it("FE-PICKUP-003 [B] at the exact cutoff the slot is already closed; one millisecond earlier it is still open", () => {
    const cutoff = new Date(2026, 11, 8, 6, 45).getTime()
    expect(earliestPickup(new Date(cutoff - 1), hours)).toEqual({ day: "today", time: "07:15" })
    expect(earliestPickup(new Date(cutoff), hours)).toEqual({ day: "today", time: "07:30" })
    expect(earliestPickup(new Date(cutoff + 1), hours)).toEqual({ day: "today", time: "07:30" })
  })

  it("FE-PICKUP-005 [A] a zero slot length or malformed opening time still gives a clock time", () => {
    expect(earliestPickup(at(12, 0), { ...hours, slotMinutes: 0 }).time).toMatch(/^\d{2}:\d{2}$/)
    expect(earliestPickup(at(12, 0), { ...hours, open: "abc" }).time).toMatch(/^\d{2}:\d{2}$/)
  })

  it("FE-VOUCHER-013 [B] the minimum order is inclusive, half amounts round up, the discount never exceeds the amount", () => {
    expect(voucherDiscount({ kind: "amount", value: 5_000, minOrder: 50_000 }, 50_000)).toBe(5_000)
    expect(voucherDiscount({ kind: "percent", value: 50, minOrder: 0 }, 25)).toBe(13)
    expect(voucherDiscount({ kind: "amount", value: 90_000, minOrder: 0 }, 40_000)).toBe(40_000)
  })

  it("FE-VOUCHER-014 [A] negative, unknown and non-finite inputs stay within 0..amount", () => {
    const cases = [
      [{ kind: "amount", value: -5_000 }, 40_000],
      [{ kind: "other" as "amount", value: 5_000 }, 40_000],
      [{ kind: "amount", value: Infinity }, 40_000],
      [{ kind: "amount", value: NaN }, 40_000],
      [{ kind: "amount", value: 5_000 }, NaN],
    ] as const
    for (const [voucher, amount] of cases) {
      const discount = voucherDiscount({ ...voucher, minOrder: 0 }, amount)
      expect(discount >= 0 && discount <= (Number.isNaN(amount) ? 0 : amount), `${voucher.value} on ${amount} gave ${discount}`).toBe(true)
    }
  })

  it("FE-RANGE-004 [A] an invalid key gives NaN and does not fit; a reversed range is non-positive and still fits", () => {
    expect(rangeDays("bad", "2026-12-08")).toBeNaN()
    expect(rangeFits("bad", "2026-12-08")).toBe(false)
    expect(rangeDays("2026-12-10", "2026-12-08")).toBe(-1)
    expect(rangeFits("2026-12-10", "2026-12-08")).toBe(true)
  })
})
