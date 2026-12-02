/**
 * Money pieces of the cashier screen (Mobile parity).
 *
 * `CashierPaymentDonut` is the "Cơ cấu khoản thu chi nhánh" chart: cash vs QR vs other, with the total
 * in the middle. `CashierActivityFeed` lists the operational events around the money — confirmed
 * collections, table transfers and shift closings — and makes it explicit that only the collections
 * count as money.
 */
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts"
import { formatDateTime, formatTime, formatVND } from "../../lib/format"

/** The three ways the branch took money in a period. */
export interface PaymentBreakdown {
  cash: number
  qr: number
  other: number
}

export const paymentTotal = (b: PaymentBreakdown) => b.cash + b.qr + b.other

const SEGMENTS: { key: keyof PaymentBreakdown; label: string; color: string }[] = [
  { key: "cash", label: "Tiền mặt", color: "#C97B4A" },
  { key: "qr", label: "QR (chuyển khoản)", color: "#6F4E37" },
  { key: "other", label: "Phương thức khác", color: "#B9A78E" },
]

/** The donut with the total in the middle and the breakdown beside it. */
export function CashierPaymentDonut({ breakdown }: { breakdown: PaymentBreakdown }) {
  const total = paymentTotal(breakdown)
  const data = SEGMENTS.filter((s) => breakdown[s.key] > 0).map((s) => ({
    name: s.label,
    value: breakdown[s.key],
    color: s.color,
  }))

  if (total === 0) {
    return (
      <p className="rounded-[16px] border border-dashed border-border px-5 py-8 text-center text-sm text-text-secondary">
        Chưa có khoản thu đã xác nhận trong khoảng ngày này.
      </p>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative h-[190px] w-[190px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={58}
              outerRadius={86}
              paddingAngle={2}
              stroke="none"
              startAngle={90}
              endAngle={-270}
            >
              {data.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-serif text-[1.05rem] font-semibold tabular-nums text-ink">{formatVND(total)}</span>
          <span className="text-xs text-text-secondary">Tổng thu</span>
        </div>
      </div>
      <ul className="min-w-[9rem] flex-1 space-y-2.5">
        {SEGMENTS.map((s) => (
          <li key={s.key} className="flex items-start gap-2.5">
            <span aria-hidden className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0">
              <span className="block text-sm text-text-primary">{s.label}</span>
              <span className="block text-xs tabular-nums text-text-secondary">
                {formatVND(breakdown[s.key])} · {((breakdown[s.key] / total) * 100).toFixed(1)}%
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One line of the activity feed. */
export interface CashierActivityItem {
  id: string
  title: string
  subtitle: string
  atUtc: string
  /** Only a confirmed collection is money; a transfer or a closed shift is not. */
  financial: boolean
}

/** The recent-events list: what happened around the money. */
export function CashierActivityFeed({
  items,
  emptyText = "Chưa có hoạt động đã xác minh trong khoảng ngày này.",
}: {
  items: CashierActivityItem[]
  emptyText?: string
}) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-text-secondary">{emptyText}</p>
  }
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li key={item.id} className="flex items-start gap-3 py-3">
          <span
            aria-hidden
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              item.financial ? "bg-success-bg text-state-success" : "bg-sand text-clay"
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {item.financial ? <path d="M5 12l5 5L19 7" /> : <path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.4M3 4v4h4" />}
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text-primary">{item.title}</span>
            <span className="block text-xs text-text-secondary">{item.subtitle}</span>
          </span>
          <span className="shrink-0 text-xs tabular-nums text-text-secondary">{formatTime(item.atUtc)}</span>
        </li>
      ))}
    </ul>
  )
}

/** "Cash" / "QR" / other — the label the feed and the filter use. */
export function collectionMethodLabel(method: string): string {
  const m = method.toUpperCase()
  if (m === "CASH") return "Tiền mặt"
  if (m === "QR" || m === "VIETQR" || m === "MOCK") return "QR (chuyển khoản)"
  return `Khoản thu ${method}`
}

/** The moment a receipt was paid, formatted for the feed. */
export const collectionTime = (paidAtUtc: string) => formatDateTime(paidAtUtc)
