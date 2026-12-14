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
import { billOfOrders, isTableSettled, sessionOpsApi, type SeatingBillMode } from "../../lib/api/sessionOps"
import { todayKey } from "../../lib/dates"
import { formatDateTime, formatTime, formatVND } from "../../lib/format"
import { canTransition, tableStateOf } from "../../lib/orderStateMachine"
import { pathFor } from "../../router/pages"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"
import { seatingStore } from "../../lib/seatingStore"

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
  const [orderHistoryOpen, setOrderHistoryOpen] = useState(false)
  const [seatingOpen, setSeatingOpen] = useState(false)
  const [linkTargets, setLinkTargets] = useState<string[]>([])
  const [billMode, setBillMode] = useState<SeatingBillMode>("separate")
  const [guestCount, setGuestCount] = useState("")
  const [discountOpen, setDiscountOpen] = useState(false)
  const [discMode, setDiscMode] = useState<"percent" | "amount">("amount")
  const [discValue, setDiscValue] = useState("")
  const [discReason, setDiscReason] = useState("")

  const history = useQuery({
    queryKey: ["transfer-history", session.data?.id],
    queryFn: () => sessionOpsApi.transferHistory(session.data!.id),
    enabled: historyOpen && !!session.data?.id,
  })
  /** Desktop table “Lịch sử” parity: today's orders for this table (incl. paid). */
  const orderHistory = useQuery({
    queryKey: ["table-order-history", tableCode, todayKey()],
    queryFn: () => ordersApi.ordersInRange(todayKey(), todayKey()),
    enabled: orderHistoryOpen && !!tableCode,
  })
  const tableOrderHistory = useMemo(() => {
    const rows = orderHistory.data ?? []
    return rows
      .filter((o) => o.tableCode === tableCode)
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))
  }, [orderHistory.data, tableCode])
  const seatingSessionId = session.data?.id ?? (tableCode ? `local-${tableCode}` : "")
  const seating = useQuery({
    queryKey: ["seating-link", seatingSessionId, tableCode],
    queryFn: async () => {
      if (session.data?.id) return sessionOpsApi.seatingLink(session.data.id)
      const local = seatingStore.viewFor(seatingSessionId, tableCode)
      return { ...local, unavailable: false }
    },
    enabled: !!tableCode,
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
    mutationFn: async () => {
      const hostCode = tableCode
      seatingStore.holdTable(hostCode)
      const hostSession =
        session.data ??
        (await sessionOpsApi.sessionByTable(hostCode, branchId ?? undefined)) ??
        {
          id: `local-${hostCode}`,
          branchId: table?.branchId ?? branchId ?? "",
          tableId: table?.dbId ?? table?.id ?? hostCode,
          tableCode: hostCode,
        }
      const hostMember = {
        sessionId: hostSession.id,
        tableId: String(hostSession.tableId ?? table?.dbId ?? table?.id ?? hostCode),
        tableCode: hostCode,
      }
      const targetMembers = []
      for (const code of linkTargets) {
        seatingStore.holdTable(code)
        const t = (tables.data ?? []).find((x) => x.code === code)
        const targetSession =
          (sessions.data ?? []).find((s) => s.tableCode === code) ??
          (await sessionOpsApi.sessionByTable(code, branchId ?? undefined))
        const sid = targetSession?.id ?? `local-${code}`
        targetMembers.push({
          sessionId: sid,
          tableId: String(targetSession?.tableId ?? t?.dbId ?? t?.id ?? code),
          tableCode: code,
        })
        // Real BE seating-link (when enabled) still links pair-wise.
        if (!hostSession.id.startsWith("local-") && !sid.startsWith("local-")) {
          await sessionOpsApi.linkSeating(hostSession.id, sid, billMode).catch(() => null)
        }
      }
      const g = seatingStore.link({ host: hostMember, targets: targetMembers, billMode })
      return {
        sessionId: hostMember.sessionId,
        groupId: g.groupId,
        members: g.members,
        billMode: g.billMode,
        unavailable: false,
      }
    },
    onSuccess: (view) => {
      refresh()
      setLinkTargets([])
      setSeatingOpen(false)
      const codes = view.members.map((m) => m.tableCode).filter((c) => c !== tableCode)
      const modeLabel = (view.billMode ?? billMode) === "combined" ? "tính gộp nhóm" : "tính riêng từng bàn"
      showToast(`Đã ghép với ${codes.join(", ") || "nhóm"} · ${modeLabel}.`, "success")
    },
    onError: (e) => showToast(e.message, "error"),
  })

  const unlink = useMutation({
    mutationFn: async () => {
      const id = session.data?.id ?? seatingSessionId
      if (session.data?.id) return sessionOpsApi.unlinkSeating(id)
      seatingStore.unlink(tableCode)
      return { sessionId: id, groupId: null, members: [], billMode: null, unavailable: false }
    },
    onSuccess: () => { refresh(); setSeatingOpen(false); showToast("Đã tách khỏi nhóm chỗ.", "success") },
    onError: (e) => showToast(e.message, "error"),
  })

  const dissolve = useMutation({
    mutationFn: async () => {
      const id = session.data?.id ?? seatingSessionId
      if (session.data?.id || seatingStore.groupOf(tableCode)) {
        return sessionOpsApi.dissolveSeating(id)
      }
      seatingStore.dissolve(tableCode)
      return { sessionId: id, groupId: null, members: [], billMode: null, unavailable: false }
    },
    onSuccess: () => { refresh(); setSeatingOpen(false); showToast("Đã tách toàn bộ bàn khỏi nhóm.", "success") },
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
  const seatingCandidates = useMemo(() => {
    const rows = tables.data ?? []
    const occupiedCodes = new Set((sessions.data ?? []).map((s) => s.tableCode))
    return rows
      .filter((t) => t.code !== tableCode)
      .map((t) => {
        const sess = (sessions.data ?? []).find((s) => s.tableCode === t.code)
        const inOther = seatingStore.groupOf(t.code)
        const blocked = !!(inOther && !inOther.members.some((m) => m.tableCode === tableCode))
        return {
          code: t.code,
          seats: t.seats,
          areaName: t.areaName,
          due: sess?.due ?? billOfOrders(t.orders),
          open: occupiedCodes.has(t.code) || t.orders.length > 0 || seatingStore.heldTableCodes().includes(t.code),
          blocked,
        }
      })
      .filter((c) => !c.blocked)
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  }, [tables.data, sessions.data, tableCode, seatingOpen])

  const selectedSeatSum = useMemo(() => {
    const host = table?.seats ?? 0
    const extra = seatingCandidates.filter((c) => linkTargets.includes(c.code)).reduce((s, c) => s + c.seats, 0)
    return host + extra
  }, [table?.seats, seatingCandidates, linkTargets])

  const state = table
    ? isTableSettled(table)
      ? "settled"
      : tableStateOf(table.orders.length || seatingStore.heldTableCodes().includes(tableCode) || seatingStore.groupOf(tableCode)
        ? { open: true, billRequested: table.billRequested }
        : null)
    : "Empty"
  const seatingMembers = seating.data?.members.filter((m) => m.tableCode !== tableCode) ?? []
  const groupBillMode = seating.data?.billMode ?? seatingStore.groupOf(tableCode)?.billMode ?? null
  const seatingGroup = seatingStore.groupOf(tableCode)
  const groupOrders = useMemo(() => {
    if (!seatingGroup || groupBillMode !== "combined") return [] as { tableCode: string; order: Order }[]
    const rows = tables.data ?? []
    const out: { tableCode: string; order: Order }[] = []
    for (const m of seatingGroup.members) {
      const t = rows.find((x) => x.code === m.tableCode)
      for (const o of t?.orders ?? []) out.push({ tableCode: m.tableCode, order: o })
    }
    return out.sort((a, b) => a.order.createdAtUtc.localeCompare(b.order.createdAtUtc))
  }, [seatingGroup, groupBillMode, tables.data])
  const due = useMemo(() => {
    if (!table) return 0
    if (groupBillMode === "combined" && seatingGroup) {
      return seatingGroup.members.reduce((sum, m) => {
        const t = (tables.data ?? []).find((x) => x.code === m.tableCode)
        return sum + billOfOrders(t?.orders ?? [])
      }, 0)
    }
    return billOfOrders(table.orders)
  }, [table, groupBillMode, seatingGroup, tables.data])
  const showLocalOrders = groupBillMode !== "combined"
  const ordersEmpty = showLocalOrders ? (table?.orders.length ?? 0) === 0 : groupOrders.length === 0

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
              {state === "settled" ? "Đóng phiên" : "Thu tiền / hóa đơn"}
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
                        <StatusPill tone="info">
                          Ghép chỗ với {seatingMembers.map((m) => m.tableCode).join(", ")}
                          {groupBillMode === "combined" ? " · hóa đơn gộp" : " · hóa đơn riêng"}
                        </StatusPill>
                      )}
                    </div>
                    <p className="font-serif text-3xl tabular-nums text-ink">{formatVND(due)}</p>
                  </div>
                </StaffPanel>

                {ordersEmpty ? (
                  <EmptyState
                    title={groupBillMode === "combined" ? "Nhóm chưa đặt món" : "Chưa đặt món trên bàn"}
                    description={
                      groupBillMode === "combined"
                        ? "Hóa đơn gộp: đơn đặt ở bất kỳ bàn nào trong nhóm sẽ hiện ở đây."
                        : "Tạo đơn tại quầy gắn với bàn này, hoặc chờ khách gọi món qua QR."
                    }
                    action={<Button onClick={() => navigate("cashier-pos")}>Tạo đơn</Button>}
                  />
                ) : showLocalOrders ? (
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
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-text-secondary">Hóa đơn gộp — đơn của cả nhóm {seatingGroup?.members.map((m) => m.tableCode).join(", ")}.</p>
                    <ul className="space-y-3">
                      {groupOrders.map(({ tableCode: code, order: o }) => (
                        <li key={`${code}-${o.id}`} className="space-y-1">
                          <p className="text-xs font-medium uppercase tracking-wide text-clay">Bàn {code}</p>
                          <OrderRound
                            order={o}
                            serving={serve.isPending && serve.variables?.id === o.id}
                            onServe={() => serve.mutate(o)}
                            onCancel={() => { setCanceling(o); setReason("") }}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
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
                      onClick={() => {
                        setLinkTargets([])
                        setBillMode(groupBillMode ?? "separate")
                        setGuestCount("")
                        setSeatingOpen(true)
                      }}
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
                      Tách hóa đơn nháp
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setOrderHistoryOpen(true)}
                    >
                      Lịch sử đặt món hôm nay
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
                      {state === "settled" ? "Hoàn thành / đóng phiên" : "Mở hóa đơn & thu tiền"}
                    </Button>
                  </div>
                </StaffPanel>

                {table.billRequested && state !== "settled" && (
                  <Banner tone="warn">Khách đã gọi tính tiền. Ưu tiên mở hóa đơn và thu.</Banner>
                )}
                {seatingMembers.length > 0 && groupBillMode === "combined" && (
                  <Banner tone="warn">Hóa đơn gộp: đơn của mọi bàn trong nhóm hiện chung ở đây. Thu tiền theo tổng nhóm.</Banner>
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
        <p className="mb-3 text-sm text-text-secondary">Chỉ hủy khi đơn chưa vào pha chế sâu hoặc máy chủ cho phép. Lý do được ghi nhật ký.</p>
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
        open={orderHistoryOpen}
        title={`Lịch sử đặt món · bàn ${tableCode}`}
        onClose={() => setOrderHistoryOpen(false)}
        size="lg"
        footer={<Button variant="secondary" onClick={() => setOrderHistoryOpen(false)}>Đóng</Button>}
      >
        <p className="mb-3 text-sm text-text-secondary">
          Đơn hôm nay gắn bàn này (kể cả đã thanh toán) — giống tab lịch sử trên máy quầy Windows.
        </p>
        <QueryBoundary query={orderHistory}>
          {() =>
            tableOrderHistory.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-border p-6 text-center text-sm text-text-secondary">
                Chưa có đơn nào cho bàn này trong hôm nay.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-[14px] border border-border bg-surface">
                {tableOrderHistory.map((o) => (
                  <li key={o.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-text-primary">
                          {o.code}
                          <span className="ml-2 font-normal text-text-secondary">{formatTime(o.createdAtUtc)}</span>
                        </p>
                        <p className="mt-1 text-xs text-text-secondary">
                          {o.lines.map((l) => `${l.qty}× ${l.name}`).join(" · ")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-serif text-lg tabular-nums text-text-primary">{formatVND(o.total)}</p>
                        <div className="mt-1 flex justify-end gap-1.5">
                          <OrderStatusPill status={o.status} />
                          <StatusPill tone={o.paymentStatus === "Paid" ? "success" : o.paymentStatus === "Unpaid" ? "danger" : "neutral"}>
                            {o.paymentStatus === "Paid" ? "Đã thu" : o.paymentStatus === "Unpaid" ? "Chưa thu" : o.paymentStatus}
                          </StatusPill>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryBoundary>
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
              <p className="text-sm text-text-secondary">Chưa có lần chuyển nào, hoặc máy chủ chưa bật lịch sử.</p>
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
        footer={
          <>
            <Button variant="secondary" onClick={() => setSeatingOpen(false)}>Đóng</Button>
            <Button
              loading={link.isPending}
              disabled={linkTargets.length === 0}
              disabledReason="Chọn ít nhất một bàn"
              onClick={() => link.mutate()}
            >
              Ghép {linkTargets.length > 0 ? `${1 + linkTargets.length} bàn` : "chỗ"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">
            Đoàn đông hơn sức chứa bàn: chọn thêm bàn trống hoặc đang phục vụ (tối đa 6). Hóa đơn gộp hoặc riêng tùy khách.
          </p>

          {seatingMembers.length > 0 && (
            <div className="rounded-[12px] bg-sand px-3 py-2 text-sm">
              Đang ghép với: <b>{seatingMembers.map((m) => m.tableCode).join(", ")}</b>
              {groupBillMode ? ` · ${groupBillMode === "combined" ? "tính gộp" : "tính riêng"}` : ""}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" loading={unlink.isPending} disabled={dissolve.isPending} onClick={() => unlink.mutate()}>
                  Tách khỏi nhóm
                </Button>
                <Button variant="danger" loading={dissolve.isPending} disabled={unlink.isPending} onClick={() => dissolve.mutate()}>
                  Tách toàn bộ bàn
                </Button>
              </div>
            </div>
          )}

          <Field
            label="Số khách (gợi ý)"
            hint="Không bắt buộc — chỉ để đối chiếu sức chứa."
            inputMode="numeric"
            value={guestCount}
            onChange={(e) => setGuestCount(e.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="VD: 10"
          />

          <div className="rounded-[12px] border border-border px-3 py-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-text-secondary">Sức chứa sau ghép</span>
              <b className="text-text-primary">{selectedSeatSum} chỗ</b>
            </div>
            {guestCount && Number(guestCount) > 0 && (
              <p className={`mt-1 text-xs ${Number(guestCount) > selectedSeatSum ? "text-danger" : "text-success"}`}>
                {Number(guestCount) > selectedSeatSum
                  ? `Thiếu ~${Number(guestCount) - selectedSeatSum} chỗ — chọn thêm bàn.`
                  : `Đủ chỗ cho ${guestCount} khách.`}
              </p>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-secondary">Cách tính hóa đơn</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  { id: "separate" as const, title: "Tính riêng", desc: "Mỗi bàn một hóa đơn, thu lần lượt." },
                  { id: "combined" as const, title: "Tính gộp", desc: "Một nhóm — cộng dồn khi thu / in tạm tính." },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBillMode(opt.id)}
                  className={`rounded-[12px] border px-3 py-3 text-left ${billMode === opt.id ? "border-espresso bg-sand" : "border-border bg-surface"}`}
                >
                  <b className="block text-sm text-text-primary">{opt.title}</b>
                  <span className="mt-0.5 block text-xs text-text-secondary">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-secondary">Chọn bàn ghép với {tableCode}</p>
            {seatingCandidates.length === 0 ? (
              <Banner>Không còn bàn nào để ghép ở chi nhánh này.</Banner>
            ) : (
              <ul className="max-h-56 space-y-2 overflow-auto">
                {seatingCandidates.map((c) => {
                  const on = linkTargets.includes(c.code)
                  return (
                    <li key={c.code}>
                      <button
                        type="button"
                        onClick={() =>
                          setLinkTargets((prev) =>
                            on ? prev.filter((x) => x !== c.code) : prev.length >= 5 ? prev : [...prev, c.code],
                          )
                        }
                        className={`w-full rounded-[12px] border px-4 py-3 text-left text-sm ${on ? "border-espresso bg-sand" : "border-border"}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <b>Bàn {c.code}</b>
                          <span className="text-xs text-text-secondary">{c.seats} chỗ{c.open ? " · đang phục vụ" : " · trống"}</span>
                        </span>
                        <span className="mt-0.5 block text-text-secondary">
                          {c.areaName ?? "Khu vực"}
                          {c.due > 0 ? ` · còn ${formatVND(c.due)}` : ""}
                          {on ? " · đã chọn" : ""}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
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
