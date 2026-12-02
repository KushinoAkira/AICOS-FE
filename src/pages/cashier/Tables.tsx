import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { Page } from "../../App"
import { FloorLegend, FloorMap, type FloorTile, type TileTone } from "../../components/tables/FloorPlan"
import { PageFrame } from "../../components/PageFrame"
import { StaffPanel } from "../../components/staff/StaffChrome"
import { QueryBoundary, StatusPill } from "../../components/ui"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { ordersApi, type TableRow } from "../../lib/api/orders"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"
import { formatVND } from "../../lib/format"
import { tableStateOf } from "../../lib/orderStateMachine"

const billOf = (t: TableRow) => t.orders.filter((o) => o.paymentStatus === "Unpaid" && o.status !== "Cancelled" && o.status !== "Unfulfillable").reduce((s, o) => s + o.total, 0)
const isSettled = (t: TableRow) => t.orders.length > 0 && billOf(t) === 0

/** Table map — open the session hub. */
export default function CashierTables({ navigate }: { navigate: (p: Page, params?: Record<string, string>) => void }) {
  const { branchId } = useActiveBranch()
  const live = useBranchRealtime()
  const tables = useQuery({
    queryKey: ["tables", branchId],
    queryFn: () => ordersApi.tables(),
    refetchInterval: pollWhile(live, 5000),
    enabled: !!branchId,
  })
  const [view, setView] = useState<"map" | "list">("map")
  const open = (code: string) => navigate("cashier-table-detail", { tableCode: code })
  const stateTone = { Empty: "neutral", InService: "pending", AwaitingPayment: "danger" } as const
  const stateLabel = { Empty: "Trống", InService: "Đang phục vụ", AwaitingPayment: "Chờ thanh toán" } as const

  return (
    <PageFrame
      page="cashier-tables"
      navigate={navigate}
      uc="UC-28"
      eyebrow="Vận hành quầy"
      title="Bàn và bill"
      subtitle="Chọn bàn để xem phiên, giao món, chuyển bàn và thu tiền."
      action={
        <div role="tablist" aria-label="Cách xem bàn" className="inline-flex rounded-full border border-border bg-surface/90 p-1 shadow-sm">
          {([["map", "Sơ đồ"], ["list", "Danh sách"]] as const).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={view === id}
              onClick={() => setView(id)}
              className={`min-h-9 rounded-full px-4 text-sm font-medium transition-colors ${view === id ? "bg-espresso text-on-espresso" : "text-text-primary hover:bg-sand"}`}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <QueryBoundary query={tables}>
        {(rows) => {
          const sorted = [...rows].sort((a, b) => Number(b.billRequested) - Number(a.billRequested) || Number(isSettled(b)) - Number(isSettled(a)))
          const active = rows.filter((t) => t.orders.length > 0).length
          const waiting = rows.filter((t) => t.billRequested && !isSettled(t)).length
          const tiles: FloorTile[] = rows.map((t) => {
            const st = tableStateOf(t.orders.length ? { open: true, billRequested: t.billRequested } : null)
            const settled = isSettled(t)
            const tone: TileTone = settled ? "success" : st === "AwaitingPayment" ? "danger" : st === "InService" ? "pending" : "neutral"
            return {
              id: t.code, code: t.code, areaId: t.areaId ?? t.floorId ?? "unknown", areaName: t.areaName ?? "Khu vực", positionX: t.positionX, positionY: t.positionY, tone, disabled: st === "Empty",
              sub: settled ? "Đã trả" : st === "Empty" ? `${t.seats} chỗ` : st === "AwaitingPayment" ? "Gọi tính tiền" : formatVND(billOf(t)),
            }
          })
          return (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2">
                <StatusPill tone="neutral">{rows.length} bàn</StatusPill>
                <StatusPill tone="pending">{active} đang phục vụ</StatusPill>
                {waiting > 0 && <StatusPill tone="danger">{waiting} gọi tính tiền</StatusPill>}
              </div>
              <StaffPanel>
                {view === "map" ? (
                  <>
                    <div className="mb-4"><FloorLegend items={[{ tone: "neutral", label: "Trống" }, { tone: "pending", label: "Đang phục vụ" }, { tone: "danger", label: "Gọi tính tiền" }]} /></div>
                    <FloorMap tiles={tiles} onPick={open} />
                  </>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {sorted.map((t) => {
                      const st = tableStateOf(t.orders.length ? { open: true, billRequested: t.billRequested } : null)
                      return (
                        <li key={t.id}>
                          <button
                            onClick={() => open(t.code)}
                            disabled={st === "Empty"}
                            className="w-full rounded-[16px] border border-border/80 bg-gradient-to-br from-surface to-bg-warm/40 p-5 text-left transition-[transform,border-color,box-shadow] duration-200 hover:border-clay hover:shadow-[0_14px_28px_-22px_rgb(36_22_16/0.4)] motion-safe:hover:-translate-y-0.5 disabled:opacity-55"
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="font-serif text-xl text-text-primary">Bàn {t.code}</span>
                              {isSettled(t) ? <StatusPill tone="success">Đã thanh toán</StatusPill> : <StatusPill tone={stateTone[st]}>{stateLabel[st]}</StatusPill>}
                            </span>
                            <span className="mt-2 block text-sm text-text-secondary">
                              {st === "Empty" ? `${t.seats} chỗ` : isSettled(t) ? `${t.orders.length} đơn · mở để đóng phiên` : `${t.orders.length} đơn · ${formatVND(billOf(t))}`}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </StaffPanel>
            </div>
          )
        }}
      </QueryBoundary>
    </PageFrame>
  )
}
