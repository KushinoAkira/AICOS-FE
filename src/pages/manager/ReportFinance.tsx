import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, EmptyState } from "../../components/ui"
import type { FinanceReport } from "../../lib/api/manage"
import { formatVND, formatVNDShort } from "../../lib/format"
import { pctText, ratioPct, weekdayRows } from "../../lib/financeMath"

const tooltipStyle = {
  contentStyle: { borderRadius: 12, border: "1px solid var(--color-border)", background: "var(--color-surface)", boxShadow: "0 12px 28px -16px rgb(61 40 23 / 0.55)" },
  labelStyle: { color: "var(--color-text-secondary)", fontSize: 12 },
  itemStyle: { color: "var(--color-ink)", fontWeight: 600 },
}
const axisTick = { fontSize: 11, fill: "var(--color-text-secondary)" }
export const ORDER_TYPE_LABEL: Record<string, string> = { DineIn: "Tại chỗ", Takeaway: "Mang đi", Delivery: "Giao hàng" }

function Line({ label, value, strong, minus }: { label: string; value: number; strong?: boolean; minus?: boolean }) {
  return (
    <li className={`flex justify-between gap-3 py-2 ${strong ? "border-t border-border font-medium text-text-primary" : "text-text-secondary"}`}>
      <span>{label}</span>
      <span className={strong ? "text-text-primary" : ""}>{minus && value > 0 ? "− " : ""}{formatVND(value)}</span>
    </li>
  )
}

/** List price, vouchers and the money actually taken; paid orders that were cancelled are shown apart. */
export function RevenueBreakdown({ finance, laborCost }: { finance: FinanceReport; laborCost?: number | null }) {
  const { breakdown, paidThenCancelled } = finance
  return (
    <Card>
      <h2 className="mb-2 font-serif text-lg text-text-primary">Cơ cấu doanh thu</h2>
      <ul className="text-sm">
        <Line label="Doanh thu trước giảm giá" value={breakdown.listRevenue} />
        <Line label="Giảm giá" value={breakdown.discount} minus />
        <Line label="Doanh thu thực thu" value={breakdown.netRevenue} strong />
        {laborCost !== undefined && laborCost !== null && (
          <li className="flex justify-between gap-3 py-2 text-text-secondary">
            <span>Chi phí nhân sự</span>
            <span>{formatVND(laborCost)} · {pctText(ratioPct(laborCost, breakdown.netRevenue))} doanh thu</span>
          </li>
        )}
      </ul>
      {paidThenCancelled.orders > 0 && (
        <p className="mt-3 rounded-xl bg-bg-warm px-3 py-2 text-sm text-text-secondary">
          {paidThenCancelled.orders} đơn đã thu tiền rồi hủy, {formatVND(paidThenCancelled.amount)} không tính vào doanh thu
        </p>
      )}
    </Card>
  )
}

/** Average revenue of each weekday; the strongest stands out. */
export function WeekdayChart({ finance }: { finance: FinanceReport }) {
  const rows = weekdayRows(finance.weekdays)
  if (rows.every((r) => r.revenue === 0 && r.orders === 0)) return <EmptyState title="Chưa có doanh thu trong khoảng này" />
  const data = rows.filter((r) => r.days > 0)
  return (
    <>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} barCategoryGap="16%" margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 6" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} />
          <YAxis axisLine={false} tickLine={false} width={48} tick={axisTick} tickFormatter={formatVNDShort} />
          <Tooltip {...tooltipStyle} cursor={{ fill: "rgb(201 123 74 / 0.08)" }} formatter={(v, _n, item) => [`${formatVND(Number(v))} · ${(item.payload as { orders: number }).orders} đơn`, "Trung bình mỗi ngày"]} />
          <Bar dataKey="average" radius={[6, 6, 2, 2]} maxBarSize={44}>
            {data.map((d) => <Cell key={d.label} fill={d.best ? "var(--color-terracotta)" : "var(--color-clay)"} fillOpacity={d.best ? 1 : 0.5} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      {data.some((d) => d.best) && (
        <p className="mt-2 text-xs text-text-secondary">
          Mạnh nhất: {data.filter((d) => d.best).map((d) => d.label).join(", ")} · Yếu nhất: {data.filter((d) => d.weakest).map((d) => d.label).join(", ")}
        </p>
      )}
    </>
  )
}

const TYPE_COLORS = ["var(--color-terracotta)", "var(--color-clay)", "#8a6a4f", "#c9b79c"]
const typeName = (t: string) => ORDER_TYPE_LABEL[t] ?? (t.trim() === "" ? "Chưa rõ loại" : t)

/** Revenue by order type as a donut, with each type's orders and share beside it. */
export function OrderTypeSales({ rows }: { rows: FinanceReport["orderTypes"] }) {
  const revenue = rows.reduce((s, r) => s + r.revenue, 0)
  const orders = rows.reduce((s, r) => s + r.orders, 0)
  if (orders === 0 && revenue === 0) return <EmptyState title="Chưa có đơn" />
  const data = rows.map((r, i) => ({ name: typeName(r.orderType), orders: r.orders, revenue: r.revenue, color: TYPE_COLORS[i % TYPE_COLORS.length] }))
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-44 w-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="revenue" nameKey="name" innerRadius="62%" outerRadius="100%" paddingAngle={data.length > 1 ? 2 : 0} stroke="none">
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
            <Tooltip {...tooltipStyle} formatter={(v, _n, item) => [`${formatVND(Number(v))} · ${(item.payload as { orders: number }).orders} đơn`, (item.payload as { name: string }).name]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-serif text-lg text-text-primary">{formatVNDShort(revenue)}</span>
          <span className="text-xs text-text-secondary">{orders} đơn</span>
        </div>
      </div>
      <ul className="w-full space-y-3 text-sm">
        {data.map((d) => (
          <li key={d.name} className="flex items-start gap-3">
            <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: d.color }} />
            <span className="flex-1">
              <span className="block text-text-primary">{d.name}</span>
              <span className="block text-text-secondary">{d.orders} đơn · {formatVND(d.revenue)}</span>
            </span>
            <span className="font-medium text-text-primary">{pctText(ratioPct(d.revenue, revenue))}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
