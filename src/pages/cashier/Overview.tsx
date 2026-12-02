/**
 * "Tổng quan thu ngân" — the cashier's overview of the money of the branch (Mobile `CashierOverviewScreen`).
 *
 * A period of Vietnam business days (up to 93, the rule of the reporting endpoint), the confirmed
 * collections broken down by method, and the activity feed filtered by method. Filtering the feed never
 * changes the totals: only the confirmed collections are money.
 */
import { useMemo, useState } from "react"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { CashierActivityFeed, CashierPaymentDonut, type CashierActivityItem } from "../../components/cashier/CashierMoney"
import { Banner, Button, EmptyState } from "../../components/ui"
import { buildActivities, useCashierDashboard } from "../../hooks/useCashierDashboard"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { formatVND } from "../../lib/format"
import {
  MAX_RANGE_DAYS,
  presetRange,
  rangeDays,
  rangeFits,
  rangeLabel,
  vietnamDayBounds,
  vietnamRangeBounds,
  vietnamTodayKey,
  type CashierPreset,
} from "../../lib/cashierPeriod"
import { addDays } from "../../lib/dates"

/** The method filter of the activity feed. */
type MethodFilter = "all" | "cash" | "qr"

const PRESETS: { id: Exclude<CashierPreset, "custom">; label: string }[] = [
  { id: "today", label: "Hôm nay" },
  { id: "yesterday", label: "Hôm qua" },
  { id: "week", label: "7 ngày qua" },
  { id: "month", label: "30 ngày qua" },
]

