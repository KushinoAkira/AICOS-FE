import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { Page } from "../../App"
import { FloorLegend, FloorMap, type FloorTile, type TileTone } from "../../components/tables/FloorPlan"
import { PageFrame } from "../../components/PageFrame"
import { StaffPanel } from "../../components/staff/StaffChrome"
import { QueryBoundary, StatusPill } from "../../components/ui"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { clusterTables, useSeatingGroupMap, useSeatingGroups } from "../../hooks/useSeatingGroups"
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
  const seatingGroups = useSeatingGroups()
  const seatingByCode = useSeatingGroupMap()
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
      eyebrow="Sơ đồ bàn"
      title="Sơ đồ bàn"
      subtitle="Chọn bàn để xem phiên, giao món, chuyển bàn và thu tiền. Bản đồ và danh sách dùng chung trạng thái."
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
          const groupDueOf = (g: NonNullable<ReturnType<typeof seatingByCode.get>>) =>
            g.members.reduce((sum, m) => {
              const row = rows.find((x) => x.code === m.tableCode)
              return sum + (row ? billOf(row) : 0)
            }, 0)
          const tiles: FloorTile[] = rows.map((t) => {
            const st = tableStateOf(t.orders.length || seatingByCode.has(t.code) ? { open: true, billRequested: t.billRequested } : null)
            const settled = isSettled(t)
            const tone: TileTone = settled ? "success" : st === "AwaitingPayment" ? "danger" : st === "InService" ? "pending" : "neutral"
            const g = seatingByCode.get(t.code)
            const peers = g?.members.filter((m) => m.tableCode !== t.code).map((m) => m.tableCode).join(" · ")
            const combinedDue = g?.billMode === "combined" ? groupDueOf(g) : null
            const amountLabel =
              combinedDue != null && combinedDue > 0
                ? formatVND(combinedDue)
                : settled
                  ? "Đã trả"
                  : st === "Empty" && !g
                    ? `${t.seats} chỗ`
                    : st === "AwaitingPayment"
                      ? "Gọi tính tiền"
                      : st === "Empty" && g
                        ? (combinedDue === 0 ? "Nhóm · chưa đặt món" : `${t.seats} chỗ`)
                        : formatVND(billOf(t))
            return {
              id: t.code, code: t.code, areaId: t.areaId ?? t.floorId ?? "unknown", areaName: t.areaName ?? "Khu vực", positionX: t.positionX, positionY: t.positionY, tone, disabled: false,
              sub: amountLabel,
              groupId: g?.groupId ?? null,
              groupLabel: peers || null,
            }
          })
          const listBlocks = clusterTables(sorted, seatingGroups)
          return (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2">
                <StatusPill tone="neutral">{rows.length} bàn</StatusPill>
                <StatusPill tone="pending">{active} đang phục vụ</StatusPill>
                {waiting > 0 && <StatusPill tone="danger">{waiting} gọi tính tiền</StatusPill>}
                {seatingGroups.length > 0 && <StatusPill tone="info">{seatingGroups.length} cụm ghép chỗ</StatusPill>}
              </div>
              <StaffPanel>
                {view === "map" ? (
                  <>
                    <div className="mb-4">
                      <FloorLegend items={[{ tone: "neutral", label: "Trống" }, { tone: "pending", label: "Đang phục vụ" }, { tone: "danger", label: "Gọi tính tiền" }]} />
                      {seatingGroups.length > 0 && (
                        <p className="mt-2 text-xs text-text-secondary">Bàn cùng cụm có vòng viền chung và nhãn «Ghép …».</p>
                      )}
                    </div>
                    <FloorMap tiles={tiles} onPick={open} />
                  </>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {listBlocks.map((block) => {
                      if (block.kind === "solo") {
                        const t = block.table
                        const st = tableStateOf(t.orders.length ? { open: true, billRequested: t.billRequested } : null)
                        return (
                          <li key={t.id}>
                            <button
                              onClick={() => open(t.code)}
                              className="w-full rounded-[16px] border border-border/80 bg-gradient-to-br from-surface to-bg-warm/40 p-5 text-left transition-[transform,border-color,box-shadow] duration-200 hover:border-clay hover:shadow-[0_14px_28px_-22px_rgb(36_22_16/0.4)] motion-safe:hover:-translate-y-0.5"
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
                      }
                      return (
                        <li key={block.group.groupId} className="sm:col-span-2">
                          <div className="rounded-[18px] border-2 border-clay/60 bg-sand/35 p-3">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-clay">Cụm ghép chỗ</p>
                                <p className="font-serif text-lg text-text-primary">{block.label}</p>
                                <p className="text-xs text-text-secondary">
                                  {block.seats} chỗ · {block.group.billMode === "combined" ? "hóa đơn gộp" : "hóa đơn riêng"}
                                </p>
                              </div>
                              <StatusPill tone="info">{block.tables.length} bàn</StatusPill>
                            </div>
                            <ul className="grid gap-2 sm:grid-cols-2">
                              {block.tables.map((t) => {
                                const st = tableStateOf(
                                  t.orders.length > 0 || seatingByCode.has(t.code)
                                    ? { open: true, billRequested: t.billRequested }
                                    : null,
                                )
                                const clusterDue = block.group.billMode === "combined"
                                  ? block.tables.reduce((s, x) => s + billOf(x), 0)
                                  : null
                                return (
                                  <li key={t.id}>
                                    <button
                                      onClick={() => open(t.code)}
                                      className="w-full rounded-[14px] border border-border/80 bg-surface p-4 text-left transition-colors hover:border-clay"
                                    >
                                      <span className="flex items-center justify-between gap-2">
                                        <span className="font-serif text-lg text-text-primary">Bàn {t.code}</span>
                                        {isSettled(t) ? <StatusPill tone="success">Đã thanh toán</StatusPill> : <StatusPill tone={stateTone[st]}>{stateLabel[st]}</StatusPill>}
                                      </span>
                                      <span className="mt-1 block text-xs text-text-secondary">
                                        {clusterDue != null
                                          ? (clusterDue > 0 ? `Nhóm · ${formatVND(clusterDue)}` : "Nhóm · chưa đặt món")
                                          : t.orders.length === 0
                                            ? `${t.seats} chỗ`
                                            : `${t.orders.length} đơn · ${formatVND(billOf(t))}`}
                                      </span>
                                    </button>
                                  </li>
                                )
                              })}
                            </ul>
                          </div>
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
