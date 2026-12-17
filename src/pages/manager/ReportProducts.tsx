import { EmptyState } from "../../components/ui"
import type { ReportInsights } from "../../lib/api/manage"
import { formatVND } from "../../lib/format"
import { pctText, ratioPct } from "../../lib/financeMath"

const TOP_COUNT = 10
const SLOW_COUNT = 5

/** Best sellers ranked by cups with a bar, revenue and share; the slowest are only those not already in the ranking. */
export function TopProducts({ stats }: { stats: ReportInsights }) {
  const all = stats.products
  if (all.length === 0) return <EmptyState title="Chưa có món nào được bán" />
  const best = all.slice(0, TOP_COUNT)
  const rest = all.slice(TOP_COUNT)
  const slow = rest.length > 0 ? [...rest].reverse().slice(0, SLOW_COUNT) : []
  const maxQty = Math.max(1, ...best.map((p) => p.qty))
  const totalRevenue = all.reduce((n, p) => n + p.revenue, 0)
  const share = (revenue: number) => pctText(ratioPct(revenue, totalRevenue))
  return (
    <div className="space-y-6">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-wide text-text-secondary">
              <th className="w-10 pb-2 font-medium">#</th>
              <th className="pb-2 font-medium">Món</th>
              <th className="w-24 pb-2 text-right font-medium">Số ly</th>
              <th className="w-32 pb-2 text-right font-medium">Doanh thu</th>
              <th className="w-20 pb-2 text-right font-medium">Tỷ trọng</th>
            </tr>
          </thead>
          <tbody>
            {best.map((p, i) => (
              <tr key={p.productId} className="border-b border-border/60 last:border-0">
                <td className="py-2.5 text-text-secondary">{i + 1}</td>
                <td className="py-2.5 pr-4">
                  <span className="block text-text-primary">{p.name}</span>
                  <span className="mt-1.5 block h-1.5 rounded-full bg-bg-warm"><span className="block h-1.5 rounded-full bg-terracotta" style={{ width: `${Math.max(3, (p.qty / maxQty) * 100)}%` }} /></span>
                </td>
                <td className="py-2.5 text-right font-medium text-text-primary">{p.qty}</td>
                <td className="py-2.5 text-right text-text-primary">{formatVND(p.revenue)}</td>
                <td className="py-2.5 text-right text-text-secondary">{share(p.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {slow.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-text-secondary">Bán chậm nhất</h3>
          <ul className="divide-y divide-border/60 text-sm">
            {slow.map((p) => (
              <li key={p.productId} className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-primary">{p.name}</span>
                <span className="text-text-secondary">{p.qty} ly · {formatVND(p.revenue)} · {share(p.revenue)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