export default function CashierOverview({ navigate }: { navigate: (p: Page) => void }) {
  const { branch, branchId } = useActiveBranch()
  const today = vietnamTodayKey()
  const [preset, setPreset] = useState<CashierPreset>("today")
  const [custom, setCustom] = useState({ fromKey: addDays(today, -6), toKey: today })
  const [method, setMethod] = useState<MethodFilter>("all")

  const range = useMemo(() => {
    if (preset === "custom") return { ...custom, preset: "custom" as const }
    return presetRange(preset, today)
  }, [preset, custom, today])

  const bounds = range.preset === "custom"
    ? vietnamRangeBounds(range.fromKey, range.toKey)
    : vietnamDayBounds(range.fromKey)

  const days = range.preset === "custom" ? rangeDays(range.fromKey, range.toKey) : 1
  const fits = rangeFits(range.fromKey, range.toKey)

  const dash = useCashierDashboard(bounds.from, bounds.to, fits)

  const activities = useMemo(
    () => buildActivities(dash.rows, dash.transfers, dash.shifts, { from: bounds.from, to: bounds.to }),
    [dash.rows, dash.transfers, dash.shifts, bounds.from, bounds.to],
  )

  const filtered = useMemo<CashierActivityItem[]>(() => {
    if (method === "all") return activities
    return activities.filter((a) => {
      if (!a.financial) return false
      if (method === "cash") return a.title === "Tiền mặt"
      return a.title.startsWith("QR")
    })
  }, [activities, method])

  const cash = dash.cashTotal
  const qr = dash.qrTotal
  const other = dash.otherTotal
  const total = dash.totalCollected

  return (
    <PageFrame
      page="cashier-overview"
      navigate={navigate}
      uc="UC-28"
      title="Tổng quan thu ngân"
      subtitle={`${branch?.name ?? "Chi nhánh"} · khoản thu đã xác nhận của chi nhánh, không phải doanh thu ròng.`}
      action={
        <Button variant="secondary" onClick={() => setPreset("custom")}>
          Chọn khoảng ngày
        </Button>
      }
    >
      <div className="space-y-7">
        {/* Period */}
        <div className="rounded-[20px] border border-border bg-surface p-5">
          <div role="radiogroup" aria-label="Khoảng thời gian" className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                role="radio"
                aria-checked={preset === p.id}
                onClick={() => setPreset(p.id)}
                className={`aicos-chip ${preset === p.id ? "aicos-chip-on" : "aicos-chip-outline"} !min-h-9`}
              >
                {p.label}
              </button>
            ))}
            <button
              role="radio"
              aria-checked={preset === "custom"}
              onClick={() => setPreset("custom")}
              className={`aicos-chip ${preset === "custom" ? "aicos-chip-on" : "aicos-chip-outline"} !min-h-9`}
            >
              Tuỳ chọn
            </button>
          </div>
          <p className="mt-3 text-sm text-text-secondary">
            {rangeLabel(range.fromKey, range.toKey)} · {days} ngày · tối đa {MAX_RANGE_DAYS} ngày
          </p>
          {preset === "custom" && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm text-text-secondary">
                Từ ngày
                <input
                  type="date"
                  value={custom.fromKey}
                  max={custom.toKey}
                  onChange={(e) => setCustom((c) => ({ ...c, fromKey: e.target.value || c.fromKey }))}
                  className="aicos-control min-h-11 px-4 py-2.5 text-sm"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm text-text-secondary">
                Đến ngày
                <input
                  type="date"
                  value={custom.toKey}
                  min={custom.fromKey}
                  max={today}
                  onChange={(e) => setCustom((c) => ({ ...c, toKey: e.target.value || c.toKey }))}
                  className="aicos-control min-h-11 px-4 py-2.5 text-sm"
                />
              </label>
            </div>
          )}
          {!fits && (
            <div className="mt-3">
              <Banner tone="warn">Khoảng ngày không được quá {MAX_RANGE_DAYS} ngày — backend từ chối phạm vi này.</Banner>
            </div>
          )}
        </div>

        {/* Money */}
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <section className="rounded-[20px] border border-border bg-surface p-6">
            <h2 className="font-serif text-lg text-text-primary">Cơ cấu khoản thu chi nhánh</h2>
            <div className="mt-4">
              {dash.collectionsUnavailable ? (
                <Banner>Reporting collections chưa bật — không có số liệu khoản thu để hiển thị.</Banner>
              ) : (
                <CashierPaymentDonut breakdown={{ cash, qr, other }} />
              )}
            </div>
          </section>

          <section className="rounded-[20px] border border-border bg-surface p-6">
            <h2 className="font-serif text-lg text-text-primary">Tóm tắt khoản thu</h2>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              {(
                [
                  ["Tổng đã xác nhận", formatVND(total)],
                  ["Tiền mặt", formatVND(cash)],
                  ["QR (chuyển khoản)", formatVND(qr)],
                  ["Giao dịch", String(dash.receiptCount)],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="rounded-[14px] bg-bg-warm/70 px-4 py-3">
                  <dt className="text-xs text-text-secondary">{k}</dt>
                  <dd className="mt-1 font-serif text-xl tabular-nums text-text-primary">{v}</dd>
                </div>
              ))}
            </dl>
            {dash.capabilitiesUnavailable && (
              <p className="mt-3 text-xs text-text-secondary">Backend chưa xác nhận được tính năng của quầy — một số thao tác bị ẩn.</p>
            )}
          </section>
        </div>

        {/* Activity */}
        <section className="rounded-[20px] border border-border bg-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-lg text-text-primary">Hoạt động gần đây</h2>
            <div role="radiogroup" aria-label="Lọc hoạt động" className="flex flex-wrap gap-2">
              {(
                [
                  ["all", "Tất cả hoạt động"],
                  ["cash", "Tiền mặt"],
                  ["qr", "QR đã xác nhận"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={method === id}
                  onClick={() => setMethod(id)}
                  className={`aicos-chip ${method === id ? "aicos-chip-on" : "aicos-chip-outline"} !min-h-9`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-2 text-xs text-text-secondary">Lọc hoạt động không đổi tổng thu. Hoạt động vận hành không được cộng thêm vào khoản thu.</p>
          <div className="mt-3">
            <CashierActivityFeed items={filtered} />
          </div>
        </section>

        {!branchId && (
          <EmptyState title="Chưa chọn chi nhánh" description="Chọn chi nhánh để xem số liệu thu ngân." />
        )}
      </div>
    </PageFrame>
  )
}
