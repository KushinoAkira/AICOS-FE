import { useMemo, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Button, Card, Checkbox, DataTable, EmptyState, Field, KpiCard, QueryBoundary, Select, type Column } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { branchesApi } from "../../lib/api/identity"
import { addDays, payrollApi, PAYMENT_METHOD_LABEL, reportApi, today, type BranchRevenue, type ChainReport, type DayRevenue, type HourCount, type MethodRevenue, type ReportInsights } from "../../lib/api/manage"
import { formatVND, formatVNDShort } from "../../lib/format"
import { openWindow, pctText, ratioPct, weekdayRows } from "../../lib/financeMath"
import { ORDER_TYPE_LABEL, OrderTypeSales, RevenueBreakdown, WeekdayChart } from "./ReportFinance"
import { bucketDays, changeText, pctChange, previousRange, type Granularity } from "../../lib/reportMath"
import { downloadXlsx, type Cell as XCell, type Sheet } from "../../lib/xlsx"

const PRESETS = [
  { label: "Hôm nay", days: 1 },
  { label: "7 ngày", days: 7 },
  { label: "30 ngày", days: 30 },
  { label: "90 ngày", days: 90 },
]
const GRANULARITY: { value: Granularity; label: string }[] = [{ value: "day", label: "Theo ngày" }, { value: "week", label: "Theo tuần" }, { value: "month", label: "Theo tháng" }]

const tooltipStyle = {
  contentStyle: { borderRadius: 12, border: "1px solid var(--color-border)", background: "var(--color-surface)", boxShadow: "0 12px 28px -16px rgb(61 40 23 / 0.55)" },
  labelStyle: { color: "var(--color-text-secondary)", fontSize: 12 },
  itemStyle: { color: "var(--color-ink)", fontWeight: 600 },
}
const axisTick = { fontSize: 11, fill: "var(--color-text-secondary)" }

/** Change against the previous period, shown under a figure ("+12% so với kỳ trước"). */
function vsPrevious(cur: number, prev: number | undefined, lowerIsBetter = false) {
  if (prev === undefined) return undefined
  const p = pctChange(cur, prev)
  const text = `${changeText(cur, prev)} so với kỳ trước`
  const tone = p === null || p === 0 ? "neutral" : (p > 0) === lowerIsBetter ? "danger" : "neutral"
  return { text, tone: tone as "neutral" | "danger" }
}

function Share({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2 w-20 rounded-full bg-bg-warm"><span className="block h-2 rounded-full bg-terracotta" style={{ width: `${Math.min(100, value)}%` }} /></span>
      <span className="w-12 text-right">{String(value).replace(".", ",")}%</span>
    </span>
  )
}

function Methods({ rows }: { rows: MethodRevenue[] }) {
  const columns: Column<MethodRevenue>[] = [
    { key: "m", header: "Hình thức", render: (m) => PAYMENT_METHOD_LABEL[m.method] ?? m.method },
    { key: "o", header: "Đơn", sort: (m) => m.orders, render: (m) => m.orders },
    { key: "g", header: "Doanh thu", sort: (m) => m.grossRevenue, render: (m) => formatVND(m.grossRevenue) },
    { key: "s", header: "Tỷ trọng", sort: (m) => m.share, render: (m) => <Share value={m.share} /> },
  ]
  return <DataTable rows={rows} rowKey={(m) => m.method} columns={columns} emptyTitle="Chưa có thanh toán" />
}

