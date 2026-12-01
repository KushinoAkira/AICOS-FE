import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid, LabelList } from "recharts"
import type { TooltipContentProps } from "recharts"
import { PageFrame } from "../../components/PageFrame"
import { StaffActionTile, StaffMetric, StaffPanel } from "../../components/staff/StaffChrome"
import { StatusPill } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { formatLongDate, formatVND, formatVNDShort, greetingFor } from "../../lib/format"
import { ORDER_STATUS_LABEL } from "../../lib/orderStateMachine"
import { ISSUE_TRANSACTIONS, SOLD_OUT_ITEMS, TODAY_SHIFTS, TOP_ITEMS, WAITING_ORDERS, lastSevenDays } from "../../lib/mockData/dashboard"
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

export default function ManagerDashboard({ navigate, scope = "branch" }: Props) {
  const { user } = useAuth()
  const now = new Date()
  const days = lastSevenDays(now)
  const today = days[days.length - 1]
  const yesterday = days[days.length - 2]
  const delta = Math.round(((today.revenue - yesterday.revenue) / yesterday.revenue) * 100)
  const brand = scope === "brand"
  const multiplier = brand ? 2 : 1
  const chartDays = days.map((d) => ({ ...d, revenue: d.revenue * multiplier }))
  const weekTotal = chartDays.reduce((sum, d) => sum + d.revenue, 0)
  const max = Math.max(...chartDays.map((d) => d.revenue))
  const todayKey = chartDays[chartDays.length - 1]?.date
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
          <p className="mt-2 max-w-xl text-base leading-relaxed text-text-secondary">
            {brand
              ? "Tổng quan toàn chuỗi — doanh thu, đơn và điểm nóng cần xử lý."
              : "Hoạt động chi nhánh hôm nay — theo dõi ca, đơn chờ và chốt số liệu."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {WAITING_ORDERS.length > 0 && (
            <StatusPill tone="pending">{WAITING_ORDERS.length} đơn đang chờ</StatusPill>
          )}
          {SOLD_OUT_ITEMS.length > 0 && (
            <StatusPill tone="danger">{SOLD_OUT_ITEMS.length} món hết</StatusPill>
          )}
        </div>
      </header>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StaffMetric
          label="Doanh thu hôm nay"
          value={formatVND(today.revenue * multiplier)}
          hint={`${delta >= 0 ? "↑" : "↓"} ${Math.abs(delta)}% so hôm qua`}
          emphasize
        />
        <StaffMetric label="Đơn hoàn tất" value={String(today.orders * multiplier)} hint="đơn trong ngày" />
        <StaffMetric label="Đơn đang chờ" value={String(WAITING_ORDERS.length)} hint="cần xử lý ngay" />
        <StaffMetric
          label="Món đang hết"
          value={String(SOLD_OUT_ITEMS.length)}
          hint={SOLD_OUT_ITEMS.length ? SOLD_OUT_ITEMS.join(", ") : "Đủ hàng"}
        />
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
                label="Kiosk"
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
                hint="Menu toàn chuỗi"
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
                hint="Xem bố trí bàn"
                icon={ic("M3 6l7-3 7 3 4-2v14l-4 2-7-3-7 3z")}
                onClick={() => navigate("floor-plan-view")}
              />
              <StaffActionTile
                label="Kiosk"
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
          <StaffPanel title="Đơn đang chờ" hint="Ưu tiên đơn pha chế / giao món.">
            <ul className="divide-y divide-border/70">
              {WAITING_ORDERS.map((o) => (
                <li key={o.code} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium text-text-primary">{o.code}</span>
                    <span className="mt-0.5 block text-text-secondary">
                      {o.channel === "dine-in" ? "Tại bàn" : "Mang đi"} · {o.where}
                    </span>
                  </span>
                  <StatusPill tone={o.status === "Preparing" ? "success" : "pending"}>{ORDER_STATUS_LABEL[o.status]}</StatusPill>
                </li>
              ))}
            </ul>
          </StaffPanel>

          <StaffPanel title="Giao dịch cần xử lý" hint="Lệch cổng / hoàn tiền chờ.">
            {ISSUE_TRANSACTIONS.length === 0 ? (
              <p className="text-sm text-text-secondary">Không có giao dịch nào cần xử lý.</p>
            ) : (
              <ul className="divide-y divide-border/70">
                {ISSUE_TRANSACTIONS.map((t) => (
                  <li key={t.code} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                    <span className="font-medium text-text-primary">{t.code}</span>
                    <span className="text-right text-text-secondary">{t.reason}</span>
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
          title="Doanh thu 7 ngày"
          hint="Đến hôm nay"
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
          title="Món bán chạy hôm nay"
          action={
            <button type="button" onClick={() => navigate("manager-reports")} className="text-sm font-medium text-clay hover:underline">
              Xem báo cáo →
            </button>
          }
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {TOP_ITEMS.map((item) => (
              <div key={item.name} className="rounded-[14px] border border-border/70 bg-bg-warm/50 px-3 py-3">
                <p className="text-sm font-medium text-text-primary">{item.name}</p>
                <p className="mt-1 text-xs text-text-secondary">{item.qty} ly</p>
              </div>
            ))}
          </div>
        </StaffPanel>

        <StaffPanel title="Ca hôm nay" hint="Khung giờ đã xếp.">
          <ul className="space-y-2.5">
            {TODAY_SHIFTS.map((s) => (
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
