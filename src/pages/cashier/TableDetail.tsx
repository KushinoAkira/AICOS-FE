import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router"
import type { Page } from "../../App"
import { OrderStatusPill } from "../../components/OrderStatusPill"
import { PageFrame } from "../../components/PageFrame"
import { StaffPanel } from "../../components/staff/StaffChrome"
import { Banner, Button, EmptyState, Field, Modal, QueryBoundary, StatusPill } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { ordersApi, type Order } from "../../lib/api/orders"
import { billOfOrders, isTableSettled, sessionOpsApi } from "../../lib/api/sessionOps"
import { formatDateTime, formatTime, formatVND } from "../../lib/format"
import { canTransition, tableStateOf } from "../../lib/orderStateMachine"
import { pathFor } from "../../router/pages"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"

/**
 * Cashier table session hub (Mobile MainTableDetail parity).
 * Rounds + transfer / seating / discount / split draft / history / bill.
 */
export default function CashierTableDetail({ navigate }: { navigate: (p: Page, params?: Record<string, string>) => void }) {
  const { tableCode: rawCode = "" } = useParams()
  const tableCode = decodeURIComponent(rawCode)
  const routerNavigate = useNavigate()
  const { branchId } = useActiveBranch()
  const qc = useQueryClient()
  const { showToast } = useToast()
  const live = useBranchRealtime()

  const tables = useQuery({
    queryKey: ["tables", branchId],
    queryFn: () => ordersApi.tables(),
    refetchInterval: pollWhile(live, 5000),
    enabled: !!branchId,
  })
  const session = useQuery({
    queryKey: ["table-session", tableCode, branchId],
    queryFn: () => sessionOpsApi.sessionByTable(tableCode, branchId ?? undefined),
    refetchInterval: pollWhile(live, 8000),
    enabled: !!tableCode,
  })
  const sessions = useQuery({
    queryKey: ["qr-sessions", branchId],
    queryFn: () => sessionOpsApi.sessions(branchId ?? undefined),
    enabled: !!branchId,
  })

  const table = useMemo(
    () => (tables.data ?? []).find((t) => t.code === tableCode) ?? null,
    [tables.data, tableCode],
  )

  const [canceling, setCanceling] = useState<Order | null>(null)
  const [reason, setReason] = useState("")
  const [transferOpen, setTransferOpen] = useState(false)
  const [targetId, setTargetId] = useState("")
  const [historyOpen, setHistoryOpen] = useState(false)
  const [seatingOpen, setSeatingOpen] = useState(false)
  const [linkTarget, setLinkTarget] = useState("")
  const [discountOpen, setDiscountOpen] = useState(false)
  const [discMode, setDiscMode] = useState<"percent" | "amount">("amount")
  const [discValue, setDiscValue] = useState("")
  const [discReason, setDiscReason] = useState("")

  const history = useQuery({
    queryKey: ["transfer-history", session.data?.id],
    queryFn: () => sessionOpsApi.transferHistory(session.data!.id),
    enabled: historyOpen && !!session.data?.id,
  })
  const seating = useQuery({
    queryKey: ["seating-link", session.data?.id],
    queryFn: () => sessionOpsApi.seatingLink(session.data!.id),
    enabled: !!session.data?.id,
  })
  const discount = useQuery({
    queryKey: ["session-discount", session.data?.id],
    queryFn: () => sessionOpsApi.discount(session.data!.id),
    enabled: discountOpen && !!session.data?.id,
  })

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["tables"] })
    void qc.invalidateQueries({ queryKey: ["table-session"] })
    void qc.invalidateQueries({ queryKey: ["qr-sessions"] })
    void qc.invalidateQueries({ queryKey: ["orders"] })
    void qc.invalidateQueries({ queryKey: ["seating-link"] })
    void qc.invalidateQueries({ queryKey: ["session-discount"] })
    void qc.invalidateQueries({ queryKey: ["transfer-history"] })
  }

  const serve = useMutation({
    mutationFn: (o: Order) => ordersApi.transition(o.id, { status: o.channel === "takeaway" ? "PickedUp" : "Served" }),
    onSuccess: (o) => { refresh(); showToast(`Đã giao ${o.code}.`, "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const cancel = useMutation({
    mutationFn: (v: { o: Order; reason: string }) => ordersApi.transition(v.o.id, { status: "Cancelled", reason: v.reason }),
    onSuccess: (o) => { refresh(); setCanceling(null); setReason(""); showToast(`Đã hủy ${o.code}.`, "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const transfer = useMutation({
    mutationFn: async () => {
      const sessionId = session.data?.id
      if (!sessionId) throw new Error("Chưa có phiên bàn đang mở.")
      if (!table?.dbId) throw new Error("Thiếu mã bàn nguồn.")
      const target = (tables.data ?? []).find((t) => t.dbId === targetId || t.id === targetId)
      if (!target?.qrToken) throw new Error("Chọn bàn đích còn trống.")
      return sessionOpsApi.transfer(sessionId, { expectedTableId: table.dbId, targetQrToken: target.qrToken })
    },
    onSuccess: (r) => {
      refresh()
      setTransferOpen(false)
      setTargetId("")
      showToast(`Đã chuyển sang bàn ${r.tableCode}.`, "success")
      routerNavigate(pathFor("cashier-table-detail", { tableCode: r.tableCode }))
    },
    onError: (e) => showToast(e.message, "error"),
  })

  const link = useMutation({
    mutationFn: () => sessionOpsApi.linkSeating(session.data!.id, linkTarget),
    onSuccess: () => { refresh(); setLinkTarget(""); showToast("Đã ghép chỗ (hóa đơn vẫn riêng).", "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const unlink = useMutation({
    mutationFn: () => sessionOpsApi.unlinkSeating(session.data!.id),
    onSuccess: () => { refresh(); showToast("Đã tách khỏi nhóm chỗ.", "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const saveDiscount = useMutation({
    mutationFn: () => {
      const d = discount.data
      if (!d || !session.data) throw new Error("Chưa tải giảm giá.")
      return sessionOpsApi.setDiscount(session.data.id, {
        mode: discMode,
        value: Number(discValue),
        reason: discReason.trim(),
        fingerprint: d.fingerprint,
        revision: d.revision,
      })
    },
    onSuccess: () => {
      refresh()
      setDiscountOpen(false)
      showToast("Đã lưu giảm giá phiên.", "success")
    },
    onError: (e) => showToast(e.message, "error"),
  })

  const emptyTargets = (tables.data ?? []).filter((t) => t.code !== tableCode && t.orders.length === 0 && t.qrToken)
  const linkCandidates = (sessions.data ?? []).filter((s) => s.id !== session.data?.id && s.tableCode !== tableCode)

  const state = table
    ? isTableSettled(table)
      ? "settled"
      : tableStateOf(table.orders.length ? { open: true, billRequested: table.billRequested } : null)
    : "Empty"
  const due = table ? billOfOrders(table.orders) : 0
  const seatingMembers = seating.data?.members.filter((m) => m.tableCode !== tableCode) ?? []

  return (
    <PageFrame
      page="cashier-table-detail"
      navigate={navigate}
      uc="UC-28"
      eyebrow="Phiên bàn"
      title={table ? `Bàn ${table.code}` : `Bàn ${tableCode}`}
      subtitle={table ? `${table.areaName ?? "Khu vực"} · ${table.seats} chỗ` : "Chi tiết phiên bàn"}
      action={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => navigate("cashier-tables")}>Sơ đồ bàn</Button>
          {table && state !== "Empty" && (
            <Button onClick={() => navigate("cashier-session-bill", { tableCode })}>
              {state === "settled" ? "Đóng phiên" : "Thu tiền / Bill"}
            </Button>
          )}
        </div>
      }
    >
      <QueryBoundary query={tables}>
        {() => {
          if (!table) {
            return (
              <EmptyState
                title="Không tìm thấy bàn"
                description={`Không có bàn ${tableCode} ở chi nhánh hiện tại.`}
                action={<Button onClick={() => navigate("cashier-tables")}>Về sơ đồ</Button>}
              />
            )
          }
          return (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
              <section className="space-y-4">
                <StaffPanel tone="warm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      {state === "settled" ? <StatusPill tone="success">Đã thanh toán</StatusPill>
                        : state === "AwaitingPayment" ? <StatusPill tone="danger">Gọi tính tiền</StatusPill>
                          : state === "InService" ? <StatusPill tone="pending">Đang phục vụ</StatusPill>
                            : <StatusPill tone="neutral">Trống</StatusPill>}
                      {table.billRequested && table.billMethod && (
                        <span className="text-sm text-text-secondary">
                          Khách muốn trả {table.billMethod === "Transfer" ? "chuyển khoản" : "tiền mặt"}
                        </span>
                      )}
                      {seatingMembers.length > 0 && (
                        <StatusPill tone="info">Ghép chỗ với {seatingMembers.map((m) => m.tableCode).join(", ")}</StatusPill>
                      )}
                    </div>
                    <p className="font-serif text-3xl tabular-nums text-ink">{formatVND(due)}</p>
                  </div>
                </StaffPanel>

                {table.orders.length === 0 ? (
                  <EmptyState
                    title="Chưa có đơn trên bàn"
                    description="Tạo đơn tại quầy gắn với bàn này, hoặc chờ khách gọi món qua QR."
                    action={<Button onClick={() => navigate("cashier-pos")}>Tạo đơn</Button>}
                  />
                ) : (
                  <ul className="space-y-3">
                    {[...table.orders].sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc)).map((o) => (
                      <OrderRound
                        key={o.id}
                        order={o}
                        serving={serve.isPending && serve.variables?.id === o.id}
                        onServe={() => serve.mutate(o)}
                        onCancel={() => { setCanceling(o); setReason("") }}
                      />
                    ))}
                  </ul>
                )}
              </section>

              <aside className="space-y-4">
                <StaffPanel
                  title="Thao tác phiên"
                  hint={
                    session.data
                      ? `Mở lúc ${formatDateTime(session.data.openedAtUtc)} · ${session.data.orderCount} đơn`
                      : "Chưa gắn được phiên QR — vẫn thao tác theo đơn trên bàn."
                  }
                >
                  <div className="flex flex-col gap-2">
                    <Button variant="secondary" onClick={() => navigate("cashier-pos")}>Thêm món (POS)</Button>
                    <Button
                      variant="secondary"
                      disabled={!session.data || !table.dbId || emptyTargets.length === 0}
                      disabledReason={!session.data ? "Chưa có phiên để chuyển" : emptyTargets.length === 0 ? "Không còn bàn trống" : "Thiếu mã bàn"}
                      onClick={() => { setTransferOpen(true); setTargetId("") }}
                    >
                      Chuyển bàn
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!session.data}
                      disabledReason="Cần phiên QR"
                      onClick={() => setSeatingOpen(true)}
                    >
                      Ghép chỗ
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!session.data}
                      disabledReason="Cần phiên QR"
                      onClick={() => { setDiscountOpen(true); setDiscValue(""); setDiscReason("") }}
                    >
                      Giảm giá phiên
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!session.data}
                      disabledReason="Cần phiên QR"
                      onClick={() => navigate("cashier-split-draft", { tableCode })}
                    >
                      Tách bill nháp
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!session.data}
                      disabledReason="Cần phiên QR"
                      onClick={() => setHistoryOpen(true)}
                    >
                      Lịch sử chuyển bàn
                    </Button>
                    <Button
                      disabled={state === "Empty"}
                      disabledReason="Bàn trống"
                      onClick={() => navigate("cashier-session-bill", { tableCode })}
                    >
                      {state === "settled" ? "Hoàn thành / đóng phiên" : "Mở bill & thu tiền"}
                    </Button>
                  </div>
                </StaffPanel>

                {table.billRequested && state !== "settled" && (
                  <Banner tone="warn">Khách đã gọi tính tiền. Ưu tiên mở bill và thu.</Banner>
                )}
                {seating.data?.unavailable && (
                  <Banner>Ghép chỗ chưa bật trên Backend — nút vẫn mở để xem trạng thái.</Banner>
                )}
              </aside>
            </div>
          )
        }}
      </QueryBoundary>

      <Modal
        open={!!canceling}
        title={`Hủy đơn ${canceling?.code ?? ""}`}
        onClose={() => setCanceling(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCanceling(null)}>Đóng</Button>
            <Button
              variant="danger"
              loading={cancel.isPending}
              disabled={!reason.trim()}
              disabledReason="Nhập lý do hủy"
              onClick={() => canceling && cancel.mutate({ o: canceling, reason: reason.trim() })}
            >
              Xác nhận hủy
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-text-secondary">Chỉ hủy khi đơn chưa vào pha chế sâu hoặc Backend cho phép. Lý do được ghi nhật ký.</p>
        <textarea
          className="min-h-24 w-full rounded-[12px] border border-border bg-bg-base px-3 py-2 text-sm"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Lý do hủy"
        />
      </Modal>

      <Modal
        open={transferOpen}
        title="Chuyển bàn"
        onClose={() => setTransferOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTransferOpen(false)}>Đóng</Button>
            <Button loading={transfer.isPending} disabled={!targetId} disabledReason="Chọn bàn đích" onClick={() => transfer.mutate()}>
              Xác nhận chuyển
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-text-secondary">Chỉ chuyển sang bàn trống cùng chi nhánh. Phiên và đơn đi theo bàn mới.</p>
        <ul className="max-h-64 space-y-2 overflow-auto">
          {emptyTargets.map((t) => (
            <li key={t.dbId ?? t.id}>
              <button
                type="button"
                onClick={() => setTargetId(t.dbId ?? t.id)}
                className={`w-full rounded-[12px] border px-4 py-3 text-left text-sm ${targetId === (t.dbId ?? t.id) ? "border-espresso bg-sand" : "border-border bg-surface"}`}
              >
                <b className="text-text-primary">Bàn {t.code}</b>
                <span className="mt-0.5 block text-text-secondary">{t.areaName ?? "Khu vực"} · {t.seats} chỗ</span>
              </button>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal
        open={historyOpen}
        title="Lịch sử chuyển bàn"
        onClose={() => setHistoryOpen(false)}
        footer={<Button variant="secondary" onClick={() => setHistoryOpen(false)}>Đóng</Button>}
      >
        <QueryBoundary query={history}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-text-secondary">Chưa có lần chuyển nào, hoặc Backend chưa bật lịch sử.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="rounded-[12px] border border-border px-3 py-2">
                    <b className="text-text-primary">{r.sourceCode || "?"} → {r.tableCode}</b>
                    <span className="mt-0.5 block text-text-secondary">{formatDateTime(r.createdAtUtc)} · {r.syncStatus}</span>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryBoundary>
      </Modal>

      <Modal
        open={seatingOpen}
        title="Ghép chỗ"
        onClose={() => setSeatingOpen(false)}
        footer={<Button variant="secondary" onClick={() => setSeatingOpen(false)}>Đóng</Button>}
      >
        <p className="mb-3 text-sm text-text-secondary">
          Ghép chỗ để phục vụ chung — mỗi bàn giữ hóa đơn riêng. Không phải ghép bill.
        </p>
        {seating.data?.unavailable ? (
          <Banner>Backend chưa bật seating-link.</Banner>
        ) : (
          <>
            {seatingMembers.length > 0 && (
              <div className="mb-4 rounded-[12px] bg-sand px-3 py-2 text-sm">
                Đang ghép với: <b>{seatingMembers.map((m) => m.tableCode).join(", ")}</b>
                <Button className="mt-2" variant="secondary" loading={unlink.isPending} onClick={() => unlink.mutate()}>
                  Tách khỏi nhóm
                </Button>
              </div>
            )}
            <ul className="max-h-56 space-y-2 overflow-auto">
              {linkCandidates.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setLinkTarget(s.id)}
                    className={`w-full rounded-[12px] border px-4 py-3 text-left text-sm ${linkTarget === s.id ? "border-espresso bg-sand" : "border-border"}`}
                  >
                    <b>Bàn {s.tableCode}</b>
                    <span className="mt-0.5 block text-text-secondary">{formatVND(s.due)} còn lại</span>
                  </button>
                </li>
              ))}
            </ul>
            <Button
              className="mt-3 w-full"
              loading={link.isPending}
              disabled={!linkTarget}
              disabledReason="Chọn bàn để ghép"
              onClick={() => link.mutate()}
            >
              Ghép chỗ với bàn đã chọn
            </Button>
          </>
        )}
      </Modal>

      <Modal
        open={discountOpen}
        title="Giảm giá phiên"
        onClose={() => setDiscountOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDiscountOpen(false)}>Đóng</Button>
            <Button
              loading={saveDiscount.isPending}
              disabled={!discount.data?.canEdit || discReason.trim().length < 5 || !Number(discValue)}
              disabledReason={!discount.data?.canEdit ? "Không chỉnh được lúc này" : "Nhập giá trị và lý do (≥5 ký tự)"}
              onClick={() => saveDiscount.mutate()}
            >
              Lưu giảm giá
            </Button>
          </>
        }
      >
        <QueryBoundary query={discount}>
          {(d) =>
            d.unavailable ? (
              <Banner>{d.unavailableMessage}</Banner>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-text-secondary">
                  Tạm tính {formatVND(d.subtotal)} · đã giảm {formatVND(d.discount)} · còn {formatVND(d.total)}
                  {d.reasonCode ? ` · ${d.reasonCode}` : ""}
                </p>
                <div className="flex gap-2">
                  {(["amount", "percent"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDiscMode(m)}
                      className={`rounded-full px-4 py-2 text-sm ${discMode === m ? "bg-espresso text-white" : "border border-border"}`}
                    >
                      {m === "amount" ? "Số tiền" : "Phần trăm"}
                    </button>
                  ))}
                </div>
                <Field
                  label={discMode === "amount" ? "Số tiền giảm (₫)" : "Phần trăm (%)"}
                  value={discValue}
                  onChange={(e) => setDiscValue(e.target.value.replace(/\D/g, ""))}
                  inputMode="numeric"
                />
                <Field label="Lý do" value={discReason} onChange={(e) => setDiscReason(e.target.value)} placeholder="Ví dụ: khách thân thiết, món chậm…" />
              </div>
            )
          }
        </QueryBoundary>
      </Modal>
    </PageFrame>
  )
}

