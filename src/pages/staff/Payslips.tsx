import { useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { BankAccountForm } from "../../components/BankAccountForm"
import { PageFrame } from "../../components/PageFrame"
import { Button, Card, DataTable, KpiCard, Modal, QueryBoundary, StatusPill, type Column } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { myPayApi, payrollErrorMessage, type BankAccount, type Payslip } from "../../lib/api/manage"
import { formatDate, formatDateTime, formatVND } from "../../lib/format"
import { contractLabel, deductionsOf, payParts, PERIOD_STATUS_LABEL } from "../../lib/payrollPeriod"
import { printPayslip } from "../../lib/payslipPrint"

const METHOD_TEXT: Record<string, string> = { BankTransfer: "Chuyển khoản", Cash: "Tiền mặt" }
const masked = (n: string | null) => (n ? `••••${n.slice(-4)}` : "")

const hoursText = (h: number) => (Number.isInteger(h) ? `${h}` : h.toFixed(1).replace(".", ","))

function Row({ label, value, hint, tone, strong }: { label: string; value: string; hint?: string; tone?: "danger" | "success"; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className={strong ? "font-medium text-text-primary" : "text-text-secondary"}>{label}</p>
        {hint && <p className="mt-0.5 text-xs text-text-secondary">{hint}</p>}
      </div>
      <p className={`shrink-0 text-right tabular-nums ${strong ? "font-semibold text-text-primary" : "text-text-primary"} ${tone === "danger" ? "!text-state-danger" : ""} ${tone === "success" ? "!text-state-success" : ""}`}>{value}</p>
    </div>
  )
}

function Panel({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface px-4 pb-2 pt-3.5">
      <h3 className="mb-1 flex items-center gap-2 font-serif text-base text-text-primary">
        {title}
        {count !== undefined && <span className="rounded-full bg-bg-warm px-2 py-0.5 font-sans text-xs text-text-secondary">{count}</span>}
      </h3>
      <div className="divide-y divide-border/60 text-sm">{children}</div>
    </section>
  )
}

/** One cell of the "income - deductions - advance = net" strip. */
function Sum({ sign, label, amount, tone }: { sign: string; label: string; amount: number; tone?: "danger" | "success" }) {
  const color = tone === "danger" ? "text-state-danger" : tone === "success" ? "text-state-success" : "text-text-primary"
  return (
    <div className="rounded-xl bg-bg-warm px-3 py-2.5">
      <p className="text-xs text-text-secondary"><span className="mr-1 font-semibold text-text-primary">{sign}</span>{label}</p>
      <p className={`mt-1 font-serif text-base tabular-nums sm:text-lg ${color}`}>{formatVND(amount)}</p>
    </div>
  )
}

/** One finalized period of the signed-in employee, laid out like a payslip: who and how much, the sum, how it was paid, then every income and deduction. */
function PayslipDetail({ slip, employeeName }: { slip: Payslip; employeeName: string }) {
  const manager = slip.kind === "Managers"
  const parts = payParts(slip)
  const income = parts.filter((p) => p.kind === "income")
  const deductions = parts.filter((p) => p.kind === "deduction" && p.key !== "advance")
  const advance = parts.find((p) => p.key === "advance")?.amount ?? 0
  const totalIncome = income.reduce((sum, p) => sum + p.amount, 0)
  const totalDeductions = deductions.reduce((sum, p) => sum + p.amount, 0)
  const paid = slip.isPaid ? slip.netPay : 0
  const owed = Math.max(0, slip.netPay - paid)
  const statusText = slip.isPaid ? (slip.receivedAtUtc ? "Đã nhận" : "Đã chuyển, chờ bạn xác nhận") : slip.netPay > 0 ? "Chưa chuyển" : "Không có khoản trả"
  const hint = (key: string) => {
    if (manager) return undefined
    if (key === "base") return slip.contractType === "FullTime" ? `${slip.paidDays ?? slip.workedDays} ngày công` : `${slip.paidDays ?? slip.workedDays} ngày công · ${hoursText(slip.regularHours)} giờ`
    if (key === "replacement") return `${hoursText(slip.replacementHours)} giờ ca thay`
    return undefined
  }
  const label = (key: string, text: string) => (manager && key === "base" ? "Lương tháng" : text)
  const payer = slip.paidByName ?? (manager ? "Chủ thương hiệu" : "Quản lý chi nhánh")

  return (
    <div className="space-y-3">
      <header className="rounded-2xl bg-ink px-5 py-4 text-on-dark">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-serif text-xl leading-tight">{employeeName || "-"}</p>
            <p className="mt-1 text-sm text-on-dark-muted">{formatDate(slip.from)} - {formatDate(slip.to)} · {manager ? "Quản lý" : "Nhân viên"}{slip.contractType ? ` · ${contractLabel(slip.contractType)}` : ""}{slip.branchName ? ` · ${slip.branchName}` : ""}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${slip.isPaid ? "bg-olive-bg text-state-success" : slip.netPay > 0 ? "bg-pending-bg text-clay" : "bg-bg-warm text-text-secondary"}`}>{statusText}</span>
        </div>
        <p className="mt-4 text-xs text-on-dark-soft">Lương thực lĩnh</p>
        <p className="font-serif text-3xl tabular-nums sm:text-4xl">{formatVND(slip.netPay)}</p>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Sum sign="" label="Thu nhập" amount={totalIncome} />
        <Sum sign="−" label="Khấu trừ" amount={totalDeductions} tone={totalDeductions ? "danger" : undefined} />
        <Sum sign="−" label="Tạm ứng" amount={advance} tone={advance ? "danger" : undefined} />
        <Sum sign="=" label="Thực lĩnh" amount={slip.netPay} tone="success" />
      </div>
      {slip.grossPay < 0 && <p className="text-xs text-state-warning">Khoản trừ lớn hơn lương kỳ này nên không có khoản trả.</p>}

      <Panel title="Thanh toán">
        <Row label="Trạng thái" value={statusText} tone={slip.isPaid ? "success" : undefined} strong />
        <Row label="Đã chuyển" value={formatVND(paid)} />
        <Row label="Còn lại chưa chuyển" value={formatVND(owed)} tone={owed ? "danger" : undefined} />
        {slip.isPaid && (
          <>
            <Row label="Người trả lương" value={payer} hint={slip.paidByName ? (manager ? "Chủ thương hiệu" : "Quản lý chi nhánh") : undefined} />
            <Row label="Hình thức" value={METHOD_TEXT[slip.payoutMethod ?? ""] ?? "-"} hint={slip.payoutMethod === "BankTransfer" && slip.bankName ? `${slip.bankName} ${slip.bankAccountHint ?? ""}`.trim() : undefined} />
            {slip.paidAtUtc && <Row label="Thời điểm chuyển" value={formatDateTime(slip.paidAtUtc)} />}
            <Row label="Bạn xác nhận đã nhận" value={slip.receivedAtUtc ? formatDateTime(slip.receivedAtUtc) : "Chưa xác nhận"} tone={slip.receivedAtUtc ? "success" : undefined} />
            {slip.payoutReference && <Row label="Mã giao dịch" value={slip.payoutReference} />}
          </>
        )}
      </Panel>

      <div className={`grid gap-3 ${deductions.length > 0 || advance !== 0 ? "sm:grid-cols-2" : ""}`}>
        <Panel title="Khoản thu nhập" count={income.length}>
          {income.map((p) => <Row key={p.key} label={label(p.key, p.label)} hint={hint(p.key)} value={formatVND(p.amount)} />)}
        </Panel>
        {(deductions.length > 0 || advance !== 0) && (
          <Panel title="Khoản khấu trừ" count={deductions.length + (advance ? 1 : 0)}>
            {deductions.map((p) => <Row key={p.key} label={p.label} value={`−${formatVND(p.amount)}`} tone="danger" />)}
            {advance !== 0 && <Row label="Tạm ứng" value={`−${formatVND(advance)}`} tone="danger" />}
          </Panel>
        )}
      </div>

      {!manager && (
        <Panel title="Thông tin lương">
          <Row label="Kỳ lương" value={PERIOD_STATUS_LABEL[slip.periodStatus]} />
          <Row label="Ngày công hưởng lương" value={`${slip.paidDays ?? slip.workedDays}`} hint={slip.paidLeaveDays ? `Gồm ${slip.paidLeaveDays} ngày phép có lương` : undefined} />
          <Row label="Giờ làm · ca thay" value={`${hoursText(slip.regularHours)} · ${hoursText(slip.replacementHours)}`} />
        </Panel>
      )}
    </div>
  )
}

/** The signed-in employee's own pay, one row per finalized payroll period, and the account their salary is transferred to. */
export default function MyPayslips({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const { user } = useAuth()
  const slips = useQuery({ queryKey: ["my-payslips"], queryFn: myPayApi.payslips })
  const account = useQuery({ queryKey: ["my-bank-account"], queryFn: myPayApi.bankAccount, retry: false })
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Payslip | null>(null)
  const confirm = useMutation({
    mutationFn: (periodId: string) => myPayApi.confirmReceived(periodId),
    onSuccess: (_r, periodId) => {
      const at = new Date().toISOString()
      setOpen((s) => (s && s.periodId === periodId ? { ...s, receivedAtUtc: at } : s))
      void qc.invalidateQueries({ queryKey: ["my-payslips"] })
      showToast("Đã xác nhận bạn nhận được tiền lương.", "success")
    },
    onError: (e) => showToast(payrollErrorMessage(e), "error"),
  })
  const waiting = (s: Payslip) => s.isPaid && !s.receivedAtUtc
  const save = useMutation({
    mutationFn: (b: BankAccount) => myPayApi.setBankAccount(b),
    onSuccess: (_r, b) => {
      qc.setQueryData(["my-bank-account"], b)
      void qc.invalidateQueries({ queryKey: ["my-bank-account"] })
      setEditing(false)
      showToast(b.accountNumber ? "Đã lưu tài khoản nhận lương. Áp dụng từ kỳ lương chốt sau." : "Đã xóa tài khoản nhận lương.", "success")
    },
    onError: (e) => setError(payrollErrorMessage(e)),
  })

  const columns: Column<Payslip>[] = [
    { key: "p", header: "Kỳ lương", sort: (s) => s.from, render: (s) => <button className="font-medium text-clay hover:underline" onClick={() => setOpen(s)}>{formatDate(s.from)} - {formatDate(s.to)}</button> },
    { key: "d", header: "Ngày công", render: (s) => (s.kind === "Managers" ? "Lương tháng" : s.paidDays ?? s.workedDays) },
    { key: "h", header: "Giờ", render: (s) => (s.kind === "Managers" ? "-" : (s.regularHours + s.replacementHours).toFixed(1)) },
    { key: "a", header: "Khấu trừ", render: (s) => (deductionsOf(s) ? <span className="text-state-danger">{formatVND(deductionsOf(s))}</span> : "-") },
    { key: "n", header: "Thực nhận", sort: (s) => s.netPay, render: (s) => <b className="text-text-primary">{formatVND(s.netPay)}</b> },
    { key: "k", header: "Kỳ", render: (s) => PERIOD_STATUS_LABEL[s.periodStatus] },
    {
      key: "s", header: "Thanh toán", render: (s) => s.isPaid
        ? <span>{waiting(s) ? <StatusPill tone="pending">Chờ bạn xác nhận</StatusPill> : <StatusPill tone="success">Đã nhận</StatusPill>}<br /><span className="text-xs text-text-secondary">{METHOD_TEXT[s.payoutMethod ?? ""] ?? ""}{s.paidAtUtc ? ` · ${formatDateTime(s.paidAtUtc)}` : ""}</span></span>
        : s.netPay > 0 ? <StatusPill tone="pending">Chưa chuyển</StatusPill> : <StatusPill tone="neutral">Không có khoản trả</StatusPill>,
    },
  ]

  const acc = account.data
  return (
    <PageFrame page="my-payslips" navigate={navigate} uc="UC-32" title="Phiếu lương">
      <div className="mb-8 grid gap-4 lg:grid-cols-[1fr_2fr]">
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-text-secondary">Tài khoản nhận lương</p>
              {account.isPending ? <p className="mt-2 text-sm text-text-secondary">Đang tải…</p>
                : acc?.accountNumber
                  ? <p className="mt-2 text-text-primary"><b>{acc.bankName}</b> · {masked(acc.accountNumber)}<br /><span className="text-sm text-text-secondary">{acc.accountName}</span></p>
                  : <p className="mt-2 text-sm text-state-warning">Chưa có. Quản lý sẽ phải trả bạn bằng tiền mặt.</p>}
            </div>
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => { setError(null); setEditing(true) }}>{acc?.accountNumber ? "Sửa" : "Thêm"}</Button>
          </div>
        </Card>
        <QueryBoundary query={slips}>
          {(rows) => {
            const unpaid = rows.filter((s) => !s.receivedAtUtc && s.netPay > 0)
            const last = rows[0]
            return (
              <div className="grid grid-cols-2 gap-4">
                <KpiCard label="Kỳ gần nhất" value={last ? formatVND(last.netPay) : "-"} hint={last ? `${formatDate(last.from)} - ${formatDate(last.to)}` : "Chưa có kỳ lương nào được chốt"} />
                <KpiCard label="Chưa nhận" value={formatVND(unpaid.reduce((s, x) => s + x.netPay, 0))} tone={unpaid.length ? "warn" : "neutral"} hint={unpaid.length ? `${unpaid.length} kỳ` : undefined} />
              </div>
            )
          }}
        </QueryBoundary>
      </div>

      <QueryBoundary query={slips}>
        {(rows) => <DataTable rows={rows} rowKey={(s) => s.periodId} columns={columns} emptyTitle="Chưa có phiếu lương" />}
      </QueryBoundary>

      <Modal open={editing} title="Tài khoản nhận lương" onClose={() => setEditing(false)}>
        <div className="space-y-3">
          <p className="text-xs text-text-secondary">Tài khoản được lấy khi quản lý chốt kỳ lương; kỳ đã chốt giữ thông tin cũ. Để trống cả ba ô để xóa.</p>
          <BankAccountForm initial={acc} saving={save.isPending} error={error} onCancel={() => setEditing(false)} onSubmit={(b) => save.mutate(b)} />
        </div>
      </Modal>

      <Modal open={!!open} title={open ? `Phiếu lương ${formatDate(open.from)} - ${formatDate(open.to)}` : ""} onClose={() => setOpen(null)}
        footer={open ? <><Button variant="secondary" onClick={() => setOpen(null)}>Đóng</Button>{waiting(open) && <Button loading={confirm.isPending} onClick={() => confirm.mutate(open.periodId)}>Xác nhận đã nhận tiền</Button>}<Button variant={waiting(open) ? "secondary" : undefined} onClick={() => printPayslip(open, user?.fullName ?? "")}>Xuất phiếu lương (PDF)</Button></> : undefined}>
        {open && <PayslipDetail slip={open} employeeName={user?.fullName ?? ""} />}
      </Modal>
    </PageFrame>
  )
}
