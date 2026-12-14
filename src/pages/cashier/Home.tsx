import { useMemo } from "react"
import { useNavigate } from "react-router"
import { useQuery } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { CashierActivityFeed, CashierPaymentDonut } from "../../components/cashier/CashierMoney"
import { Banner, EmptyState, QueryBoundary } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { buildActivities, useCashierDashboard } from "../../hooks/useCashierDashboard"
import { staffApi } from "../../lib/api/staff"
import { sessionOpsApi } from "../../lib/api/sessionOps"
import { formatDateTime, formatVND } from "../../lib/format"
import { pathFor } from "../../router/pages"
import { vietnamDayBounds, vietnamTodayKey } from "../../lib/cashierPeriod"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"

function dayBoundsIso(): { from: string; to: string; label: string } {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  const label = start.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })
  return { from: start.toISOString(), to: end.toISOString(), label }
  }

const ic = (d: string, size = 20) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)

type Quick = { label: string; sub: string; icon: string; page?: Page; primary?: boolean; disabledReason?: string }

const QUICK: Quick[] = [
  { label: "Đơn tại bàn", sub: "Sơ đồ bàn và hóa đơn phiên", icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3z", page: "cashier-tables", primary: true },
  { label: "Đơn mang về", sub: "Mang đi", icon: "M5 8h11v6a5 5 0 01-5 5h-1a5 5 0 01-5-5zM16 10h2a2 2 0 010 4h-2M8 3v2M11 3v2", page: "staff-orders" },
  { label: "Bán tại quầy", sub: "POS tạo đơn nhanh", icon: "M4 6h16v12H4zM8 10h8M8 14h5", page: "cashier-pos" },
  { label: "Tra cứu hóa đơn", sub: "Lịch sử đơn tại chi nhánh", icon: "M4 6h16M4 12h16M4 18h10", page: "staff-orders" },
  { label: "Lịch sử giao dịch", sub: "Khoản thu đã xác nhận", icon: "M3 12a9 9 0 109-9 9 9 0 00-7 3.4M3 4v4h4M12 8v4l3 2", page: "cashier-overview" },
  { label: "Ca thu ngân", sub: "Mở / kết ca và kiểm đếm", icon: "M5 11h14v10H5zM8 11V7a4 4 0 118 0v4", page: "cashier-shift" },
]

/**
 * Cashier home — layout aligned to the Claude design mock (dark shift hero + quick actions + revenue/bills),
 * with the money pieces of the mobile dashboard: the money-shift card, the payment structure chart and
 * the recent activity feed.
 */
export default function CashierHome({ navigate }: { navigate: (p: Page, params?: Record<string, string>) => void }) {
  const { user } = useAuth()
  const { branchId } = useActiveBranch()
  const live = useBranchRealtime()
  const routerNavigate = useNavigate()
  const range = useMemo(() => dayBoundsIso(), [])
  const business = useMemo(() => vietnamDayBounds(vietnamTodayKey()), [])

  const shifts = useQuery({
    queryKey: ["my-shifts"],
    queryFn: staffApi.myShifts,
    refetchInterval: 20000,
  })
  const dash = useCashierDashboard(business.from, business.to)
  const pending = useQuery({
    queryKey: ["cashier-pending-bills", branchId],
    queryFn: () => sessionOpsApi.pendingBills(branchId ?? undefined),
    enabled: !!branchId,
    refetchInterval: pollWhile(live, 8000),
  })

  const openShift = (shifts.data ?? []).find((s) => s.checkInAtUtc && !s.checkOutAtUtc)
  const totalToday = dash.totalCollected
  const pendingCount = pending.data?.length ?? 0
  const greetName =
    user?.fullName?.split(/\s+/).filter((w) => w && !/^\d+$/.test(w)).slice(-1)[0] ?? "thu ngân"

  const activities = useMemo(
    () => buildActivities(dash.rows, dash.transfers, dash.shifts).slice(0, 5),
    [dash.rows, dash.transfers, dash.shifts],
  )

  const steps = openShift
    ? [
        { n: 1, label: "Nhận két", state: "done" as const },
        { n: 2, label: "Bán hàng", state: "now" as const },
        { n: 3, label: "Chốt ca", state: "next" as const },
      ]
    : [
        { n: 1, label: "Nhận két", state: "now" as const },
        { n: 2, label: "Bán hàng", state: "next" as const },
        { n: 3, label: "Chốt ca", state: "next" as const },
      ]

  const money = dash.openShift
  const lastClosed = dash.lastClosedShift

  return (
    <PageFrame page="cashier-home" navigate={navigate} uc="UC-28" bare atmosphere={false}>
      <div className="flex flex-col gap-7">
        {/* Header */}
        <header className="motion-safe:animate-[rise-in_0.55s_ease_both] flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium capitalize text-clay">{range.label}</p>
            <h1 className="mt-1.5 font-serif text-[2.35rem] font-normal leading-[1.08] tracking-[-0.02em] text-ink sm:text-[2.75rem]">
              Xin chào, <em className="not-italic text-terracotta sm:italic">{greetName}</em>
            </h1>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2.5 text-sm font-medium text-text-primary shadow-sm">
            <span
              className={`h-2 w-2 rounded-full ${openShift ? "bg-state-success" : "bg-state-warning motion-safe:animate-[pulse-dot_1.8s_ease-out_infinite]"}`}
              aria-hidden
            />
            {openShift ? "Đang trong ca" : "Chưa vào ca"}
          </span>
        </header>

        {/* Desktop-parity KPI row (CashierHomeView._KpiRow) */}
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:40ms]">
          {(
            [
              {
                key: "cash",
                label: "Tiền mặt đã thu",
                value: dash.collectionsUnavailable ? "—" : formatVND(dash.cashTotal),
                icon: "M3 7h18v10H3zM12 14a2 2 0 100-4 2 2 0 000 4z",
                note: null as string | null,
              },
              {
                key: "qr",
                label: "Thanh toán QR",
                value: dash.collectionsUnavailable ? "—" : formatVND(dash.qrTotal),
                icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3z",
                note: !dash.collectionsUnavailable && dash.otherTotal > 0 ? `Khác: ${formatVND(dash.otherTotal)}` : null,
              },
              {
                key: "total",
                label: "Tổng thu đã xác nhận",
                value: dash.collectionsUnavailable ? "—" : formatVND(totalToday),
                icon: "M5 20V10M12 20V4M19 20v-7",
                note: "Không phải doanh thu thuần",
              },
              {
                key: "count",
                label: "Giao dịch hôm nay",
                value: dash.collectionsUnavailable ? "—" : String(dash.receiptCount),
                icon: "M4 6h16M4 12h16M4 18h10",
                note: null,
              },
            ] as const
          ).map((k) => (
            <article key={k.key} className="rounded-[20px] border border-border bg-surface p-4 shadow-[0_10px_24px_-22px_rgb(36_22_16/0.45)]">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-sand text-clay">
                  {ic(k.icon, 20)}
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-text-secondary">{k.label}</p>
                  <p className="mt-1 font-serif text-[1.55rem] leading-none tabular-nums text-text-primary">{k.value}</p>
                  {k.note && <p className="mt-1.5 text-[11.5px] text-text-secondary">{k.note}</p>}
                </div>
              </div>
            </article>
          ))}
        </section>

        {/* Shift hero + quick actions */}
        <div className="flex flex-wrap items-stretch gap-6">
          <section className="relative flex min-w-0 flex-[1.5_1_28rem] flex-col justify-between gap-7 overflow-hidden rounded-[28px] bg-ink p-8 text-on-dark shadow-[0_22px_50px_rgba(43,26,18,0.22)] motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:60ms]">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-24 -top-28 h-[340px] w-[340px] rounded-full bg-terracotta/20 motion-safe:animate-[staff-drift_12s_ease-in-out_infinite]"
            />
            <div aria-hidden className="pointer-events-none absolute -bottom-32 right-10 h-64 w-64 rounded-full bg-on-dark/5" />

            <div className="relative flex flex-col gap-3.5">
              <span className="inline-flex w-fit items-center gap-2.5 rounded-full bg-white/10 px-4 py-2 text-[13.5px] font-medium">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${openShift ? "bg-state-success" : "bg-[#F0AA6E] motion-safe:animate-[pulse-dot_1.8s_ease-out_infinite]"}`}
                  aria-hidden
                />
                {openShift ? "Đang trong ca" : "Chưa vào ca"}
              </span>
              <h2 className="font-serif text-[2rem] font-normal leading-[1.12] text-on-dark sm:text-[2.125rem]">
                {openShift ? "Ca đã mở, chúc bạn bán tốt!" : "Sẵn sàng bắt đầu ca?"}
              </h2>
              <p className="max-w-md text-base leading-relaxed text-on-dark-muted">
                {openShift
                  ? `Vào ca ${formatDateTime(openShift.checkInAtUtc!)}. Bạn có thể tạo đơn và thu tiền — cuối ca bấm Chốt ca để đối soát két.`
                  : "Nhận két và vào ca trước khi thu tiền. Mọi khoản thu trong ca sẽ được ghi nhận để chốt két cuối ca."}
              </p>
            </div>

            <ol className="relative m-0 flex list-none flex-wrap gap-2.5 p-0">
              {steps.map((s) => (
                <li
                  key={s.n}
                  className={`inline-flex items-center gap-2.5 rounded-full py-2 pl-2 pr-4 text-sm font-medium ${
                    s.state === "now"
                      ? "bg-terracotta text-ink"
                      : s.state === "done"
                        ? "bg-white/15 text-on-dark"
                        : "bg-white/5 text-on-dark-soft"
                  }`}
                >
                  <span
                    className={`flex h-[26px] w-[26px] items-center justify-center rounded-full text-[13px] font-semibold ${
                      s.state === "now"
                        ? "bg-ink text-on-dark"
                        : s.state === "done"
                          ? "bg-[#F0AA6E] text-ink"
                          : "bg-white/15 text-on-dark-soft"
                    }`}
                  >
                    {s.n}
                  </span>
                  {s.label}
                </li>
              ))}
            </ol>

            <div className="relative flex flex-wrap items-center gap-3">
              {openShift ? (
                <>
                  <span className="inline-flex items-center gap-2.5 rounded-2xl bg-[rgba(240,170,110,0.16)] px-4 py-3 text-[15px] text-on-dark">
                    {ic("M5 11h14v10H5zM8 11V7a4 4 0 118 0v4", 20)}
                    Đang trong ca · két mở
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate("cashier-shift")}
                    className="min-h-12 rounded-full border-[1.5px] border-white/35 bg-transparent px-6 text-[15px] font-medium text-on-dark transition-[transform,filter] duration-150 hover:-translate-y-px hover:brightness-110"
                  >
                    Xem ca / chốt ca
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate("cashier-shift")}
                  className="inline-flex min-h-14 items-center gap-3.5 self-start rounded-full bg-terracotta py-2 pl-7 pr-2 text-[17px] font-semibold text-ink transition-[transform,filter] duration-150 hover:-translate-y-px hover:brightness-105"
                >
                  Mở ca / nhận két
                  <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-ink text-on-dark">
                    {ic("M5 12h14M13 6l6 6-6 6", 20)}
                  </span>
                </button>
              )}
            </div>
          </section>

          <section className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4 rounded-[28px] border border-border bg-surface p-6 motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:140ms]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-2xl font-normal text-text-primary">Thao tác nhanh</h2>
              <button
                type="button"
                onClick={() => navigate("cashier-overview")}
                className="inline-flex items-center gap-2 rounded-full border-[1.5px] border-border-strong px-[18px] py-2 text-[14px] font-medium text-text-primary transition-colors hover:bg-sand"
              >
                {ic("M3 3v18h18M7 15l4-4 3 3 5-6", 18)}
                Tổng quan thu ngân
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {QUICK.map((q) => {
                const disabled = !q.page || (q.label === "Chuyển bàn" && !dash.transferEnabled)
                const reason = disabled
                  ? q.disabledReason ?? "Tính năng chưa được mở."
                  : undefined
                return (
                  <button
                    key={q.label}
                    type="button"
                    disabled={disabled}
                    title={reason}
                    onClick={() => {
                      if (!q.page) return
                      // "Đơn mang về" opens the order history filtered to the takeaway orders.
                      if (q.label === "Đơn mang về") {
                        routerNavigate(`${pathFor("staff-orders")}?type=takeaway`)
                        return
                      }
                      navigate(q.page)
                    }}
                    className="group flex flex-col gap-3 rounded-[18px] border border-border bg-[#FFFCF7] p-4 text-left transition-[transform,box-shadow,border-color] duration-200 enabled:hover:-translate-y-0.5 enabled:hover:border-terracotta enabled:hover:shadow-[0_14px_30px_rgba(74,40,20,0.14)] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sand text-clay transition-colors duration-200 group-enabled:group-hover:bg-terracotta group-enabled:group-hover:text-ink">
                      {ic(q.icon, 20)}
                    </span>
                    <span>
                      <span className="block text-[15px] font-semibold text-text-primary">{q.label}</span>
                      <span className="mt-0.5 block text-[13px] text-text-secondary">{disabled ? "Chưa khả dụng" : q.sub}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        </div>

        {/* Money shift card + payment structure */}
        <div className="flex flex-wrap items-stretch gap-6">
          <section className="flex min-w-0 flex-[1_1_24rem] flex-col gap-4 rounded-[28px] border border-border bg-surface p-7 motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:140ms]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-normal text-text-primary">Ca thu ngân</h2>
              <span className={`rounded-full px-3 py-1 text-[11px] font-extrabold tracking-wide ${money ? "bg-[#DFF3E4] text-[#1F6B3A]" : "bg-[#FBE3CF] text-[#8A5A2B]"}`}>
                {money ? "ĐANG MỞ" : "CHƯA MỞ CA"}
              </span>
            </div>
            {dash.shiftsUnavailable ? (
              <Banner>Máy chủ chưa bật ca thu ngân (CashierShifts) — số liệu két tạm ẩn.</Banner>
            ) : money ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-[18px] bg-[#F1E6D6] px-4 py-3.5">
                  <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-ink text-on-dark">
                    {ic("M5 11h14v10H5zM8 11V7a4 4 0 118 0v4", 22)}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] text-text-secondary">Ca hiện tại · {money.code}</span>
                    <span className="block font-serif text-xl text-text-primary">Đang mở</span>
                    <span className="block text-xs text-text-secondary">Mở lúc {formatDateTime(money.openedAtUtc)}</span>
                  </span>
                </div>
                <dl className="grid grid-cols-3 gap-3">
                  {(
                    [
                      ["Két đầu ca", formatVND(money.openingCash)],
                      ["Tiền mặt trong ca", formatVND(money.cashCollected)],
                      ["Hóa đơn trong ca", String(money.paidBills)],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="rounded-[14px] bg-bg-warm/70 px-3 py-2.5">
                      <dt className="text-xs text-text-secondary">{k}</dt>
                      <dd className="mt-1 font-serif text-lg tabular-nums text-text-primary">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="rounded-[16px] border border-border px-4 py-3.5">
                  <p className="text-sm text-text-secondary">Tiền mặt dự kiến trong két</p>
                  <p className="font-serif text-[1.7rem] tabular-nums text-text-primary">{formatVND(money.expectedCash)}</p>
                </div>
                <p className="text-xs text-text-secondary">QR được báo cáo riêng theo chi nhánh, không cộng vào két.</p>
                <button
                  type="button"
                  onClick={() => navigate("cashier-shift")}
                  className="inline-flex min-h-11 items-center gap-2 self-start rounded-full bg-espresso px-6 text-[14.5px] font-semibold text-on-espresso"
                >
                  Xem chi tiết ca
                </button>
              </div>
            ) : lastClosed ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 rounded-[18px] bg-[#F1E6D6] px-4 py-3.5">
                  <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-espresso text-on-espresso">
                    {ic("M5 11h14v10H5zM8 11V7a4 4 0 118 0v4", 22)}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] text-text-secondary">Ca gần nhất · {lastClosed.code}</span>
                    <span className="block font-serif text-xl text-text-primary">Đã kết ca</span>
                    {lastClosed.closedAtUtc && (
                      <span className="block text-xs text-text-secondary">Kết lúc {formatDateTime(lastClosed.closedAtUtc)}</span>
                    )}
                  </span>
                </div>
                <p className="text-sm text-text-secondary">Mở ca thu ngân để theo dõi tiền mặt và kiểm đếm.</p>
                <button
                  type="button"
                  onClick={() => navigate("cashier-shift")}
                  className="inline-flex min-h-11 items-center gap-2 self-start rounded-full bg-espresso px-6 text-[14.5px] font-semibold text-on-espresso"
                >
                  Lịch sử / Mở ca mới
                </button>
              </div>
            ) : (
              <p className="text-sm text-text-secondary">
                Mở ca để theo dõi tiền mặt và kiểm đếm. Điều kiện thu tiền mặt do máy chủ xác nhận; không tự mở ca khi vào trang.
              </p>
            )}
          </section>

          <section className="flex min-w-0 flex-[1_1_26rem] flex-col gap-5 rounded-[28px] border border-border bg-surface p-7 motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:140ms]">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-serif text-2xl font-normal text-text-primary">Thu trong ngày</h2>
              <span className="text-[13.5px] text-text-secondary">
                {dash.collectionsUnavailable ? "—" : `${dash.receiptCount} giao dịch đã xác nhận`}
              </span>
            </div>
            {dash.collectionsUnavailable ? (
              <Banner>Reporting collections chưa bật — số liệu tạm ẩn, thao tác bàn vẫn bình thường.</Banner>
            ) : (
              <>
                <CashierPaymentDonut breakdown={{ cash: dash.cashTotal, qr: dash.qrTotal, other: dash.otherTotal }} />
                <div className="flex flex-wrap gap-3.5">
                  {(
                    [
                      { label: "TIỀN MẶT", value: formatVND(dash.cashTotal), icon: "M3 7h18v10H3zM12 14a2 2 0 100-4 2 2 0 000 4z" },
                      { label: "QR / TRỰC TUYẾN", value: formatVND(dash.qrTotal), icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3z" },
                      { label: "TỔNG", value: formatVND(totalToday), icon: "M5 20V10M12 20V4M19 20v-7" },
                    ] as const
                  ).map((k, i) => (
                    <div
                      key={k.label}
                      className={`flex min-w-[9.5rem] flex-1 flex-col gap-3.5 rounded-[20px] p-[18px] ${i === 2 ? "bg-[#F3E1CC]" : "bg-[#F8EEE2]"}`}
                    >
                      <span className="flex items-center gap-2.5 text-[12.5px] font-semibold tracking-[0.08em] text-text-secondary">
                        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-surface text-clay">
                          {ic(k.icon, 18)}
                        </span>
                        {k.label}
                      </span>
                      <span className="font-serif text-[2rem] leading-none text-text-primary">{k.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="flex items-start gap-3.5 rounded-2xl bg-bg-base px-4 py-3.5 text-[14.5px] leading-relaxed text-[#5E4636]">
              {ic("M12 21a9 9 0 100-18 9 9 0 000 18zM12 8v4M12 16h.01", 22)}
              <span>
                {openShift
                  ? totalToday > 0
                    ? "Số liệu cập nhật từ các giao dịch đã xác nhận trong ngày."
                    : "Chưa có giao dịch nào. Số liệu sẽ cập nhật ngay khi có khoản thu đầu tiên."
                  : "Chưa vào ca nên chưa có số liệu. Mở ca để bắt đầu ghi nhận thu."}
              </span>
            </div>
          </section>
        </div>

        {/* Revenue + bills */}
        <div className="flex flex-wrap items-stretch gap-6">
          <section className="flex min-w-0 flex-[1.3_1_28rem] flex-col gap-4 rounded-[28px] border border-border bg-surface p-7 motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:220ms]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="font-serif text-2xl font-normal text-text-primary">Hóa đơn cần xử lý</h2>
                {pendingCount > 0 && (
                  <span className="inline-flex min-w-[26px] items-center justify-center rounded-full bg-[#FBE3CF] px-2 py-0.5 text-[13px] font-semibold text-clay">
                    {pendingCount}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigate("cashier-tables")}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-border-strong px-[18px] text-[14.5px] font-medium text-text-primary transition-colors hover:bg-sand"
              >
                {ic("M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z", 18)}
                Sơ đồ bàn
              </button>
            </div>

            <QueryBoundary query={pending}>
              {(rows) =>
                rows.length === 0 ? (
                  <EmptyState title="Không còn hóa đơn chờ" description="Các bàn đang trống hoặc đã thanh toán." />
                ) : (
                  <ul className="space-y-3">
                    {[...rows]
                      .sort((a, b) => Number(b.billRequested) - Number(a.billRequested) || b.due - a.due)
                      .slice(0, 6)
                      .map((b) => (
                        <li
                          key={b.sessionId}
                          className="flex flex-wrap items-center gap-4 rounded-[20px] border border-border px-5 py-[18px] transition-colors hover:bg-[#FFF8EE]"
                        >
                          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink font-serif text-[19px] text-on-dark">
                            {b.tableCode}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[17px] font-semibold text-text-primary">Bàn {b.tableCode}</p>
                            <p className="mt-1 flex flex-wrap items-center gap-2 text-[13.5px] text-text-secondary">
                              {b.billRequested
                                ? `Gọi tính tiền${b.billMethod === "Transfer" ? " · chuyển khoản" : " · tiền mặt"}`
                                : `Mở ${formatDateTime(b.openedAtUtc)}`}
                              {b.billRequested && (
                                <span className="rounded-full bg-[#FFF0D6] px-2.5 py-0.5 text-[12.5px] font-semibold text-[#8A5A12]">
                                  Ưu tiên
                                </span>
                              )}
                            </p>
                          </div>
                          <span className="font-serif text-[1.6rem] tabular-nums text-text-primary">{formatVND(b.due)}</span>
                          <div className="flex flex-wrap gap-2.5">
                            <button
                              type="button"
                              onClick={() => navigate("cashier-session-bill", { tableCode: b.tableCode })}
                              className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-border-strong px-[18px] text-[14.5px] font-medium"
                            >
                              Xem hóa đơn
                            </button>
                            <button
                              type="button"
                              disabled={!openShift}
                              title={openShift ? `Thu tiền bàn ${b.tableCode}` : "Vào ca trước khi thu tiền"}
                              onClick={() => navigate("cashier-session-bill", { tableCode: b.tableCode })}
                              className="inline-flex min-h-11 items-center rounded-full bg-espresso px-[22px] text-[14.5px] font-semibold text-on-espresso disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              Thu tiền
                            </button>
                          </div>
                        </li>
                      ))}
                  </ul>
                )
              }
            </QueryBoundary>
            {!openShift && pendingCount > 0 && (
              <p className="text-[13.5px] text-text-secondary">Vào ca trước khi thu tiền.</p>
            )}
          </section>

          <section className="flex min-w-0 flex-[1_1_22rem] flex-col gap-4 rounded-[28px] border border-border bg-surface p-7 motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:220ms]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-2xl font-normal text-text-primary">Hoạt động gần đây</h2>
              <button
                type="button"
                onClick={() => navigate("cashier-overview")}
                className="inline-flex items-center gap-2 rounded-full border-[1.5px] border-border-strong px-[18px] py-2 text-[14px] font-medium text-text-primary transition-colors hover:bg-sand"
              >
                Xem tất cả
              </button>
            </div>
            <CashierActivityFeed items={activities} />
            <p className="text-xs text-text-secondary">Hoạt động vận hành không được cộng thêm vào khoản thu.</p>
          </section>
        </div>

        <div className="flex items-start gap-3.5 rounded-[20px] border border-[#F3D9B8] bg-[#FFF1E0] px-5 py-4 text-[14.5px] leading-relaxed text-[#5E4636] motion-safe:animate-[rise-in_0.55s_ease_both] [animation-delay:220ms]">
          {ic("M20 11a8 8 0 00-14-4M4 4v4h4M4 13a8 8 0 0014 4M20 20v-4h-4", 22)}
          <span>
            Trung tâm thu ngân đồng bộ với ứng dụng di động: ca thu ngân, cơ cấu khoản thu, hóa đơn chờ, hoạt động gần đây và lối vào chi tiết bàn / hóa đơn phiên. Khi
            Reporting, Session hóa đơn hoặc CashierShifts tắt, màn vẫn dùng thu theo đơn.
          </span>
        </div>
      </div>
    </PageFrame>
  )
}
