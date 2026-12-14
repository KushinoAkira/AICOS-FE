import { describe, expect, it } from "vitest"
import {
  ADJUSTMENT_LABEL, bankAccountError, deductionsOf, finalizeBlocker, incomeOf, MONTH_STATE_LABEL, monthLabel, monthPayState, netOf, parseEmployeePay, payParts,
  PERIOD_STATUS_LABEL, periodOf, recentMonths, signedAdjustment, workMeta,
} from "./payrollPeriod"
import type { PayrollPeriod } from "./api/manage"

const period = (id: string, status: PayrollPeriod["status"], from = "2026-10-01", to = "2026-10-31", at = "2026-11-01T00:00:00Z"): PayrollPeriod => ({
  id, branchId: "b1", from, to, status, finalizedAtUtc: at, finalizedBy: null, reopenedAtUtc: null, reopenReason: null,
  totalNet: 0, totalPaid: 0, employees: 0, paid: 0, lines: null, warnings: [],
})
const october = { from: "2026-10-01", to: "2026-10-31" }

describe("periodOf", () => {
  it("prefers the finalized period over an older reopened one of the same month", () => {
    expect(periodOf([period("old", "Reopened"), period("new", "Finalized", undefined, undefined, "2026-11-03T00:00:00Z")], october)?.id).toBe("new")
  })
  it("falls back to the latest reopened one", () => {
    expect(periodOf([period("a", "Reopened", undefined, undefined, "2026-11-01T00:00:00Z"), period("b", "Reopened", undefined, undefined, "2026-11-04T00:00:00Z")], october)?.id).toBe("b")
  })
  it("ignores periods of other ranges", () => {
    expect(periodOf([period("sep", "Paid", "2026-09-01", "2026-09-30")], october)).toBeNull()
  })
})

describe("finalizeBlocker", () => {
  it("refuses a month that is not over", () => {
    expect(finalizeBlocker(october, 0, "2026-10-31")).toMatch(/tháng đã qua/)
  })
  it("refuses while shifts wait for review", () => {
    expect(finalizeBlocker(october, 3, "2026-11-13")).toBe("Còn 3 ca chưa duyệt.")
  })
  it("allows a past month with every shift reviewed", () => {
    expect(finalizeBlocker(october, 0, "2026-11-01")).toBeNull()
  })
})

describe("bankAccountError", () => {
  const ok = { bankName: "VCB", accountNumber: "0123456789", accountName: "NGUYEN VAN AN" }
  it("accepts all three parts, or none", () => {
    expect(bankAccountError(ok)).toBeNull()
    expect(bankAccountError({ bankName: null, accountNumber: null, accountName: null })).toBeNull()
  })
  it("refuses a partial account", () => {
    expect(bankAccountError({ ...ok, accountName: " " })).toMatch(/Nhập đủ/)
  })
  it("refuses a number with spaces or of the wrong length", () => {
    expect(bankAccountError({ ...ok, accountNumber: "0123 456" })).toMatch(/6-30/)
    expect(bankAccountError({ ...ok, accountNumber: "12345" })).toMatch(/6-30/)
    expect(bankAccountError({ ...ok, accountNumber: "1".repeat(31) })).toMatch(/6-30/)
  })
})

