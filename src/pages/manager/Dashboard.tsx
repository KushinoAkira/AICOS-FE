import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid, LabelList } from "recharts"
import type { TooltipContentProps } from "recharts"
import { PageFrame } from "../../components/PageFrame"
import { StaffActionTile, StaffMetric, StaffPanel } from "../../components/staff/StaffChrome"
import { StatusPill } from "../../components/ui"
import { useQuery } from "@tanstack/react-query"
import { useAuth } from "../../context/AuthContext"
import { formatLongDate, formatVND, formatVNDShort, greetingFor } from "../../lib/format"
import { ORDER_STATUS_LABEL } from "../../lib/orderStateMachine"
import { addDays, attendanceApi, PAYMENT_METHOD_LABEL, reportApi, today as todayYmd, type BranchReport, type ChainReport } from "../../lib/api/manage"
import { ordersApi } from "../../lib/api/orders"
import { getActiveBranchId } from "../../lib/branch"
import { dayLabel, mondayOf } from "../../lib/dates"
import { staffApi } from "../../lib/api/staff"
import type { OrderStatus } from "../../lib/orderStateMachine"
import type { Page } from "../../App"

interface Props {
  navigate: (p: Page) => void
  /** "brand" = chain-wide view for the Brand Admin, "branch" = one branch for the Branch Manager. */
  scope?: "branch" | "brand"
}

function ic(d: string) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}

function RevenueTooltip({ active, payload, label }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const value = Number(payload[0]?.value ?? 0)
  return (
    <div className="rounded-[12px] border border-border bg-surface px-3.5 py-2.5 shadow-[0_12px_28px_-16px_rgb(61_40_23/0.55)]">
      <p className="text-xs font-medium text-text-secondary">{label}</p>
      <p className="mt-0.5 font-serif text-lg tabular-nums text-ink">{formatVND(value)}</p>
    </div>
  )
}

/** Orders the branch still has to make or hand over. */
const WAITING: OrderStatus[] = ["Pending", "Preparing", "Ready", "Scheduled", "PendingPayment"]

const weekdayLabel = (ymd: string) =>
  new Intl.DateTimeFormat("vi-VN", { weekday: "short" }).format(new Date(`${ymd}T00:00:00`)).replace("Thứ ", "T").replace("Chủ nhật", "CN")

/** The 7 days ending today, filled with zero where the report has no sales. */
function weekFrom(report: BranchReport | undefined, from: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i)
    const day = report?.days.find((d) => d.date.slice(0, 10) === date)
    return { date, label: weekdayLabel(date), revenue: day?.grossRevenue ?? 0, orders: day?.orders ?? 0 }
  })
}

function deltaText(now: number, before: number): string {
  if (!before) return now ? "Hôm qua chưa có doanh thu" : "Chưa có doanh thu"
  const d = Math.round(((now - before) / before) * 100)
  return `${d >= 0 ? "↑" : "↓"} ${Math.abs(d)}% so hôm qua`
}

