import type { Payslip } from "./api/manage"
import { formatDate, formatDateTime, formatVND } from "./format"
import { contractLabel, payParts } from "./payrollPeriod"

const METHOD_TEXT: Record<string, string> = { BankTransfer: "Chuyển khoản", Cash: "Tiền mặt" }
const esc = (v: string | number) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const hours = (h: number) => (Number.isInteger(h) ? `${h}` : h.toFixed(1).replace(".", ","))

/** The payslip as a standalone page (Vietnamese, A4) that the browser prints or saves as PDF. */
export function payslipHtml(slip: Payslip, employeeName: string): string {
  const manager = slip.kind === "Managers"
  const parts = payParts(slip)
  const income = parts.filter((p) => p.kind === "income")
  const deductions = parts.filter((p) => p.kind === "deduction" && p.key !== "advance")
  const advance = parts.find((p) => p.key === "advance")?.amount ?? 0
  const totalIncome = income.reduce((s, p) => s + p.amount, 0)
  const totalDeductions = deductions.reduce((s, p) => s + p.amount, 0)
  const payerRole = manager ? "Chủ thương hiệu" : "Quản lý chi nhánh"
  const row = (label: string, value: string, strong = false) => `<tr${strong ? ' class="strong"' : ""}><td>${esc(label)}</td><td class="num">${esc(value)}</td></tr>`
  const title = (t: string) => `<h2>${esc(t)}</h2>`
  const incomeRows = income.map((p) => {
    const hint = manager ? "" : p.key === "base" ? ` (${slip.paidDays ?? slip.workedDays} ngày công${slip.contractType === "FullTime" ? "" : `, ${hours(slip.regularHours)} giờ`})` : p.key === "replacement" ? ` (${hours(slip.replacementHours)} giờ)` : ""
    return row(`${manager && p.key === "base" ? "Lương tháng" : p.label}${hint}`, formatVND(p.amount))
  }).join("")
  const deductionRows = [...deductions.map((p) => row(p.label, `−${formatVND(p.amount)}`)), advance ? row("Tạm ứng", `−${formatVND(advance)}`) : ""].join("")
  const paid = slip.isPaid
    ? [
        row("Trạng thái", slip.receivedAtUtc ? "Đã nhận" : "Đã chuyển, chờ nhân viên xác nhận"),
        row("Hình thức", METHOD_TEXT[slip.payoutMethod ?? ""] ?? "-"),
        slip.payoutMethod === "BankTransfer" && slip.bankName ? row("Tài khoản nhận", `${slip.bankName} ${slip.bankAccountHint ?? ""}`.trim()) : "",
        row("Người trả lương", slip.paidByName ? `${slip.paidByName} (${payerRole})` : payerRole),
        slip.paidAtUtc ? row("Thời điểm chuyển", formatDateTime(slip.paidAtUtc)) : "",
        slip.receivedAtUtc ? row("Nhân viên xác nhận nhận tiền", formatDateTime(slip.receivedAtUtc)) : "",
        slip.payoutReference ? row("Mã giao dịch", slip.payoutReference) : "",
      ].join("")
    : row("Trạng thái", slip.netPay > 0 ? "Chưa trả" : "Không có khoản trả")

  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu lương ${esc(formatDate(slip.from))} - ${esc(formatDate(slip.to))}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #3A2E22; font-size: 13px; margin: 0; }
  h1 { font-size: 22px; margin: 0 0 2px; }
  h2 { font-size: 14px; margin: 18px 0 6px; padding-bottom: 4px; border-bottom: 1px solid #D6C5B3; }
  p.sub { margin: 0; color: #8A7A6C; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 5px 0; border-bottom: 1px solid #EFE7DA; vertical-align: top; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr.strong td { font-weight: 700; font-size: 15px; border-bottom: 0; padding-top: 8px; }
  .foot { margin-top: 28px; color: #8A7A6C; font-size: 11px; }
</style></head><body>
<h1>PHIẾU LƯƠNG</h1>
<p class="sub">${manager ? "Lương quản lý" : "Lương nhân viên"}${slip.contractType ? ` · ${esc(contractLabel(slip.contractType))}` : ""}${slip.branchName ? ` · ${esc(slip.branchName)}` : ""} · ${esc(formatDate(slip.from))} - ${esc(formatDate(slip.to))}</p>
${title("Người nhận lương")}
<table>${row("Họ và tên", employeeName || "-")}${row("Kỳ lương", `${formatDate(slip.from)} - ${formatDate(slip.to)}`)}${manager ? "" : row("Ngày công hưởng lương", `${slip.paidDays ?? slip.workedDays}${slip.paidLeaveDays ? ` (gồm ${slip.paidLeaveDays} ngày phép có lương)` : ""}`)}${manager ? "" : row("Giờ làm · ca thay", `${hours(slip.regularHours)} · ${hours(slip.replacementHours)}`)}</table>
${title("Tổng hợp")}
<table>${row("Tổng thu nhập (1)", formatVND(totalIncome))}${row("Tổng khấu trừ (2)", totalDeductions ? `−${formatVND(totalDeductions)}` : formatVND(0))}${row("Tạm ứng (3)", advance ? `−${formatVND(advance)}` : formatVND(0))}${row("Lương thực lĩnh (4) = (1) − (2) − (3)", formatVND(slip.netPay), true)}</table>
${title("Khoản thu nhập")}
<table>${incomeRows}</table>
${deductionRows ? `${title("Khoản khấu trừ")}<table>${deductionRows}</table>` : ""}
${title("Chi tiết trả lương")}
<table>${paid}</table>
<p class="foot">Phiếu lương được xuất từ AICOS lúc ${esc(formatDateTime(new Date()))}.</p>
</body></html>`
}

/** Opens the browser's print dialog for the payslip ("Lưu dưới dạng PDF" there saves a file). A hidden frame avoids pop-up blockers. */
export function printPayslip(slip: Payslip, employeeName: string): void {
  const frame = document.createElement("iframe")
  frame.setAttribute("aria-hidden", "true")
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0"
  frame.srcdoc = payslipHtml(slip, employeeName)
  frame.onload = () => {
    const win = frame.contentWindow
    if (!win) return frame.remove()
    win.focus()
    win.print()
    setTimeout(() => frame.remove(), 1000)
  }
  document.body.appendChild(frame)
}