/** Orders per hour of the day as columns; the three busiest hours stand out. */
function PeakHours({ rows, peak, open }: { rows: HourCount[]; peak: HourCount[]; open?: { from: number; to: number } | null }) {
  const inside = (h: HourCount) => !open || (h.hour >= open.from && h.hour <= open.to)
  const shown = rows.filter(inside)
  const shownPeak = peak.filter(inside)
  const active = shown.filter((h) => h.orders > 0)
  if (active.length === 0) return <EmptyState title="Chưa có đơn" />
  const first = open ? open.from : Math.max(0, Math.min(...active.map((h) => h.hour)) - 1)
  const last = open ? open.to : Math.min(23, Math.max(...active.map((h) => h.hour)) + 1)
  const data = shown.filter((h) => h.hour >= first && h.hour <= last).map((h) => ({ label: `${String(h.hour).padStart(2, "0")}h`, orders: h.orders, peak: shownPeak.some((p) => p.hour === h.hour) }))
  return (
    <>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} barCategoryGap="14%" margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 6" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} />
          <YAxis axisLine={false} tickLine={false} width={28} allowDecimals={false} tick={axisTick} />
          <Tooltip {...tooltipStyle} cursor={{ fill: "rgb(201 123 74 / 0.08)" }} formatter={(v) => [`${v} đơn`, "Số đơn"]} />
          <Bar dataKey="orders" radius={[6, 6, 2, 2]}>
            {data.map((d) => <Cell key={d.label} fill={d.peak ? "var(--color-terracotta)" : "var(--color-clay)"} fillOpacity={d.peak ? 1 : 0.45} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="mt-2 text-xs text-text-secondary">Giờ cao điểm: {shownPeak.map((p) => `${String(p.hour).padStart(2, "0")}:00 (${p.orders} đơn)`).join(" · ")}</p>
    </>
  )
}

/** Revenue of each day, week or month; the previous period is drawn beside it when compared. */
function RevenueTrend({ days, previousDays, from, to, granularity }: { days: DayRevenue[]; previousDays?: DayRevenue[]; from: string; to: string; granularity: Granularity }) {
  const cur = bucketDays(days, from, to, granularity)
  const range = previousDays ? previousRange(from, to) : undefined
  const prev = previousDays && range ? bucketDays(previousDays, range.from, range.to, granularity) : undefined
  const data = cur.map((b, i) => ({ label: b.label, "Kỳ này": b.revenue, orders: b.orders, ...(prev ? { "Kỳ trước": prev[i]?.revenue ?? 0 } : {}) }))
  if (data.every((d) => d["Kỳ này"] === 0 && (!prev || d["Kỳ trước"] === 0))) return <EmptyState title="Chưa có doanh thu trong khoảng này" />
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data} barCategoryGap="16%" margin={{ top: 12, right: 8, left: 4, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 6" />
        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} interval="preserveStartEnd" />
        <YAxis axisLine={false} tickLine={false} width={48} tick={axisTick} tickFormatter={formatVNDShort} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "rgb(201 123 74 / 0.08)" }} formatter={(v) => formatVND(Number(v))} />
        {prev && <Legend />}
        <Bar dataKey="Kỳ này" fill="var(--color-terracotta)" radius={[6, 6, 2, 2]} maxBarSize={prev ? 24 : 40} />
        {prev && <Bar dataKey="Kỳ trước" fill="var(--color-clay)" fillOpacity={0.5} radius={[6, 6, 2, 2]} maxBarSize={24} />}
      </BarChart>
    </ResponsiveContainer>
  )
}

function BranchChart({ rows }: { rows: BranchRevenue[] }) {
  if (rows.length === 0) return <EmptyState title="Chưa có dữ liệu trong khoảng này" />
  const data = rows.map((b) => ({ name: b.branchName.replace(/^Chi nhánh\s*/i, ""), revenue: b.grossRevenue }))
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} barCategoryGap="18%" margin={{ top: 12, right: 8, left: 4, bottom: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 6" />
        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={axisTick} />
        <YAxis axisLine={false} tickLine={false} width={48} tick={axisTick} tickFormatter={formatVNDShort} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "rgb(201 123 74 / 0.08)" }} formatter={(v) => [formatVND(Number(v)), "Doanh thu"]} />
        <Bar dataKey="revenue" fill="var(--color-terracotta)" radius={[6, 6, 2, 2]} maxBarSize={48} />
      </BarChart>
    </ResponsiveContainer>
  )
}

