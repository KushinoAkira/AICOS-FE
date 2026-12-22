import { describe, expect, it } from "vitest"
import type { Payslip } from "./api/manage"
import { payslipHtml } from "./payslipPrint"

const slip: Payslip = {
  periodId: "p1", branchId: "b1", kind: "Staff", from: "2026-10-01", to: "2026-10-31", periodStatus: "Paid", workedDays: 22, regularHours: 120.3,
  replacementHours: 0, basePay: 3008750, replacementPay: 0, adjustments: -500000, grossPay: 2637750, netPay: 2637750,
  bankName: "VCB", bankAccountHint: "••••4567", isPaid: true, paidAtUtc: "2026-11-10T03:00:00Z", payoutMethod: "BankTransfer", payoutReference: "SEED1",
  paidDays: 22, advance: 500000, paidByName: "Quản lý <A>",
}

describe("payslipHtml", () => {
  it("names the employee, the payer and the net pay", () => {
    const html = payslipHtml(slip, "Pha Che Demo")
    expect(html).toContain("PHIẾU LƯƠNG")
    expect(html).toContain("Pha Che Demo")
    expect(html).toContain("Quản lý chi nhánh")
    expect(html).toContain("Lương thực lĩnh (4)")
  })

  it("escapes text that comes from the server", () => {
    const html = payslipHtml(slip, "A & B")
    expect(html).toContain("Quản lý &lt;A&gt;")
    expect(html).toContain("A &amp; B")
    expect(html).not.toContain("<A>")
  })

  it("shows a manager's salary without hours", () => {
    const html = payslipHtml({ ...slip, kind: "Managers" }, "Quản lý 1")
    expect(html).toContain("Chủ thương hiệu")
    expect(html).not.toContain("Giờ thường")
  })
})