describe("monthPayState and recentMonths", () => {
  it("names the state of a month from its period", () => {
    expect(monthPayState([], october)).toBe("open")
    expect(monthPayState([period("a", "Reopened")], october)).toBe("reopened")
    expect(monthPayState([period("a", "Finalized")], october)).toBe("finalized")
    expect(monthPayState([period("a", "Paid")], october)).toBe("paid")
  })
  it("lists the months up to the current one across a new year", () => {
    expect(recentMonths("2027-02", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"])
    expect(monthLabel("2026-09")).toBe("Tháng 9/2026")
  })
})

describe("status labels", () => {
  it("reads Bản nháp (chưa chốt), Đã chốt, Đã trả and Đã mở lại", () => {
    expect(MONTH_STATE_LABEL.open.long).toBe("Bản nháp (chưa chốt)")
    expect(MONTH_STATE_LABEL.finalized.long).toBe("Đã chốt")
    expect(MONTH_STATE_LABEL.paid.long).toBe("Đã trả")
    expect(MONTH_STATE_LABEL.reopened.long).toBe("Đã mở lại")
    expect(PERIOD_STATUS_LABEL).toEqual({ Finalized: "Đã chốt", Paid: "Đã trả", Reopened: "Đã mở lại" })
  })
})

describe("the sample table of the payroll redesign", () => {
  const an = { basePay: 7_500_000, overtimePay: 324_519, replacementPay: 0, adjustments: -350_000, allowance: 600_000, bonus: 200_000, insuranceDeduction: 787_500, penalty: 50_000, advance: 500_000 }
  const binh = { basePay: 6_461_538, overtimePay: 0, replacementPay: 0, adjustments: 0, allowance: 600_000, bonus: 0, insuranceDeduction: 735_000, penalty: 0, advance: 0 }
  const chi = { basePay: 1_900_000, overtimePay: 150_000, replacementPay: 240_000, adjustments: 0, allowance: 0, bonus: 0, insuranceDeduction: 0, penalty: 0, advance: 0 }

  it("adds up An: income 8.624.519, deductions 1.337.500, net 7.287.019", () => {
    expect(incomeOf(an)).toBe(8_624_519)
    expect(deductionsOf(an)).toBe(1_337_500)
    expect(netOf(an)).toBe(7_287_019)
  })
  it("adds up Bình and Chi (no insurance, no allowance)", () => {
    expect(incomeOf(binh)).toBe(7_061_538)
    expect(netOf(binh)).toBe(6_326_538)
    expect(netOf(chi)).toBe(2_290_000)
    expect(payParts(chi).map((p) => p.key)).toEqual(["base", "overtime", "replacement"])
  })
  it("lists income before deductions and hides parts that are zero, but always the base pay", () => {
    expect(payParts(an).map((p) => `${p.key}:${p.kind}`)).toEqual(["base:income", "overtime:income", "allowance:income", "bonus:income", "insurance:deduction", "penalty:deduction", "advance:deduction"])
    expect(payParts({ basePay: 0, overtimePay: 0, replacementPay: 0, adjustments: 0, allowance: 0, bonus: 0 }).map((p) => p.key)).toEqual(["base"])
  })
  it("never pays below zero when the deductions are larger than the income", () => {
    expect(netOf({ ...chi, advance: 5_000_000 })).toBe(0)
  })
  it("reads a line without a breakdown (older server or frozen before the redesign) from its adjustment", () => {
    expect(incomeOf({ basePay: 300_000, overtimePay: 0, replacementPay: 0, adjustments: 50_000 })).toBe(350_000)
    expect(deductionsOf({ basePay: 300_000, overtimePay: 0, replacementPay: 0, adjustments: -20_000 })).toBe(20_000)
  })
})

describe("signedAdjustment", () => {
  it("gives a bonus or allowance a plus and a penalty or advance a minus", () => {
    expect(signedAdjustment("Bonus", "200000")).toEqual({ amount: 200_000 })
    expect(signedAdjustment("Allowance", "50000")).toEqual({ amount: 50_000 })
    expect(signedAdjustment("Penalty", "50000")).toEqual({ amount: -50_000 })
    expect(signedAdjustment("Advance", "500000")).toEqual({ amount: -500_000 })
  })
  it("keeps the typed sign for Khác", () => {
    expect(signedAdjustment("Other", "-30000")).toEqual({ amount: -30_000 })
    expect(signedAdjustment("Other", "30000")).toEqual({ amount: 30_000 })
  })
  it("refuses a negative number for a typed category, zero, text and amounts above the limit", () => {
    expect(signedAdjustment("Bonus", "-1000")).toHaveProperty("error")
    expect(signedAdjustment("Penalty", "-1000")).toHaveProperty("error")
    expect(signedAdjustment("Bonus", "0")).toHaveProperty("error")
    expect(signedAdjustment("Bonus", "abc")).toHaveProperty("error")
    expect(signedAdjustment("Bonus", "50000001")).toHaveProperty("error")
    expect(ADJUSTMENT_LABEL.Advance).toBe("Tạm ứng")
  })
})

describe("parseEmployeePay", () => {
  it("leaves the rate empty so the brand rules apply", () => {
    expect(parseEmployeePay("FullTime", "")).toEqual({ value: null })
    expect(parseEmployeePay("PartTime", "  ")).toEqual({ value: null })
  })
  it("reads whole dong, with or without thousand separators", () => {
    expect(parseEmployeePay("FullTime", "7.500.000")).toEqual({ value: 7_500_000 })
    expect(parseEmployeePay("PartTime", "25000")).toEqual({ value: 25_000 })
  })
  it("refuses zero, and amounts above what the server accepts", () => {
    expect(parseEmployeePay("FullTime", "0")).toHaveProperty("error")
    expect(parseEmployeePay("PartTime", "10000001")).toHaveProperty("error")
    expect(parseEmployeePay("FullTime", "1000000001")).toHaveProperty("error")
  })
})

describe("workMeta", () => {
  it("says the paid days, the leave days and the hours behind them", () => {
    expect(workMeta({ contractType: "FullTime", workedDays: 25, paidDays: 26, paidLeaveDays: 1, regularHours: 200, overtimeHours: 6, replacementHours: 0 })).toBe("Toàn thời gian · 26 ngày công (1 phép) · 200 giờ · 6 giờ tăng ca")
    expect(workMeta({ contractType: "PartTime", workedDays: 10, regularHours: 76.5, replacementHours: 8 })).toBe("Bán thời gian · 10 ngày công · 76.5 giờ · 8 giờ ca thay")
  })
})