function OrderTypes({ rows }: { rows: { orderType: string; orders: number }[] }) {
  const total = rows.reduce((s, r) => s + r.orders, 0)
  if (total === 0) return <EmptyState title="Chưa có đơn" />
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.orderType} className="flex items-center justify-between gap-3">
          <span className="text-text-primary">{ORDER_TYPE_LABEL[r.orderType] ?? r.orderType}</span>
          <span className="flex items-center gap-3 text-text-secondary">{r.orders} đơn <Share value={Math.round((r.orders / total) * 1000) / 10} /></span>
        </li>
      ))}
    </ul>
  )
}

function TopProducts({ stats }: { stats: ReportInsights }) {
  const best = stats.products.slice(0, 8)
  const slow = stats.products.length > 8 ? [...stats.products].reverse().slice(0, 5) : []
  if (best.length === 0) return <EmptyState title="Chưa có món nào được bán" />
  return (
    <div className="space-y-5">
      <ol className="space-y-2 text-sm">
        {best.map((p, i) => (
          <li key={`${p.name}-${i}`} className="flex justify-between gap-3"><span className="text-text-primary">{i + 1}. {p.name}</span><span className="text-text-secondary">{p.qty} ly · {formatVND(p.revenue)}</span></li>
        ))}
      </ol>
      {slow.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-text-secondary">Bán chậm nhất</h3>
          <ul className="space-y-2 text-sm">
            {slow.map((p, i) => <li key={`${p.name}-${i}`} className="flex justify-between gap-3"><span className="text-text-primary">{p.name}</span><span className="text-text-secondary">{p.qty} ly · {formatVND(p.revenue)}</span></li>)}
          </ul>
        </div>
      )}
    </div>
  )
}

function Categories({ stats }: { stats: ReportInsights }) {
  const columns: Column<ReportInsights["categories"][number]>[] = [
    { key: "c", header: "Danh mục", sort: (c) => c.category, render: (c) => c.category },
    { key: "q", header: "Số ly", sort: (c) => c.qty, render: (c) => c.qty },
    { key: "r", header: "Doanh thu", sort: (c) => c.revenue, render: (c) => formatVND(c.revenue) },
    { key: "s", header: "Tỷ trọng", sort: (c) => c.share, render: (c) => <Share value={c.share} /> },
  ]
  return <DataTable rows={stats.categories} rowKey={(c) => c.category} columns={columns} emptyTitle="Chưa có món nào được bán" />
}

function DiscountAndCancel({ stats }: { stats: ReportInsights }) {
  const { discount, cancelled } = stats
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="mb-4 font-serif text-lg text-text-primary">Giảm giá và khuyến mãi</h2>
        {discount.orders === 0 ? <EmptyState title="Không có đơn nào dùng mã giảm giá" /> : (
          <>
            <p className="mb-3 text-sm text-text-secondary">{discount.orders} đơn dùng mã · tổng giảm <span className="font-medium text-text-primary">{formatVND(discount.amount)}</span></p>
            <ul className="space-y-2 text-sm">
              {discount.byCode.map((c) => <li key={c.code} className="flex justify-between gap-3"><span className="text-text-primary">{c.code}</span><span className="text-text-secondary">{c.orders} đơn · {formatVND(c.amount)}</span></li>)}
            </ul>
          </>
        )}
      </Card>
      <Card>
        <h2 className="mb-4 font-serif text-lg text-text-primary">Đơn hủy</h2>
        {cancelled.orders === 0 ? <EmptyState title="Không có đơn hủy trong khoảng này" /> : (
          <>
            <p className="mb-3 text-sm text-text-secondary">{cancelled.orders} đơn hủy ({String(cancelled.rate).replace(".", ",")}% tổng số đơn) · giá trị <span className="font-medium text-text-primary">{formatVND(cancelled.value)}</span></p>
            <ul className="space-y-2 text-sm">
              {cancelled.byReason.slice(0, 6).map((r) => <li key={r.reason} className="flex justify-between gap-3"><span className="text-text-primary">{r.reason}</span><span className="text-text-secondary">{r.orders} đơn</span></li>)}
            </ul>
          </>
        )}
      </Card>
    </div>
  )
}

