import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { StaffActionTile, StaffMetric, StaffPanel } from "../../components/staff/StaffChrome"
import { Button, ConfirmDialog, EmptyState, Modal, QueryBoundary, StatusPill } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useToast } from "../../context/ToastContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { kitchenApi, type BaristaTicket, type BaristaTicketStatus } from "../../lib/api/kitchen"
import { ordersApi } from "../../lib/api/orders"
import { formatLongDate, formatTime } from "../../lib/format"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"

/**
 * Barista kiosk — parity with Mobile `MainBaristaScreen` / `BaristaTicketScreen`.
 *
 * The bar works with tickets, not with orders: a ticket is what the bar actually prepares. Every ticket has
 * to be accepted first (`POST /kitchen/barista/tickets/{id}/accept`); only then may the barista start the
 * brewing and mark it ready. The screen shows the four numbers of the bar, the work left on every table and
 * the tickets, with big touch targets for a tablet.
 */

const FILTERS: { key: "All" | "Waiting" | "Brewing" | "ReadyForPickup"; label: string }[] = [
  { key: "All", label: "Tất cả" },
  { key: "Waiting", label: "Chờ tiếp nhận" },
  { key: "Brewing", label: "Đang pha" },
  { key: "ReadyForPickup", label: "Sẵn sàng" },
]

/** The label of a ticket state, in the words of the bar. */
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

/** "1 phút 20 giây" for the average handling time of the bar. */
function duration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  if (m <= 0) return `${s} giây`
  return `${m} phút${s ? ` ${s} giây` : ""}`
}