export default function ManagerDashboard({ navigate, scope = "branch" }: Props) {
  const { user } = useAuth()
  const now = new Date()
  const brand = scope === "brand"
  const t = todayYmd()
  const from = addDays(t, -6)
  const branchId = getActiveBranchId() ?? undefined

  // Branch Manager: one branch, the server scopes it to the signed-in branch. Brand Admin: the whole chain.
  const branchWeek = useQuery({ queryKey: ["dash", "branch", branchId, from, t], queryFn: () => reportApi.branch({ from, to: t, branchId }), enabled: !brand })
  const chainWeek = useQuery({ queryKey: ["dash", "chain", from, t], queryFn: () => reportApi.chain({ from, to: t }), enabled: brand })
  const chainToday = useQuery({ queryKey: ["dash", "chain", t, t], queryFn: () => reportApi.chain({ from: t, to: t }), enabled: brand })
  const chainYesterday = useQuery({
    queryKey: ["dash", "chain", addDays(t, -1)],
    queryFn: () => reportApi.chain({ from: addDays(t, -1), to: addDays(t, -1) }),
    enabled: brand,
  })
  const orders = useQuery({ queryKey: ["dash", "orders"], queryFn: ordersApi.orders, refetchInterval: 30_000 })
  const menu = useQuery({ queryKey: ["dash", "menu", branchId], queryFn: () => ordersApi.takeawayMenu(branchId!), enabled: !brand && !!branchId })
  const best = useQuery({ queryKey: ["dash", "best", branchId], queryFn: () => ordersApi.recommendations(branchId!), enabled: !brand && !!branchId })
  const shifts = useQuery({ queryKey: ["dash", "shifts", t], queryFn: () => attendanceApi.report({ from: t, to: t }), enabled: !brand })

  // Friday to Sunday: remind the manager when next week's schedule is still empty.
  const weekday = now.getDay()
  const remindNextWeek = !brand && (weekday === 5 || weekday === 6 || weekday === 0)
  const nextMonday = addDays(mondayOf(t), 7)
  const nextWeekShifts = useQuery({ queryKey: ["dash", "next-week-shifts", branchId, nextMonday], queryFn: () => staffApi.shifts(nextMonday), enabled: remindNextWeek })
  const nextWeekPlanned = (nextWeekShifts.data ?? []).filter((x) => x.status !== "rejected" && x.status !== "declined" && x.status !== "requested").length
  const showScheduleReminder = remindNextWeek && nextWeekShifts.isSuccess && nextWeekPlanned === 0

  const days = weekFrom(branchWeek.data, from)
  const todayRow = days[6]
  const yesterdayRow = days[5]
  const chain: ChainReport | undefined = chainWeek.data
  const todayRevenue = brand ? (chainToday.data?.totals.grossRevenue ?? 0) : todayRow.revenue
  const todayOrders = brand ? (chainToday.data?.totals.orders ?? 0) : todayRow.orders
  const delta = deltaText(todayRevenue, brand ? (chainYesterday.data?.totals.grossRevenue ?? 0) : yesterdayRow.revenue)
  const reportLoading = brand ? chainWeek.isLoading || chainToday.isLoading : branchWeek.isLoading
  const reportFailed = brand ? chainWeek.isError : branchWeek.isError

  // Brand: one bar per branch over the week. Branch: one bar per day.
  const chartDays = brand
    ? (chain?.branches ?? []).map((b) => ({ date: b.branchId, label: b.branchName.replace(/^Chi nhánh\s*/i, ""), revenue: b.grossRevenue, orders: b.orders }))
    : days
  const weekTotal = brand ? (chain?.totals.grossRevenue ?? 0) : days.reduce((sum, d) => sum + d.revenue, 0)
  const max = Math.max(0, ...chartDays.map((d) => d.revenue))
  const todayKey = brand ? "" : todayRow.date

  const waitingOrders = (orders.data ?? [])
    .filter((o) => WAITING.includes(o.status))
    .sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc))
  const soldOut = (menu.data?.products ?? []).filter((p) => p.soldOut).map((p) => p.name)
  const names = new Map((menu.data?.products ?? []).map((p) => [p.id, p.name]))
  const topItems = (best.data?.bestSellers ?? [])
    .map((b) => ({ name: names.get(b.productId) ?? "", qty: b.quantity }))
    .filter((b) => b.name)
    .slice(0, 4)
  const todayShifts = Object.values(
    (shifts.data?.rows ?? []).reduce<Record<string, { name: string; time: string; staff: number }>>((acc, r) => {
      const key = `${r.shift.shiftName}|${r.shift.startTime}`
      acc[key] ??= { name: r.shift.shiftName, time: `${r.shift.startTime.slice(0, 5)} - ${r.shift.endTime.slice(0, 5)}`, staff: 0 }
      acc[key].staff++
      return acc
    }, {}),
  ).sort((a, b) => a.time.localeCompare(b.time))
  const paymentMethods = brand ? [] : (branchWeek.data?.paymentMethods ?? [])
  const firstName =
    user?.fullName?.split(/\s+/).filter((w) => w && !/^\d+$/.test(w)).slice(-1)[0] ?? user?.fullName ?? ""

  return (
    <PageFrame
      page={brand ? "brand-dashboard" : "manager-dashboard"}
      navigate={navigate}
      uc={brand ? "UC-11" : "UC-28"}
      bare
    >
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4 motion-safe:animate-[rise-in_0.55s_ease_both]">
        <div className="min-w-0">
          <p className="text-sm font-medium capitalize text-clay">
            {brand ? "Thương hiệu" : "Chi nhánh"} · {formatLongDate(now)}
          </p>
          <h1 className="mt-1.5 font-serif text-[2.35rem] font-normal leading-[1.08] tracking-[-0.02em] text-ink sm:text-[2.75rem]">
            {greetingFor(now)}
            {firstName ? (
              <>
                , <em className="not-italic text-terracotta sm:italic">{firstName}</em>
              </>
            ) : null}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {waitingOrders.length > 0 && (
            <StatusPill tone="pending">{waitingOrders.length} đơn đang chờ</StatusPill>
          )}
          {soldOut.length > 0 && (
            <StatusPill tone="danger">{soldOut.length} món hết</StatusPill>
          )}
        </div>
      </header>

      {showScheduleReminder && (
        <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-clay/30 bg-clay/10 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary">Tuần sau chưa có lịch làm việc</p>
            <p className="mt-0.5 text-sm text-text-secondary">
              Tuần {dayLabel(nextMonday)} - {dayLabel(addDays(nextMonday, 6))} chưa có ca nào. Hãy xếp lịch để nhân viên biết ca của mình.
            </p>
          </div>
          <button type="button" onClick={() => navigate("branch-schedule")} className="rounded-full bg-terracotta px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            Xếp lịch tuần sau
          </button>
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StaffMetric
          label="Doanh thu hôm nay"
          value={reportLoading ? "…" : reportFailed ? "—" : formatVND(todayRevenue)}
          hint={reportFailed ? "Không tải được báo cáo" : delta}
          emphasize
        />
        <StaffMetric label="Đơn hôm nay" value={reportLoading ? "…" : String(todayOrders)} hint={brand ? "toàn chuỗi" : "đơn đặt trong ngày"} />
        <StaffMetric label="Đơn đang chờ" value={orders.isLoading ? "…" : String(waitingOrders.length)} hint="cần xử lý ngay" />
        {brand ? (
          <StaffMetric label="Chi nhánh có doanh thu" value={String(chain?.branches.length ?? 0)} hint="trong 7 ngày" />
        ) : (
          <StaffMetric label="Món đang hết" value={String(soldOut.length)} hint={soldOut.length ? soldOut.join(", ") : "Đủ hàng"} />
        )}
      </div>

      {/* Quick actions as a strip — not a tall espresso column that steals focus from ops. */}
      <section className="mb-5" aria-label="Thao tác nhanh">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg text-text-primary">Thao tác nhanh</h2>
            <p className="mt-0.5 text-sm text-text-secondary">
              {brand ? "Điều hành chuỗi và vào quầy của chi nhánh đang chọn." : "Nhân sự trong ngày và vận hành quầy."}
            </p>
          </div>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {!brand && (
            <>
              <StaffActionTile
                primary
                label="Đơn hàng"
                hint="Theo dõi / hoàn tiền"
                icon={ic("M8 6h8M8 10h8M8 14h5M6 4h12v16H6z")}
                onClick={() => navigate("branch-orders")}
              />
              <StaffActionTile
                label="Nhân sự"
                hint="Tài khoản chi nhánh"
                icon={ic("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8")}
                onClick={() => navigate("manager-staff")}
              />
              <StaffActionTile
                label="Chấm công"
                hint="Duyệt giờ công"
                icon={ic("M12 8v4l3 3M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18")}
                onClick={() => navigate("branch-attendance")}
              />
              <StaffActionTile
                label="Chốt két"
                hint="Đối chiếu ca"
                icon={ic("M3 7h18v10H3zM3 11h18")}
                onClick={() => navigate("branch-cash-closings")}
              />
              <StaffActionTile
                label="Bàn và QR"
                hint="Sơ đồ bàn tại quầy"
                icon={ic("M4 6h16M4 12h16M4 18h16M9 6v12")}
                onClick={() => navigate("branch-tables")}
              />
              <StaffActionTile
                label="Sơ đồ tầng"
                hint="Bố trí khu vực"
                icon={ic("M3 6l7-3 7 3 4-2v14l-4 2-7-3-7 3z")}
                onClick={() => navigate("branch-floor-plan")}
              />
              <StaffActionTile
                label="Máy gọi món"
                hint="Khách tự gọi món"
                icon={ic("M7 3h10v18H7zM10 18h4")}
                onClick={() => navigate("kiosk")}
              />
              <StaffActionTile
                label="Hoàn tiền"
                hint="Đơn cần xử lý"
                icon={ic("M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5")}
                onClick={() => navigate("branch-refunds")}
              />
            </>
          )}
          {brand && (
            <>
              <StaffActionTile
                primary
                label="Chi nhánh"
                hint="Mở / tạm ngưng"
                icon={ic("M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6")}
                onClick={() => navigate("admin-branches")}
              />
              <StaffActionTile
                label="Thực đơn"
                hint="Thực đơn toàn chuỗi"
                icon={ic("M4 6h16M4 12h10M4 18h14")}
                onClick={() => navigate("manager-menu")}
              />
              <StaffActionTile
                label="Tài khoản"
                hint="Gán vai trò"
                icon={ic("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8")}
                onClick={() => navigate("admin-users")}
              />
              <StaffActionTile
                label="Đối soát"
                hint="Giao dịch cổng"
                icon={ic("M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2")}
                onClick={() => navigate("brand-reconciliation")}
              />
              <StaffActionTile
                label="Bàn và QR"
                hint="Chi nhánh đang xem"
                icon={ic("M4 6h16M4 12h16M4 18h16M9 6v12")}
                onClick={() => navigate("branch-tables")}
              />
              <StaffActionTile
                label="Sơ đồ tầng"
                hint="Tầng / khu vực bàn"
                icon={ic("M3 6l7-3 7 3 4-2v14l-4 2-7-3-7 3z")}
                onClick={() => navigate("branch-floor-plan")}
              />
              <StaffActionTile
                label="Máy gọi món"
                hint="Khách tự gọi món"
                icon={ic("M7 3h10v18H7zM10 18h4")}
                onClick={() => navigate("kiosk")}
              />
            </>
          )}
          <StaffActionTile
            label="Báo cáo"
            hint="Doanh thu & món"
            icon={ic("M4 19V5M4 19h16M8 17V9M12 17v-6M16 17V7")}
            onClick={() => navigate("manager-reports")}
          />
          <StaffActionTile
            label="Phản hồi"
            hint="Trả lời khách"
            icon={ic("M20 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z")}
            onClick={() => navigate("manager-feedback")}
          />
        </div>
      </section>

      {/* Ops first (orders + issues), chart beside — balanced heights, no empty left gutter. */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <StaffPanel title="Đơn đang chờ">
            {waitingOrders.length === 0 ? (
              <p className="text-sm text-text-secondary">{orders.isLoading ? "Đang tải…" : orders.isError ? "Không tải được đơn hàng." : "Không có đơn nào đang chờ."}</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {waitingOrders.slice(0, 6).map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium text-text-primary">#{o.code}</span>
                      <span className="mt-0.5 block text-text-secondary">
                        {o.channel === "dine-in" ? `Tại bàn${o.tableCode ? ` · Bàn ${o.tableCode}` : ""}` : "Mang đi"} · {formatVND(o.total)}
                      </span>
                    </span>
                    <StatusPill tone={o.status === "Preparing" || o.status === "Ready" ? "success" : "pending"}>{ORDER_STATUS_LABEL[o.status]}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </StaffPanel>

          <StaffPanel
            title={brand ? "Doanh thu theo chi nhánh" : "Thanh toán 7 ngày"}
          >
            {(brand ? (chain?.branches ?? []).length : paymentMethods.length) === 0 ? (
              <p className="text-sm text-text-secondary">{reportLoading ? "Đang tải…" : "Chưa có giao dịch trong 7 ngày."}</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {brand
                  ? (chain?.branches ?? []).map((b) => (
                      <li key={b.branchId} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                        <span className="font-medium text-text-primary">{b.branchName}</span>
                        <span className="text-right text-text-secondary tabular-nums">
                          {formatVND(b.grossRevenue)} · {b.orders} đơn · {b.revenueShare}%
                        </span>
                      </li>
                    ))
                  : paymentMethods.map((m) => (
                      <li key={m.method} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                        <span className="font-medium text-text-primary">{PAYMENT_METHOD_LABEL[m.method] ?? m.method}</span>
                        <span className="text-right text-text-secondary tabular-nums">
                          {formatVND(m.netRevenue)} · {m.orders} đơn
                        </span>
                      </li>
                    ))}
              </ul>
            )}
            {!brand && (
              <button type="button" onClick={() => navigate("branch-orders")} className="mt-3 text-sm font-medium text-clay hover:underline">
                Mở danh sách đơn →
              </button>
            )}
          </StaffPanel>
        </div>

        <StaffPanel
          tone="warm"
          title={brand ? "Doanh thu 7 ngày theo chi nhánh" : "Doanh thu 7 ngày"}
          action={<span className="font-serif text-xl text-terracotta tabular-nums">{formatVND(weekTotal)}</span>}
          className="min-h-0"
        >
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chartDays} barCategoryGap="18%" margin={{ top: 22, right: 8, left: 4, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 6" />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fontWeight: 500, fill: "var(--color-espresso)" }}
                dy={6}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={44}
                tick={{ fontSize: 11, fill: "var(--color-text-secondary)" }}
                tickFormatter={formatVNDShort}
              />
              <Tooltip
                cursor={{ fill: "rgb(201 123 74 / 0.08)" }}
                content={RevenueTooltip}
              />
              <Bar dataKey="revenue" radius={[8, 8, 2, 2]} maxBarSize={44}>
                <LabelList
                  dataKey="revenue"
                  position="top"
                  formatter={(v) => formatVNDShort(Number(v))}
                  style={{ fill: "var(--color-espresso)", fontSize: 11, fontWeight: 600 }}
                />
                {chartDays.map((d) => {
                  const isToday = d.date === todayKey
                  const isPeak = d.revenue === max
                  return (
                    <Cell
                      key={d.date}
                      fill={isToday || isPeak ? "var(--color-terracotta)" : "var(--color-espresso)"}
                      fillOpacity={isToday || isPeak ? 1 : 0.55}
                    />
                  )
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </StaffPanel>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <StaffPanel
          title="Món bán chạy"
          action={
            <button type="button" onClick={() => navigate("manager-reports")} className="text-sm font-medium text-clay hover:underline">
              Xem báo cáo →
            </button>
          }
        >
          {topItems.length === 0 && (
            <p className="text-sm text-text-secondary">{brand ? "Chọn một chi nhánh trong Báo cáo để xem món bán chạy." : best.isLoading ? "Đang tải…" : "Chưa có món bán chạy."}</p>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {topItems.map((item) => (
              <div key={item.name} className="rounded-[14px] border border-border/70 bg-bg-warm/50 px-3 py-3">
                <p className="text-sm font-medium text-text-primary">{item.name}</p>
                <p className="mt-1 text-xs text-text-secondary">{item.qty} đã bán</p>
              </div>
            ))}
          </div>
        </StaffPanel>

        <StaffPanel title="Ca hôm nay">
          {todayShifts.length === 0 && (
            <p className="text-sm text-text-secondary">{brand ? "Ca làm do từng quản lý chi nhánh xếp." : shifts.isLoading ? "Đang tải…" : "Hôm nay chưa xếp ca nào."}</p>
          )}
          <ul className="space-y-2.5">
            {todayShifts.map((s) => (
              <li key={s.name} className="flex items-center justify-between rounded-[12px] border border-border/60 bg-bg-warm/40 px-3 py-2.5 text-sm">
                <span>
                  <span className="font-medium text-text-primary">{s.name}</span>{" "}
                  <span className="text-text-secondary">{s.time}</span>
                </span>
                <span className="text-text-secondary">{s.staff} người</span>
              </li>
            ))}
          </ul>
        </StaffPanel>
      </div>
    </PageFrame>
  )
}
