import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { StaffActionTile, StaffMetric } from "../../components/staff/StaffChrome"
import { Button, ConfirmDialog, EmptyState, Modal, QueryBoundary, StatusPill } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { kitchenApi, type BaristaTicket, type BaristaTicketStatus } from "../../lib/api/kitchen"
import { ordersApi } from "../../lib/api/orders"
import { formatLongDate, formatTime } from "../../lib/format"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"

/**
 * Barista KDS — UI parity with Windows desktop `KdsBoard` (Mobile `lib/widgets/desktop/kds_*`).
 * Web-only kept: remake / unfulfillable / cup labels / table summary / staff shortcuts / summary KPIs.
 */

type KdsColumn = "waiting" | "brewing" | "ready"

const COLUMNS: { key: KdsColumn; label: string }[] = [
  { key: "waiting", label: "Chờ tiếp nhận" },
  { key: "brewing", label: "Đang pha" },
  { key: "ready", label: "Sẵn sàng" },
]

const STATUS_LABEL: Record<BaristaTicketStatus, string> = {
  Pending: "Chờ tiếp nhận",
  Brewing: "Đang pha",
  ReadyForPickup: "Sẵn sàng",
  Completed: "Đã phục vụ",
  Cancelled: "Đã hủy",
}

function queueIcon(d: string) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}

function duration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  if (m <= 0) return `${s} giây`
  return `${m} phút${s ? ` ${s} giây` : ""}`
}

function columnOf(t: BaristaTicket): KdsColumn | null {
  if (t.status === "ReadyForPickup") return "ready"
  if (t.status === "Brewing" && t.acceptance) return "brewing"
  if (t.status === "Pending" || t.status === "Brewing") return "waiting"
  return null
}

function locationOf(t: BaristaTicket): string {
  return t.tableNumber ? `Bàn ${t.tableNumber}` : "Mang đi"
}

function ageMinutes(createdAtUtc: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - Date.parse(createdAtUtc)) / 60_000))
}