export default function BaristaQueue({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { branchId } = useActiveBranch()
  const { showToast } = useToast()
  const live = useBranchRealtime()
  const [filter, setFilter] = useState<"All" | "Waiting" | "Brewing" | "ReadyForPickup">("All")
  const [accepting, setAccepting] = useState<BaristaTicket | null>(null)
  const [finishing, setFinishing] = useState<BaristaTicket | null>(null)
  const [remaking, setRemaking] = useState<BaristaTicket | null>(null)
  const [failing, setFailing] = useState<BaristaTicket | null>(null)
  const [reason, setReason] = useState("")

  const tickets = useQuery({
    queryKey: ["barista-tickets", branchId, filter],
    queryFn: () => kitchenApi.baristaTickets({ branchId: branchId ?? undefined, status: filter, limit: 50 }),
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

  /** Taking the preparation cycle over — the first step of every ticket. */
  const accept = useMutation({
    mutationFn: (t: BaristaTicket) => kitchenApi.accept(t.id, { expectedStatus: t.status, expectedRemakeCount: t.remakeCount }),
    onSuccess: () => {
      refresh()
      setAccepting(null)
      showToast("Đã tiếp nhận phiếu. Bắt đầu pha ngay.", "success")
    },
    onError: (e) => { refresh(); showToast(e.message, "error") },
  })

  /** The whole ticket is brewed: it goes to "ready for pickup" for the counter. */
  const finish = useMutation({
    mutationFn: (t: BaristaTicket) => kitchenApi.setStatus(t.id, { status: "ReadyForPickup", expectedStatus: t.status, expectedRemakeCount: t.remakeCount }),
    onSuccess: () => {
      refresh()
      setFinishing(null)
      showToast("Đã hoàn thành toàn bộ món trong phiếu.", "success")
    },
    onError: (e) => { refresh(); showToast(e.message, "error") },
  })

  /** "Pha lại": the ticket goes back to brewing in a new cycle. */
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

  /** The bar cannot make it: the order is marked so the customer is not charged for it. */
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

  const greetName = user?.fullName?.split(/\s+/).filter((w) => w && !/^\d+$/.test(w)).slice(-1)[0] ?? "pha chế"
  const s = summary.data
  const waiting = s?.waiting ?? 0
  const brewing = s?.brewing ?? 0
  const ready = tickets.data?.items.filter((t) => t.status === "ReadyForPickup").length ?? 0

  return (
    <PageFrame page="barista-queue" navigate={navigate} uc="UC-30" bare>
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4 motion-safe:animate-[rise-in_0.55s_ease_both]">
        <div className="min-w-0">
          <p className="text-sm font-medium capitalize text-clay">Pha chế · {formatLongDate(new Date())}</p>
          <h1 className="mt-1.5 font-serif text-[2.35rem] font-normal leading-[1.08] tracking-[-0.02em] text-ink sm:text-[2.75rem]">
            Xin chào, <em className="not-italic text-terracotta sm:italic">{greetName}</em>
          </h1>
          <p className="mt-2 max-w-xl text-base leading-relaxed text-text-secondary">
            Hàng chờ cập nhật trực tiếp — tiếp nhận phiếu trước, rồi pha. Nút lớn cho màn cảm ứng.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {waiting > 0 && <StatusPill tone="pending">{waiting} chờ</StatusPill>}
          {brewing > 0 && <StatusPill tone="success">{brewing} đang pha</StatusPill>}
          {ready > 0 && <StatusPill tone="neutral">{ready} sẵn sàng</StatusPill>}
        </div>
      </header>

      {s?.unavailable && (
        <div className="mb-5 rounded-[16px] border border-[#F3D9B8] bg-[#FFF1E0] px-5 py-4 text-[14.5px] leading-relaxed text-[#5E4636]">
          Backend chưa bật luồng tiếp nhận/in của Barista. Danh sách phiếu vẫn dùng được khi backend trả về.
        </div>
      )}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StaffMetric label="Chờ tiếp nhận" value={String(waiting)} hint="Làm cột này trước" emphasize={waiting > 0} />
        <StaffMetric label="Đang pha chế" value={String(brewing)} hint="Đang làm trên quầy" />
        <StaffMetric label="Món hoàn thành hôm nay" value={String(s?.completedCups ?? 0)} hint={`${s?.completedOrders ?? 0} phiếu đã xong`} />
        <StaffMetric
          label="Xử lý trung bình"
          value={s?.averageSeconds != null ? duration(s.averageSeconds) : "—"}
          hint={s?.averageSeconds == null ? "Chưa có dữ liệu" : "Từ tiếp nhận đến hoàn thành"}
        />
      </div>

      <div className="mb-6 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <StaffActionTile label="Sơ đồ bàn" hint="Xem khu vực, không thu tiền" icon={queueIcon("M3 6h18M3 12h18M3 18h18M8 6v12M16 6v12")} onClick={() => navigate("floor-plan-view")} />
        <StaffActionTile label="Lịch sử đơn" hint="Đơn đã bán tại quầy" icon={queueIcon("M4 6h16M4 12h16M4 18h10")} onClick={() => navigate("staff-orders")} />
        <StaffActionTile label="Ca làm việc" hint="Lịch ca và chấm công" icon={queueIcon("M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18")} onClick={() => navigate("cashier-shift")} />
        <StaffActionTile label="Phiếu lương" hint="Lương của tôi" icon={queueIcon("M4 7h16v10H4zM4 11h16")} onClick={() => navigate("my-payslips")} />
      </div>

      {/* How much work is left on every table (Mobile `_tableCounts`). */}
      <StaffPanel
        className="mb-6"
        title="Việc còn lại theo bàn"
        hint="Số phiếu và số ly của mỗi bàn trong hàng chờ pha chế."
      >
        <QueryBoundary query={tableSummary}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title="Không có phiếu nào đang chờ" />
            ) : (
              <ul className="flex flex-wrap gap-2.5">
                {rows.map((r) => (
                  <li
                    key={`${r.tableNumber ?? "takeaway"}|${r.status}`}
                    className="rounded-[14px] border border-border bg-bg-warm/60 px-4 py-3"
                  >
                    <p className="text-sm font-semibold text-text-primary">{r.tableNumber ? `Bàn ${r.tableNumber}` : "Mang đi"}</p>
                    <p className="mt-0.5 text-xs text-text-secondary">{STATUS_LABEL[r.status]}</p>
                    <p className="mt-1 text-sm tabular-nums text-text-primary">{r.orders} phiếu · {r.cups} ly</p>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryBoundary>
      </StaffPanel>

      <div className="mb-5 flex flex-wrap gap-2" role="radiogroup" aria-label="Lọc phiếu">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="radio"
            aria-checked={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`aicos-chip ${filter === f.key ? "aicos-chip-on" : "aicos-chip-outline"}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <QueryBoundary query={tickets}>
        {(page) =>
          page.items.length === 0 ? (
            <EmptyState title="Không có phiếu phù hợp" description="Hàng chờ đang trống hoặc lọc chưa đúng." />
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {page.items.map((t) => (
                <TicketCard
                  key={t.id}
                  ticket={t}
                  busy={accept.isPending && accept.variables?.id === t.id}
                  onAccept={() => { setAccepting(t); setReason("") }}
                  onFinish={() => { setFinishing(t); setReason("") }}
                  onRemake={() => { setRemaking(t); setReason("") }}
                  onFail={() => { setFailing(t); setReason("") }}
                  onLabels={() => labels.mutate(t.orderId)}
                  labelsBusy={labels.isPending && labels.variables === t.orderId}
                />
              ))}
            </ul>
          )
        }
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
        confirmLabel="Tiếp nhận"
        onCancel={() => setAccepting(null)}
        onConfirm={() => accepting && accept.mutate(accepting)}
      />
      <ConfirmDialog
        open={!!finishing}
        loading={finish.isPending}
        title={`Hoàn thành phiếu ${finishing?.orderCode ?? ""}?`}
        message="Toàn bộ món trong phiếu đã xong. Phiếu chuyển sang sẵn sàng để thu ngân giao món."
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

/** One ticket of the bar, with the actions its state allows. */
function TicketCard({
  ticket,
  busy,
  onAccept,
  onFinish,
  onRemake,
  onFail,
  onLabels,
  labelsBusy,
}: {
  ticket: BaristaTicket
  busy: boolean
  onAccept: () => void
  onFinish: () => void
  onRemake: () => void
  onFail: () => void
  onLabels: () => void
  labelsBusy: boolean
}) {
  const accepted = ticket.acceptance !== null
  const blocked = ticket.recoveryHoldReason != null || ticket.cancellationPending

  return (
    <li className="rounded-[18px] border border-border/80 bg-surface p-5 shadow-[0_12px_28px_-24px_rgb(36_22_16/0.4)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-text-primary">
            {ticket.orderCode} · {ticket.tableNumber ? `Bàn ${ticket.tableNumber}` : "Mang đi"}
          </p>
          <p className="mt-0.5 text-xs text-text-secondary">
            {formatTime(ticket.createdAtUtc)} · {ticket.totalCups} ly
            {ticket.remakeCount > 0 ? ` · lượt pha ${ticket.remakeCount + 1}` : ""}
          </p>
        </div>
        <StatusPill tone={ticket.status === "ReadyForPickup" ? "success" : ticket.status === "Brewing" ? "pending" : "neutral"}>
          {accepted ? STATUS_LABEL[ticket.status] : "Chờ tiếp nhận"}
        </StatusPill>
      </div>

      <ul className="mt-3 space-y-1 text-sm text-text-primary">
        {ticket.items.map((i) => (
          <li key={i.id}>
            {i.quantity}× <b>{i.productName}</b>
            {i.note ? <span className="text-text-secondary"> · {i.note}</span> : null}
          </li>
        ))}
      </ul>

      {ticket.acceptance && (
        <p className="mt-2 text-xs text-text-secondary">
          Tiếp nhận: {ticket.acceptance.acceptedName || "Nhân viên"} · {formatTime(ticket.acceptance.acceptedAtUtc)}
          {ticket.acceptance.completedAtUtc ? ` · hoàn thành ${formatTime(ticket.acceptance.completedAtUtc)}` : ""}
        </p>
      )}
      {ticket.recoveryHoldReason && (
        <p className="mt-2 rounded-[10px] bg-pending-bg px-3 py-2 text-xs text-[#8A5A2B]">
          Phiếu cần quản lý kiểm tra phục hồi — đã khóa pha chế.
        </p>
      )}
      {ticket.cancellationPending && (
        <p className="mt-2 rounded-[10px] bg-pending-bg px-3 py-2 text-xs text-[#8A5A2B]">
          Đơn đang được xác minh hủy — chưa nhận, pha hoặc in cho đến khi Backend xác nhận.
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {!accepted && (
          <Button className="flex-1 py-3" loading={busy} disabled={blocked} disabledReason="Phiếu đang bị khóa" onClick={onAccept}>
            Tiếp nhận đơn
          </Button>
        )}
        {accepted && ticket.status === "Brewing" && (
          <Button className="flex-1 py-3" loading={busy} disabled={blocked} disabledReason="Phiếu đang bị khóa" onClick={onFinish}>
            Đã pha xong
          </Button>
        )}
        {accepted && ticket.status === "ReadyForPickup" && (
          <Button variant="secondary" loading={busy} onClick={onRemake}>Pha lại</Button>
        )}
        <Button variant="secondary" loading={labelsBusy} onClick={onLabels}>Nhãn ly</Button>
        {ticket.status !== "ReadyForPickup" && (
          <Button variant="danger" disabled={busy} onClick={onFail}>Không làm được</Button>
        )}
      </div>
    </li>
  )
}