/** UC-23/UC-36: the Brand Admin sees the whole chain and can open one branch; a Branch Manager sees their own branch. */
export default function ManagerReports({ navigate }: { navigate: (p: Page) => void }) {
  const { role } = useAuth()
  const brand = role === "brandAdmin"
  const { showToast } = useToast()
  const [to, setTo] = useState(today())
  const [from, setFrom] = useState(addDays(today(), -6))
  const [branchId, setBranchId] = useState("")
  const [granularity, setGranularity] = useState<Granularity>("day")
  const [compare, setCompare] = useState(true)
  const prevRange = useMemo(() => previousRange(from, to), [from, to])
  const branches = useQuery({ queryKey: ["branches", "active"], queryFn: branchesApi.listActive, retry: false })
  const showChain = brand && !branchId

  const chain = useQuery({ queryKey: ["reports", "chain", from, to], queryFn: () => reportApi.chain({ from, to }), enabled: showChain })
  const chainPrev = useQuery({ queryKey: ["reports", "chain", prevRange.from, prevRange.to], queryFn: () => reportApi.chain(prevRange), enabled: showChain && compare })
  const branch = useQuery({ queryKey: ["reports", "branch", from, to, branchId], queryFn: () => reportApi.branch({ from, to, branchId: branchId || undefined }), enabled: !showChain })
  const branchPrev = useQuery({ queryKey: ["reports", "branch", prevRange.from, prevRange.to, branchId], queryFn: () => reportApi.branch({ ...prevRange, branchId: branchId || undefined }), enabled: !showChain && compare })

  const hoursBranch = branchId || branch.data?.branchId
  const openHours = useMemo(() => {
    const list = branches.data ?? []
    return openWindow(showChain ? list : list.filter((b) => b.id === hoursBranch))
  }, [branches.data, showChain, hoursBranch])

  const insights = useQuery({ queryKey: ["reports", "insights", from, to, branchId], queryFn: () => reportApi.insights({ from, to, branchId: branchId || undefined }) })
  const stats = insights.data
  const finance = useQuery({ queryKey: ["reports", "finance", from, to, branchId], queryFn: () => reportApi.finance({ from, to, branchId: branchId || undefined }) })
  const fin = finance.data ?? undefined

  const chainMethods = useQuery({ queryKey: ["reports", "methods", from, to], queryFn: () => reportApi.paymentMethods({ from, to }), enabled: showChain })
  const chainHours = useQuery({ queryKey: ["reports", "hours", from, to], queryFn: () => reportApi.peakHours({ from, to }), enabled: showChain })

  /** Staff cost from the payroll of the same days, per branch (a manager has just their own). */
  const laborBranches = brand ? (branchId ? [branchId] : (branches.data ?? []).map((b) => b.id)) : [""]
  const labor = useQuery({
    queryKey: ["reports", "labor", from, to, laborBranches.join(",")],
    enabled: !brand || laborBranches.length > 0,
    queryFn: async () => {
      const rows = await Promise.all(laborBranches.map(async (id) => {
        try {
          const r = await payrollApi.summary({ from, to, branchId: id || undefined })
          return { id, configured: r.rules.isConfigured, cost: r.totals.totalIncome ?? r.totals.totalPay }
        } catch {
          return { id, configured: false, cost: 0 }
        }
      }))
      const configured = rows.filter((r) => r.configured)
      return { total: configured.reduce((s, r) => s + r.cost, 0), available: configured.length > 0, byBranch: new Map(rows.map((r) => [r.id, r.configured ? r.cost : null] as const)) }
    },
  })
  const laborCost = labor.data?.available ? labor.data.total : null

  const totals = showChain ? chain.data?.totals : branch.data?.totals
  const prevTotals = compare ? (showChain ? chainPrev.data?.totals : branchPrev.data?.totals) : undefined
  const scopeName = showChain ? "Toàn chuỗi" : (branch.data?.branchName ?? "")

  const exportCsv = useMutation({
    mutationFn: () => (showChain ? reportApi.exportChain({ from, to }) : reportApi.exportBranch({ from, to, branchId: branchId || undefined })),
    onError: (e) => showToast(e.message, "error"),
  })

  function exportExcel() {
    const sheets: Sheet[] = []
    const head: XCell[][] = [["Báo cáo doanh thu"], ["Phạm vi", scopeName], ["Từ ngày", from], ["Đến ngày", to], []]
    const t = totals
    sheets.push({
      name: "Tổng quan",
      rows: [
        ...head,
        ["Chỉ số", "Kỳ này", ...(prevTotals ? ["Kỳ trước", "Thay đổi"] : [])],
        ...([
          ["Doanh thu", t?.grossRevenue ?? 0, prevTotals?.grossRevenue],
          ["Số đơn", t?.orders ?? 0, prevTotals?.orders],
          ["Đơn đã thanh toán", t?.paidOrders ?? 0, prevTotals?.paidOrders],
          ["Giá trị đơn trung bình", t?.averageOrderValue ?? 0, prevTotals?.averageOrderValue],
        ] as [string, number, number | undefined][]).map(([label, cur, prev]): XCell[] => [label, cur, ...(prev !== undefined ? [prev, changeText(cur, prev)] : [])]),
        ...(stats ? [["Đơn hủy", stats.cancelled.orders], ["Tỷ lệ hủy (%)", stats.cancelled.rate], ["Tổng giảm giá", stats.discount.amount]] as XCell[][] : []),
      ],
    })
    if (showChain && chain.data) {
      sheets.push({ name: "Theo chi nhánh", rows: [["Chi nhánh", "Đơn", "Đơn đã trả", "Doanh thu", "TB/đơn", "Tỷ trọng (%)"], ...chain.data.branches.map((b): XCell[] => [b.branchName, b.orders, b.paidOrders, b.grossRevenue, b.averageOrderValue, b.revenueShare])] })
      sheets.push({ name: "Theo ngày", rows: [["Ngày", "Số đơn", "Doanh thu"], ...(chain.data.days ?? []).map((d): XCell[] => [d.date, d.orders, d.grossRevenue])] })
    }
    if (!showChain && branch.data) {
      const r = branch.data
      sheets.push({ name: "Theo ngày", rows: [["Ngày", "Số đơn", "Doanh thu"], ...r.days.map((d): XCell[] => [d.date, d.orders, d.grossRevenue])] })
      sheets.push({ name: "Thanh toán", rows: [["Hình thức", "Đơn", "Doanh thu", "Tỷ trọng (%)"], ...r.paymentMethods.map((m): XCell[] => [PAYMENT_METHOD_LABEL[m.method] ?? m.method, m.orders, m.grossRevenue, m.share])] })
      sheets.push({ name: "Giờ cao điểm", rows: [["Giờ", "Số đơn"], ...r.hours.map((h): XCell[] => [`${String(h.hour).padStart(2, "0")}:00`, h.orders])] })
      sheets.push({ name: "Loại đơn", rows: [["Loại đơn", "Số đơn"], ...r.orderTypes.map((o): XCell[] => [ORDER_TYPE_LABEL[o.orderType] ?? o.orderType, o.orders])] })
    }
    if (fin) {
      const b = fin.breakdown
      sheets.push({
        name: "Cơ cấu doanh thu",
        rows: [
          ...head,
          ["Doanh thu trước giảm giá", b.listRevenue],
          ["Giảm giá", b.discount],
          ["Doanh thu thực thu", b.netRevenue],
          ["Đơn đã thu tiền rồi hủy (số đơn)", fin.paidThenCancelled.orders],
          ["Đơn đã thu tiền rồi hủy (số tiền, không tính vào doanh thu)", fin.paidThenCancelled.amount],
          ...(laborCost !== null ? [["Chi phí nhân sự", laborCost], ["Chi phí nhân sự / doanh thu (%)", ratioPct(laborCost, b.netRevenue) ?? ""]] as XCell[][] : []),
        ],
      })
      sheets.push({ name: "Theo thứ", rows: [["Thứ", "Số ngày", "Số đơn", "Doanh thu", "Trung bình mỗi ngày"], ...weekdayRows(fin.weekdays).map((w): XCell[] => [w.label, w.days, w.orders, w.revenue, w.average])] })
      sheets.push({ name: "Loại đơn (doanh thu)", rows: [["Loại đơn", "Số đơn", "Doanh thu"], ...fin.orderTypes.map((o): XCell[] => [ORDER_TYPE_LABEL[o.orderType] ?? o.orderType, o.orders, o.revenue])] })
    }
    if (showChain && chainMethods.data) {
      sheets.push({ name: "Thanh toán", rows: [["Hình thức", "Đơn", "Doanh thu", "Tỷ trọng (%)"], ...chainMethods.data.map((m): XCell[] => [PAYMENT_METHOD_LABEL[m.method] ?? m.method, m.orders, m.grossRevenue, m.share])] })
    }
    if (stats) {
      sheets.push({ name: "Món bán", rows: [["Món", "Danh mục", "Số ly", "Doanh thu"], ...stats.products.map((p): XCell[] => [p.name, p.category, p.qty, p.revenue])] })
      sheets.push({ name: "Danh mục", rows: [["Danh mục", "Số ly", "Doanh thu", "Tỷ trọng (%)"], ...stats.categories.map((c): XCell[] => [c.category, c.qty, c.revenue, c.share])] })
      sheets.push({ name: "Giảm giá", rows: [["Mã", "Số đơn", "Tiền giảm"], ...stats.discount.byCode.map((c): XCell[] => [c.code, c.orders, c.amount])] })
      sheets.push({ name: "Đơn hủy", rows: [["Lý do", "Số đơn"], ...stats.cancelled.byReason.map((r): XCell[] => [r.reason, r.orders])] })
    }
    downloadXlsx(sheets, `bao-cao-doanh-thu-${from}-${to}.xlsx`)
  }

  const chainColumns: Column<BranchRevenue>[] = [
    { key: "b", header: "Chi nhánh", sort: (b) => b.branchName, render: (b) => <button onClick={() => setBranchId(b.branchId)} className="font-medium text-clay hover:underline">{b.branchName}</button> },
    { key: "o", header: "Đơn", sort: (b) => b.orders, render: (b) => b.orders },
    { key: "g", header: "Doanh thu", sort: (b) => b.grossRevenue, render: (b) => formatVND(b.grossRevenue) },
    { key: "a", header: "TB/đơn", sort: (b) => b.averageOrderValue, render: (b) => formatVND(b.averageOrderValue) },
    { key: "s", header: "Tỷ trọng", sort: (b) => b.revenueShare, render: (b) => <Share value={b.revenueShare} /> },
    ...(labor.data?.available
      ? [{ key: "l", header: "Nhân sự / doanh thu", sort: (b: BranchRevenue) => ratioPct(labor.data?.byBranch.get(b.branchId) ?? 0, b.grossRevenue) ?? -1, render: (b: BranchRevenue) => { const c = labor.data?.byBranch.get(b.branchId); return c === null || c === undefined ? "—" : pctText(ratioPct(c, b.grossRevenue)) } }]
      : []),
    ...(compare && chainPrev.data
      ? [{ key: "c", header: "So kỳ trước", sort: (b: BranchRevenue) => pctChange(b.grossRevenue, chainPrev.data.branches.find((x) => x.branchId === b.branchId)?.grossRevenue ?? 0) ?? 9999, render: (b: BranchRevenue) => changeText(b.grossRevenue, chainPrev.data.branches.find((x) => x.branchId === b.branchId)?.grossRevenue ?? 0) }]
      : []),
  ]

  const revenueVs = vsPrevious(totals?.grossRevenue ?? 0, prevTotals?.grossRevenue)
  const ordersVs = vsPrevious(totals?.orders ?? 0, prevTotals?.orders)
  const aovVs = vsPrevious(totals?.averageOrderValue ?? 0, prevTotals?.averageOrderValue)
  const cupsPerOrder = stats && (totals?.orders ?? 0) > 0 ? Math.round((stats.products.reduce((n, p) => n + p.qty, 0) / (totals?.orders ?? 1)) * 10) / 10 : null
  const cancelHint = stats ? `${String(stats.cancelled.rate).replace(".", ",")}% tổng số đơn` : undefined

  return (
    <PageFrame
      page="manager-reports"
      navigate={navigate}
      uc={brand ? "UC-23" : "UC-36"}
      eyebrow="Theo dõi"
      title="Báo cáo"
      action={
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" loading={exportCsv.isPending} onClick={() => exportCsv.mutate()}>Xuất Excel</Button>
          <Button variant="secondary" disabled={!totals} onClick={exportExcel}>Xuất Excel</Button>
          <Button variant="secondary" onClick={() => window.print()}>In / Lưu PDF</Button>
        </div>
      }
    >
      <style>{`@media print { nav, aside, header { display: none !important; } }`}</style>
      <div className="mb-6 flex flex-wrap items-end gap-3 print:hidden">
        <div className="w-40"><Field label="Từ ngày" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="w-40"><Field label="Đến ngày" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        {PRESETS.map((p) => <Button key={p.days} variant="secondary" className="min-h-11" onClick={() => { const end = today(); setTo(end); setFrom(addDays(end, -(p.days - 1))) }}>{p.label}</Button>)}
        <Button variant="secondary" className="min-h-11" onClick={() => { const end = today(); setTo(end); setFrom(`${end.slice(0, 8)}01`) }}>Tháng này</Button>
        {brand && (
          <Select
            label="Chi nhánh"
            value={branchId}
            onChange={setBranchId}
            placeholder="Toàn chuỗi"
            options={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
          />
        )}
        <label className="flex items-center gap-2 pb-3 text-sm text-text-primary"><Checkbox checked={compare} onChange={setCompare} /> So với kỳ trước</label>
      </div>
      <p className="mb-4 hidden text-sm text-text-secondary print:block">{scopeName} · {from} đến {to}</p>

      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Doanh thu" value={formatVND(totals?.grossRevenue ?? 0)} hint={revenueVs?.text ?? `${totals?.paidOrders ?? 0} đơn đã trả`} tone={revenueVs?.tone} />
        <KpiCard label="Số đơn" value={String(totals?.orders ?? 0)} hint={ordersVs?.text ?? `${totals?.paidOrders ?? 0} đơn đã trả`} tone={ordersVs?.tone} />
        <KpiCard label="Giá trị đơn TB" value={formatVND(totals?.averageOrderValue ?? 0)} hint={aovVs?.text} tone={aovVs?.tone} />
        <KpiCard label="Đơn hủy" value={stats ? String(stats.cancelled.orders) : "…"} hint={cancelHint} tone={stats && stats.cancelled.rate >= 10 ? "warn" : "neutral"} />
        <KpiCard label="Giảm giá" value={stats ? formatVND(stats.discount.amount) : "…"} hint={stats ? `${stats.discount.orders} đơn dùng mã` : undefined} />
        <KpiCard label="Số ly mỗi đơn" value={cupsPerOrder === null ? "…" : String(cupsPerOrder).replace(".", ",")} />
        {laborCost !== null && <KpiCard label="Chi phí nhân sự" value={formatVND(laborCost)} hint={`${pctText(ratioPct(laborCost, totals?.grossRevenue ?? 0))} doanh thu`} tone={(ratioPct(laborCost, totals?.grossRevenue ?? 0) ?? 0) >= 35 ? "warn" : "neutral"} />}
      </div>

      {fin && (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <RevenueBreakdown finance={fin} laborCost={laborCost} />
          <Card><h2 className="mb-4 font-serif text-lg text-text-primary">Doanh thu theo thứ trong tuần</h2><WeekdayChart finance={fin} /></Card>
        </div>
      )}

      {showChain ? (
        <QueryBoundary query={chain}>
          {(r: ChainReport) => (
            <div className="space-y-6">
              <Card>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-lg text-text-primary">Doanh thu {GRANULARITY.find((g) => g.value === granularity)?.label.toLowerCase()}</h2>
                  <div className="flex gap-2 print:hidden">
                    {GRANULARITY.map((g) => <Button key={g.value} variant={granularity === g.value ? "primary" : "secondary"} className="!px-3 !py-1.5" onClick={() => setGranularity(g.value)}>{g.label.replace("Theo ", "")}</Button>)}
                  </div>
                </div>
                <RevenueTrend days={r.days ?? []} previousDays={compare ? chainPrev.data?.days : undefined} from={from} to={to} granularity={granularity} />
              </Card>
              <Card><h2 className="mb-3 font-serif text-lg text-text-primary">Doanh thu theo chi nhánh</h2><BranchChart rows={r.branches} /></Card>
              <DataTable rows={r.branches} rowKey={(b) => b.branchId} columns={chainColumns} emptyTitle="Chưa có dữ liệu trong khoảng này" />
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="lg:col-span-2"><h2 className="mb-3 font-serif text-lg text-text-primary">Hình thức thanh toán</h2><Methods rows={chainMethods.data ?? []} /></div>
                <Card><h2 className="mb-4 font-serif text-lg text-text-primary">Giờ cao điểm</h2>{chainHours.data ? <PeakHours rows={chainHours.data} peak={[...chainHours.data].filter((h) => h.orders > 0).sort((a, b) => b.orders - a.orders || a.hour - b.hour).slice(0, 3)} open={openHours} /> : <EmptyState title="Chưa có đơn" />}</Card>
                {fin && <Card><h2 className="mb-4 font-serif text-lg text-text-primary">Loại đơn</h2><OrderTypeSales rows={fin.orderTypes} /></Card>}
              </div>
              <p className="text-xs text-text-secondary">Bấm tên chi nhánh để xem biểu đồ theo ngày, giờ cao điểm và hình thức thanh toán của chi nhánh đó.</p>
            </div>
          )}
        </QueryBoundary>
      ) : (
        <QueryBoundary query={branch}>
          {(r) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="lg:col-span-2">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-lg text-text-primary">Doanh thu {GRANULARITY.find((g) => g.value === granularity)?.label.toLowerCase()}</h2>
                  <div className="flex gap-2 print:hidden">
                    {GRANULARITY.map((g) => <Button key={g.value} variant={granularity === g.value ? "primary" : "secondary"} className="!px-3 !py-1.5" onClick={() => setGranularity(g.value)}>{g.label.replace("Theo ", "")}</Button>)}
                  </div>
                </div>
                <RevenueTrend days={r.days} previousDays={compare ? branchPrev.data?.days : undefined} from={from} to={to} granularity={granularity} />
              </Card>
              <div className="lg:col-span-2"><h2 className="mb-3 font-serif text-lg text-text-primary">Hình thức thanh toán</h2><Methods rows={r.paymentMethods} /></div>
              <Card><h2 className="mb-4 font-serif text-lg text-text-primary">Giờ cao điểm</h2><PeakHours rows={r.hours} peak={r.peakHours} open={openHours} /></Card>
              <Card><h2 className="mb-4 font-serif text-lg text-text-primary">Loại đơn</h2>{fin ? <OrderTypeSales rows={fin.orderTypes} /> : <OrderTypes rows={r.orderTypes} />}</Card>
            </div>
          )}
        </QueryBoundary>
      )}

      <div className="mt-6 space-y-6">
        <QueryBoundary query={insights}>
          {() => stats && (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                <Card><h2 className="mb-4 font-serif text-lg text-text-primary">Món bán chạy</h2><TopProducts stats={stats} /></Card>
                <div><h2 className="mb-3 font-serif text-lg text-text-primary">Doanh thu theo danh mục</h2><Categories stats={stats} /></div>
              </div>
              <DiscountAndCancel stats={stats} />
            </>
          )}
        </QueryBoundary>
      </div>
    </PageFrame>
  )
}