export default function BaristaQueue({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { branchId } = useActiveBranch()
  const { showToast } = useToast()
  const live = useBranchRealtime()
  const [columnTab, setColumnTab] = useState<KdsColumn>("waiting")
  const [tableFilter, setTableFilter] = useState<string | "all">("all")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [accepting, setAccepting] = useState<BaristaTicket | null>(null)
  const [finishing, setFinishing] = useState<BaristaTicket | null>(null)
  const [remaking, setRemaking] = useState<BaristaTicket | null>(null)
  const [failing, setFailing] = useState<BaristaTicket | null>(null)
  const [reason, setReason] = useState("")

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const tickets = useQuery({
    queryKey: ["barista-tickets", branchId],
    queryFn: () => kitchenApi.baristaTickets({ branchId: branchId ?? undefined, status: "All", limit: 50 }),
    enabled: !!branchId,
    refetchInterval: pollWhile(live, 5000),
  })
  const summary = useQuery({
    queryKey: ["barista-summary", branchId],
    queryFn: () => kitchenApi.baristaSummary(branchId ?? undefined),
    enabled: !!branchId,
    refetchInterval: pollWhile(live, 15000),
  })
  const tableSummary = useQuery({
    queryKey: ["barista-table-summary", branchId],
    queryFn: () => kitchenApi.baristaTableSummary(branchId ?? undefined),
    enabled: !!branchId,
    refetchInterval: pollWhile(live, 15000),
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["barista-tickets"] })
    void qc.invalidateQueries({ queryKey: ["barista-summary"] })
    void qc.invalidateQueries({ queryKey: ["barista-table-summary"] })
    void qc.invalidateQueries({ queryKey: ["orders"] })
  }

  const accept = useMutation({
    mutationFn: (t: BaristaTicket) => kitchenApi.accept(t.id, { expectedStatus: t.status, expectedRemakeCount: t.remakeCount }),
    onSuccess: () => {
      refresh()
      setAccepting(null)
      showToast("Đã tiếp nhận phiếu. Bắt đầu pha ngay.", "success")
    },
    onError: (e) => { refresh(); showToast(e.message, "error") },
  })

  const finish = useMutation({
    mutationFn: (t: BaristaTicket) => kitchenApi.setStatus(t.id, { status: "ReadyForPickup", expectedStatus: t.status, expectedRemakeCount: t.remakeCount }),
    onSuccess: () => {
      refresh()
      setFinishing(null)
      showToast("Đã hoàn thành toàn bộ món trong phiếu.", "success")
    },
    onError: (e) => { refresh(); showToast(e.message, "error") },
  })

  const remake = useMutation({
    mutationFn: (v: { t: BaristaTicket; reason: string }) => kitchenApi.remake(v.t.id, v.reason),
    onSuccess: () => {
      refresh()
      setRemaking(null)
      setReason("")
      showToast("Đã yêu cầu pha lại. Tiếp nhận lượt mới trước khi pha.", "success")
    },
    onError: (e) => { refresh(); showToast(e.message, "error") },
  })

  const fail = useMutation({
    mutationFn: (v: { t: BaristaTicket; reason: string }) => ordersApi.transition(v.t.orderId, { status: "Unfulfillable", reason: v.reason }),
    onSuccess: () => {
      refresh()
      setFailing(null)
      setReason("")
      showToast("Đã ghi nhận không làm được. Khách sẽ được báo.", "success")
    },
    onError: (e) => { refresh(); showToast(e.message, "error") },
  })

  const labels = useMutation({ mutationFn: (orderId: string) => ordersApi.cupLabels(orderId), onError: (e) => showToast(e.message, "error") })

  const items = tickets.data?.items ?? []
  const tableOptions = useMemo(() => {
    const set = new Set<string>()
    for (const t of items) set.add(t.tableNumber ?? "")
    return [...set].sort((a, b) => a.localeCompare(b, "vi"))
  }, [items])

  const filtered = useMemo(() => {
    if (tableFilter === "all") return items
    if (tableFilter === "") return items.filter((t) => !t.tableNumber)
    return items.filter((t) => t.tableNumber === tableFilter)
  }, [items, tableFilter])

  const byColumn = useMemo(() => {
    const map: Record<KdsColumn, BaristaTicket[]> = { waiting: [], brewing: [], ready: [] }
    for (const t of filtered) {
      const col = columnOf(t)
      if (col) map[col].push(t)
    }
    for (const key of COLUMNS.map((c) => c.key)) {
      map[key].sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc))
    }
    return map
  }, [filtered])

  const selected = useMemo(() => {
    if (!selectedId) return null
    return filtered.find((t) => t.id === selectedId) ?? items.find((t) => t.id === selectedId) ?? null
  }, [filtered, items, selectedId])

  useEffect(() => {
    if (selectedId && !items.some((t) => t.id === selectedId)) {
      setSelectedId(null)
      setMobileDetail(false)
    }
  }, [items, selectedId])

  const greetName = user?.fullName?.split(/\s+/).filter((w) => w && !/^\d+$/.test(w)).slice(-1)[0] ?? "pha chế"
  const s = summary.data
  const waiting = byColumn.waiting.length
  const brewing = byColumn.brewing.length
  const ready = byColumn.ready.length
  const busyId = accept.isPending ? accept.variables?.id : finish.isPending ? finish.variables?.id : undefined

  const selectTicket = (t: BaristaTicket) => {
    setSelectedId(t.id)
    setMobileDetail(true)
  }

  const detailPanel = (
    <TicketDetail
      ticket={selected}
      busy={!!selected && busyId === selected.id}
      labelsBusy={!!selected && labels.isPending && labels.variables === selected.orderId}
      onBack={() => setMobileDetail(false)}
      showBack
      onAccept={() => selected && setAccepting(selected)}
      onFinish={() => selected && setFinishing(selected)}
      onRemake={() => { if (selected) { setRemaking(selected); setReason("") } }}
      onFail={() => { if (selected) { setFailing(selected); setReason("") } }}
      onLabels={() => selected && labels.mutate(selected.orderId)}
    />
  )

  return (
    <PageFrame page="barista-queue" navigate={navigate} uc="UC-30" bare atmosphere={false}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4 motion-safe:animate-[rise-in_0.45s_ease_both]">
        <div className="min-w-0">
          <p className="text-sm font-medium capitalize text-clay">Pha chế · {formatLongDate(new Date())}</p>
          <h1 className="mt-1 font-serif text-[2rem] font-normal leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.35rem]">
            Hàng chờ pha chế
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary">
            Xin chào {greetName} — chọn phiếu để xem chi tiết; thao tác nằm ở panel bên phải.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-[12px] border border-border bg-surface px-3 py-2 text-sm text-text-primary">
            <span className="text-text-secondary">Bàn / khu</span>
            <select
              className="bg-transparent font-medium outline-none"
              value={tableFilter === "all" ? "__all" : tableFilter === "" ? "__takeaway" : tableFilter}
              onChange={(e) => {
                const v = e.target.value
                setTableFilter(v === "__all" ? "all" : v === "__takeaway" ? "" : v)
              }}
            >
              <option value="__all">Tất cả</option>
              <option value="__takeaway">Mang đi</option>
              {tableOptions.filter(Boolean).map((t) => (
                <option key={t} value={t}>Bàn {t}</option>
              ))}
            </select>
          </label>
          <span
            className={`inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-2 text-xs font-medium ${live ? "text-state-success" : "text-text-secondary"}`}
            title={live ? "Realtime đang kết nối" : "Đang dùng làm mới định kỳ"}
          >
            <span className={`h-2 w-2 rounded-full ${live ? "bg-state-success" : "bg-state-warning"}`} aria-hidden />
            {live ? "Realtime" : "Polling"}
          </span>
          <Button variant="secondary" loading={tickets.isFetching} onClick={refresh}>
            Tải lại
          </Button>
        </div>
      </header>

      {s?.unavailable && (
        <div className="mb-4 rounded-[14px] border border-[#F3D9B8] bg-[#FFF1E0] px-4 py-3 text-sm leading-relaxed text-[#5E4636]">
          Backend chưa bật luồng tiếp nhận/in của Barista. Danh sách phiếu vẫn dùng được khi backend trả về.
        </div>
      )}

      {tickets.data?.hasMore && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#F3D9B8] bg-[#FFF1E0] px-4 py-3 text-sm text-[#5E4636]">
          <span>Chỉ hiển thị phiếu đầu tiên; còn phiếu khác chưa tải.</span>
          <Button
            variant="secondary"
            loading={tickets.isFetching}
            onClick={() => void qc.fetchQuery({
              queryKey: ["barista-tickets", branchId, "more"],
              queryFn: () => kitchenApi.baristaTickets({ branchId: branchId ?? undefined, status: "All", offset: items.length, limit: 50 }),
            }).then((page) => {
              void qc.setQueryData(["barista-tickets", branchId], (prev: typeof tickets.data) => {
                if (!prev) return page
                const seen = new Set(prev.items.map((t) => t.id))
                return { ...page, items: [...prev.items, ...page.items.filter((t) => !seen.has(t.id))], offset: 0 }
              })
            })}
          >
            Tải thêm
          </Button>
        </div>
      )}

      <div className="mb-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <StaffMetric label="Chờ tiếp nhận" value={String(waiting)} hint="Cột đầu tiên" emphasize={waiting > 0} />
        <StaffMetric label="Đang pha chế" value={String(brewing)} hint="Đang làm trên quầy" />
        <StaffMetric label="Món hoàn thành hôm nay" value={String(s?.completedCups ?? 0)} hint={`${s?.completedOrders ?? 0} phiếu đã xong`} />
        <StaffMetric
          label="Xử lý trung bình"
          value={s?.averageSeconds != null ? duration(s.averageSeconds) : "—"}
          hint={s?.averageSeconds == null ? "Chưa có dữ liệu" : "Từ tiếp nhận đến hoàn thành"}
        />
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <StaffActionTile label="Sơ đồ bàn" hint="Xem khu vực, không thu tiền" icon={queueIcon("M3 6h18M3 12h18M3 18h18M8 6v12M16 6v12")} onClick={() => navigate("floor-plan-view")} />
        <StaffActionTile label="Lịch sử đơn" hint="Đơn đã bán tại quầy" icon={queueIcon("M4 6h16M4 12h16M4 18h10")} onClick={() => navigate("staff-orders")} />
        <StaffActionTile label="Ca làm việc" hint="Lịch ca và chấm công" icon={queueIcon("M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18")} onClick={() => navigate("cashier-shift")} />
        <StaffActionTile label="Phiếu lương" hint="Lương của tôi" icon={queueIcon("M4 7h16v10H4zM4 11h16")} onClick={() => navigate("my-payslips")} />
      </div>

      {(tableSummary.data?.length ?? 0) > 0 && (
        <div className="mb-4 rounded-[16px] border border-border/80 bg-surface p-4">
          <p className="mb-2 text-sm font-semibold text-text-primary">Việc còn lại theo bàn</p>
          <ul className="flex flex-wrap gap-2">
            {tableSummary.data!.map((r) => (
              <li key={`${r.tableNumber ?? "takeaway"}|${r.status}`} className="rounded-[12px] border border-border bg-bg-warm/60 px-3 py-2">
                <p className="text-sm font-semibold text-text-primary">{r.tableNumber ? `Bàn ${r.tableNumber}` : "Mang đi"}</p>
                <p className="text-xs text-text-secondary">{STATUS_LABEL[r.status]} · {r.orders} phiếu · {r.cups} ly</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <QueryBoundary query={tickets}>
        {() => (
          <>
            {/* Compact / medium: column tabs */}
            <div className="mb-3 flex flex-wrap gap-2 xl:hidden" role="tablist" aria-label="Cột hàng chờ">
              {COLUMNS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="tab"
                  aria-selected={columnTab === c.key}
                  onClick={() => { setColumnTab(c.key); setMobileDetail(false) }}
                  className={`aicos-chip ${columnTab === c.key ? "aicos-chip-on" : "aicos-chip-outline"}`}
                >
                  {c.label} ({byColumn[c.key].length})
                </button>
              ))}
            </div>

            {/* Mobile: list OR detail */}
            <div className="lg:hidden">
              {mobileDetail && selected ? (
                <div className="rounded-[18px] border border-border bg-surface shadow-[0_12px_28px_-24px_rgb(36_22_16/0.4)]">
                  {detailPanel}
                </div>
              ) : (
                <TicketColumn
                  label={COLUMNS.find((c) => c.key === columnTab)!.label}
                  tickets={byColumn[columnTab]}
                  selectedId={selectedId}
                  nowMs={nowMs}
                  onSelect={selectTicket}
                  emptyHint={tableFilter !== "all" ? "Không có phiếu với lọc bàn hiện tại." : "Hàng chờ đang trống."}
                />
              )}
            </div>

            {/* Medium: list + detail */}
            <div className="hidden min-h-[28rem] gap-3 lg:flex xl:hidden">
              <div className="min-w-0 flex-1">
                <TicketColumn
                  label={COLUMNS.find((c) => c.key === columnTab)!.label}
                  tickets={byColumn[columnTab]}
                  selectedId={selectedId}
                  nowMs={nowMs}
                  onSelect={selectTicket}
                  emptyHint={tableFilter !== "all" ? "Không có phiếu với lọc bàn hiện tại." : "Hàng chờ đang trống."}
                />
              </div>
              <aside className="flex w-[340px] shrink-0 flex-col overflow-hidden rounded-[18px] border border-border bg-surface shadow-[0_12px_28px_-24px_rgb(36_22_16/0.4)]">
                <TicketDetail
                  ticket={selected}
                  busy={!!selected && busyId === selected.id}
                  labelsBusy={!!selected && labels.isPending && labels.variables === selected.orderId}
                  onAccept={() => selected && setAccepting(selected)}
                  onFinish={() => selected && setFinishing(selected)}
                  onRemake={() => { if (selected) { setRemaking(selected); setReason("") } }}
                  onFail={() => { if (selected) { setFailing(selected); setReason("") } }}
                  onLabels={() => selected && labels.mutate(selected.orderId)}
                />
              </aside>
            </div>

            {/* Wide: 3 columns + detail — matches desktop KdsBoard */}
            <div className="hidden min-h-[32rem] gap-3 xl:flex">
              {COLUMNS.map((c) => (
                <div key={c.key} className="min-w-0 flex-1">
                  <TicketColumn
                    label={`${c.label} (${byColumn[c.key].length})`}
                    tickets={byColumn[c.key]}
                    selectedId={selectedId}
                    nowMs={nowMs}
                    onSelect={selectTicket}
                    emptyHint="Không có phiếu."
                  />
                </div>
              ))}
              <aside className="flex w-[380px] shrink-0 flex-col overflow-hidden rounded-[18px] border border-border bg-surface shadow-[0_12px_28px_-24px_rgb(36_22_16/0.4)]">
                <TicketDetail
                  ticket={selected}
                  busy={!!selected && busyId === selected.id}
                  labelsBusy={!!selected && labels.isPending && labels.variables === selected.orderId}
                  onAccept={() => selected && setAccepting(selected)}
                  onFinish={() => selected && setFinishing(selected)}
                  onRemake={() => { if (selected) { setRemaking(selected); setReason("") } }}
                  onFail={() => { if (selected) { setFailing(selected); setReason("") } }}
                  onLabels={() => selected && labels.mutate(selected.orderId)}
                />
              </aside>
            </div>
          </>
        )}
      </QueryBoundary>

      <Modal
        open={!!labels.data}
        title="Nhãn ly"
        onClose={() => labels.reset()}
        footer={<><Button variant="secondary" onClick={() => labels.reset()}>Đóng</Button><Button onClick={() => window.print()}>In nhãn</Button></>}
      >
        <ul className="grid gap-3 sm:grid-cols-2">
          {(labels.data ?? []).map((l) => (
            <li key={l.id} className="rounded-[12px] border border-border p-3 text-sm">
              <p className="flex justify-between font-semibold text-text-primary"><span>{l.code}</span><span>{l.cup}</span></p>
              <p className="mt-1 font-medium text-text-primary">{l.product}</p>
              {l.details && <p className="text-text-secondary">{l.details}</p>}
              <p className="mt-1 text-xs text-text-secondary">{l.table ? `Bàn ${l.table}` : "Mang đi"}</p>
            </li>
          ))}
        </ul>
      </Modal>

      <ConfirmDialog
        open={!!accepting}
        loading={accept.isPending}
        title={`Tiếp nhận phiếu ${accepting?.orderCode ?? ""}?`}
        message="Phiếu được giao cho bạn và bắt đầu pha. Chỉ nhận khi bạn thực sự bắt đầu làm."
        confirmLabel="Tiếp nhận đơn"
        onCancel={() => setAccepting(null)}
        onConfirm={() => accepting && accept.mutate(accepting)}
      />
      <ConfirmDialog
        open={!!finishing}
        loading={finish.isPending}
        title={`Hoàn thành toàn bộ món?`}
        message={`Phiếu ${finishing?.orderCode ?? ""} sẽ chuyển sang Sẵn sàng để phục vụ.`}
        confirmLabel="Hoàn thành"
        onCancel={() => setFinishing(null)}
        onConfirm={() => finishing && finish.mutate(finishing)}
      />
      <ConfirmDialog
        open={!!remaking}
        requireReason
        reason={reason}
        onReason={setReason}
        loading={remake.isPending}
        title={`Pha lại ${remaking?.orderCode ?? ""}?`}
        message="Phiếu quay lại hàng chờ ở lượt pha mới. Ghi lý do (ví dụ sai công thức, đổ)."
        confirmLabel="Pha lại"
        onCancel={() => { setRemaking(null); setReason("") }}
        onConfirm={() => remaking && remake.mutate({ t: remaking, reason: reason.trim() || "Pha lại" })}
      />
      <ConfirmDialog
        open={!!failing}
        danger
        requireReason
        reason={reason}
        onReason={setReason}
        loading={fail.isPending}
        title={`Không thực hiện được ${failing?.orderCode ?? ""}?`}
        message="Khách sẽ được báo và không bị tính tiền đơn này. Ghi rõ lý do, ví dụ hết nguyên liệu."
        confirmLabel="Xác nhận"
        onCancel={() => { setFailing(null); setReason("") }}
        onConfirm={() => failing && fail.mutate({ t: failing, reason: reason.trim() || "Không làm được" })}
      />
    </PageFrame>
  )
}

function TicketColumn({
  label,
  tickets,
  selectedId,
  nowMs,
  onSelect,
  emptyHint,
}: {
  label: string
  tickets: BaristaTicket[]
  selectedId: string | null
  nowMs: number
  onSelect: (t: BaristaTicket) => void
  emptyHint: string
}) {
  return (
    <section className="flex h-full min-h-[22rem] flex-col rounded-[18px] border border-border/80 bg-bg-warm/40 p-3">
      <h2 className="mb-2 px-1 text-sm font-bold text-text-primary">{label}</h2>
      {tickets.length === 0 ? (
        <EmptyState title="Không có phiếu" description={emptyHint} />
      ) : (
        <ul className="flex-1 space-y-2 overflow-auto pr-0.5">
          {tickets.map((t) => (
            <TicketTile
              key={t.id}
              ticket={t}
              selected={selectedId === t.id}
              nowMs={nowMs}
              onSelect={() => onSelect(t)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Compact selectable tile — selecting never starts work (desktop parity). */
function TicketTile({
  ticket,
  selected,
  nowMs,
  onSelect,
}: {
  ticket: BaristaTicket
  selected: boolean
  nowMs: number
  onSelect: () => void
}) {
  const minutes = ageMinutes(ticket.createdAtUtc, nowMs)
  const late = minutes >= 10
  const blocked = ticket.recoveryHoldReason != null || ticket.cancellationPending
  const accepted = ticket.acceptance !== null

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={`w-full rounded-[12px] border p-3 text-left transition-[box-shadow,border-color,background-color] ${
          selected
            ? "border-terracotta bg-[#F8EEE2] shadow-[0_8px_20px_-16px_rgb(74_40_20/0.55)]"
            : "border-border bg-surface hover:border-terracotta/50"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="truncate text-[15px] font-extrabold text-text-primary">{ticket.orderCode}</p>
          <span className={`shrink-0 text-xs font-bold tabular-nums ${late ? "text-state-danger" : "text-text-secondary"}`}>
            {minutes} phút
          </span>
        </div>
        <p className="mt-1 text-[13px] text-text-secondary">{locationOf(ticket)}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-sand px-2 py-0.5 text-[11px] font-semibold text-clay">{ticket.totalCups} món</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${blocked ? "bg-[#FBE3CF] text-[#8A5A2B]" : "bg-bg-warm text-text-primary"}`}>
            {accepted ? STATUS_LABEL[ticket.status] : "Chờ tiếp nhận"}
          </span>
          {ticket.fulfillmentMode === "CupV1" && (
            <span className="rounded-full bg-bg-warm px-2 py-0.5 text-[11px] font-semibold text-text-secondary">Theo từng ly</span>
          )}
        </div>
      </button>
    </li>
  )
}

function TicketDetail({
  ticket,
  busy,
  labelsBusy,
  onBack,
  showBack,
  onAccept,
  onFinish,
  onRemake,
  onFail,
  onLabels,
}: {
  ticket: BaristaTicket | null
  busy: boolean
  labelsBusy: boolean
  onBack?: () => void
  showBack?: boolean
  onAccept: () => void
  onFinish: () => void
  onRemake: () => void
  onFail: () => void
  onLabels: () => void
}) {
  if (!ticket) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="font-serif text-xl text-text-primary">Chọn một phiếu</p>
        <p className="max-w-[16rem] text-sm text-text-secondary">Chi tiết món, ghi chú và thao tác pha chế hiện ở đây.</p>
      </div>
    )
  }

  const col = columnOf(ticket)
  const blocked = ticket.recoveryHoldReason != null || ticket.cancellationPending
  const accepted = ticket.acceptance !== null

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {showBack && onBack && (
          <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-clay hover:text-terracotta">
            ← Danh sách phiếu
          </button>
        )}
        <h2 className="font-serif text-[1.55rem] font-normal text-ink">{ticket.orderCode}</h2>
        <p className="mt-0.5 text-sm text-text-secondary">{locationOf(ticket)}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <StatusPill tone={col === "ready" ? "success" : col === "brewing" ? "pending" : "neutral"}>
            {accepted ? STATUS_LABEL[ticket.status] : "Chờ tiếp nhận"}
          </StatusPill>
          <span className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-clay">{ticket.totalCups} món</span>
          <span className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-clay">
            {ticket.fulfillmentMode === "CupV1" ? "Theo từng ly" : "Theo toàn đơn"}
          </span>
        </div>
        <p className="mt-3 text-[13px] text-text-secondary">Xuống Bar: {formatTime(ticket.createdAtUtc)}</p>
        {ticket.acceptance && (
          <p className="text-[13px] text-text-secondary">
            Tiếp nhận: {ticket.acceptance.acceptedName || "Nhân viên"} · {formatTime(ticket.acceptance.acceptedAtUtc)}
            {ticket.acceptance.completedAtUtc ? ` · hoàn thành ${formatTime(ticket.acceptance.completedAtUtc)}` : ""}
          </p>
        )}
        {ticket.remakeCount > 0 && (
          <p className="text-[13px] text-text-secondary">Lượt pha {ticket.remakeCount + 1}</p>
        )}
        {ticket.cancellationPending && (
          <p className="mt-2 rounded-[10px] bg-pending-bg px-3 py-2 text-xs text-[#8A5A2B]">
            Đơn đang được xác minh hủy. Không nhận hoặc pha cho đến khi hệ thống xác nhận kết quả.
          </p>
        )}
        {ticket.recoveryHoldReason && (
          <p className="mt-2 rounded-[10px] bg-pending-bg px-3 py-2 text-xs text-[#8A5A2B]">
            Phiếu cần quản lý kiểm tra phục hồi. Đã khóa thao tác pha chế.
          </p>
        )}

        <hr className="my-4 border-border" />
        <ul className="space-y-3">
          {ticket.items.map((i) => (
            <li key={i.id} className="flex gap-3">
              <span className="text-base font-extrabold text-terracotta">{i.quantity}×</span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-text-primary">{i.productName}</span>
                <span className="block text-[13px] text-text-secondary">{i.note || "Không ghi chú"}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="shrink-0 border-t border-border p-3">
        {col === "ready" ? (
          <p className="mb-2 text-[13px] text-state-success">Đã xong, chờ nhân viên phục vụ nhận.</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {col === "waiting" && (
            <Button className="flex-1 py-3" loading={busy} disabled={blocked} disabledReason="Phiếu đang bị khóa" onClick={onAccept}>
              Tiếp nhận đơn
            </Button>
          )}
          {col === "brewing" && ticket.fulfillmentMode === "WholeOrder" && (
            <Button className="flex-1 py-3" loading={busy} disabled={blocked} disabledReason="Phiếu đang bị khóa" onClick={onFinish}>
              Hoàn thành toàn bộ món
            </Button>
          )}
          {col === "ready" && (
            <Button variant="secondary" loading={busy} onClick={onRemake}>Pha lại</Button>
          )}
          <Button variant="secondary" loading={labelsBusy} onClick={onLabels}>Nhãn ly</Button>
          {col !== "ready" && (
            <Button variant="danger" disabled={busy} onClick={onFail}>Không làm được</Button>
          )}
        </div>
      </div>
    </div>
  )
}