function OrderRound({
  order,
  serving,
  onServe,
  onCancel,
}: {
  order: Order
  serving: boolean
  onServe: () => void
  onCancel: () => void
}) {
  const canServe = !order.deliveredAtUtc && canTransition(order.status, order.channel === "takeaway" ? "PickedUp" : "Served", order.channel)
  const canCancel = canTransition(order.status, "Cancelled", order.channel)
  return (
    <li className="rounded-[16px] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex flex-wrap items-center gap-2">
            <b className="text-text-primary">{order.code}</b>
            <OrderStatusPill status={order.status} />
            <span className="text-xs text-text-secondary">{formatTime(order.createdAtUtc)}</span>
          </p>
          <ul className="mt-2 space-y-1 text-sm text-text-primary">
            {order.lines.map((l, i) => (
              <li key={i}>
                {l.qty}× <b>{l.name}</b>
                <span className="text-text-secondary">
                  {" "}
                  {[l.size, l.sugar ? `đường ${l.sugar}` : "", l.ice, l.note].filter(Boolean).join(" · ")}
                  {" · "}
                  {formatVND(l.unitPrice * l.qty)}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="font-medium tabular-nums text-text-primary">{formatVND(order.total)}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {canServe && (
          <Button loading={serving} onClick={onServe}>
            {order.channel === "takeaway" ? "Giao cho khách" : "Mang ra bàn"}
          </Button>
        )}
        {order.deliveredAtUtc && order.channel !== "takeaway" && (
          <span className="self-center text-sm font-medium text-state-success">Đã mang ra bàn lúc {formatTime(order.deliveredAtUtc)}</span>
        )}
        {canCancel && (
          <Button variant="danger" disabled={serving} onClick={onCancel}>
            Hủy đơn
          </Button>
        )}
      </div>
    </li>
  )
}
