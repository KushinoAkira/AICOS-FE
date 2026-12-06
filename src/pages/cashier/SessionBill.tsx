import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useParams } from "react-router"
import type { Page } from "../../App"
import { CashTendered } from "../../components/CashTendered"
import { ReceiptModal, type ReceiptData } from "../../components/cashier/ReceiptView"
import { CounterDigitalPay } from "../../components/CounterDigitalPay"
import { PageFrame } from "../../components/PageFrame"
import { StaffPanel } from "../../components/staff/StaffChrome"
import { Banner, Button, EmptyState, QueryBoundary, StatusPill } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { drinkOptionsLabel, ordersApi } from "../../lib/api/orders"
import { collectBlockedReason, isTableSettled, sessionOpsApi } from "../../lib/api/sessionOps"
import { formatVND } from "../../lib/format"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"
import { seatingStore } from "../../lib/seatingStore"

/**
 * Session bill workspace (Mobile SessionBillDetail parity).
 * Prefers Payments session bill; falls back to order-level cash/QR on the table.
 */
export default function CashierSessionBill({ navigate }: { navigate: (p: Page, params?: Record<string, string>) => void }) {
  const { tableCode: rawCode = "" } = useParams()
  const tableCode = decodeURIComponent(rawCode)
  const { branchId, branch } = useActiveBranch()
  const qc = useQueryClient()
  const { showToast } = useToast()
  const live = useBranchRealtime()

  const tables = useQuery({
    queryKey: ["tables", branchId],
    queryFn: () => ordersApi.tables(),
    refetchInterval: pollWhile(live, 5000),
    enabled: !!branchId,
  })
  const table = useMemo(
    () => (tables.data ?? []).find((t) => t.code === tableCode) ?? null,
    [tables.data, tableCode],
  )
  const session = useQuery({
    queryKey: ["table-session", tableCode, branchId],
    queryFn: () => sessionOpsApi.sessionByTable(tableCode, branchId ?? undefined),
    enabled: !!tableCode,
  })
  const sessionId = session.data?.id ?? `local-${tableCode}`
  // A table pays once its drinks are on the table.
  const notServed = table ? collectBlockedReason(table.orders) : null

  const bill = useQuery({
    queryKey: ["session-bill", sessionId, tableCode],
    queryFn: () => sessionOpsApi.bill(sessionId, table),
    enabled: !!table && (!!session.data || tables.isSuccess),
    refetchInterval: pollWhile(live, 8000),
  })

  const eligibility = useQuery({
    queryKey: ["session-close", session.data?.id],
    queryFn: () => sessionOpsApi.closeEligibility(session.data!.id),
    enabled: !!session.data?.id && (bill.data?.due === 0 || bill.data?.status === "PAID"),
  })

  const [received, setReceived] = useState("")
  const [digital, setDigital] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)

  function receiptFromBill(methodLabel: string, paidAmount?: number, change?: number | null): ReceiptData | null {
    const view = bill.data
    if (!view) return null
    return {
      brandName: "Cà phê Nhà",
      branchName: branch?.name,
      address: branch?.address,
      phone: branch?.phone,
      tableCode: view.tableCode || tableCode,
      lines: view.lines.map((l) => ({
        name: l.name,
        qty: l.qty,
        unitPrice: l.unitPrice,
        total: l.total,
        orderCode: l.orderCode,
        size: l.size,
        sugar: l.sugar,
        ice: l.ice,
        toppings: l.toppings,
        note: l.note,
      })),
      subtotal: view.subtotal,
      discount: view.discount,
      total: view.total,
      paid: paidAmount ?? (view.paid || view.total),
      change: change ?? null,
      methodLabel,
      paidAtUtc: new Date().toISOString(),
      note: methodLabel.includes("QR") ? "Đã xác nhận chuyển khoản / QR" : undefined,
    }
  }

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["tables"] })
    void qc.invalidateQueries({ queryKey: ["session-bill"] })
    void qc.invalidateQueries({ queryKey: ["table-session"] })
    void qc.invalidateQueries({ queryKey: ["session-close"] })
    void qc.invalidateQueries({ queryKey: ["orders"] })
  }

  const payCash = useMutation({
    mutationFn: () =>
      sessionOpsApi.payCash(sessionId, {
        tableCode,
        received: Number(received),
        fingerprint: bill.data?.fingerprint,
        billId: bill.data?.billId,
      }),
    onSuccess: () => {
      const dueBefore = bill.data?.due ?? 0
      const tendered = Number(received)
      const change = tendered - dueBefore
      const slip = receiptFromBill("Tiền mặt", tendered, change > 0 ? change : 0)
      refresh()
      setReceived("")
      setError(null)
      showToast(change > 0 ? `Đã thu tiền mặt. Thối ${formatVND(change)}.` : "Đã thu tiền mặt.", "success")
      if (slip) setReceipt(slip)
    },
    onError: (e) => setError(e.message),
  })

  const close = useMutation({
    mutationFn: async () => {
      const tableKey = table?.id || table?.code || tableCode
      if (session.data?.id) await sessionOpsApi.closeSession(session.data.id, tableKey)
      else await ordersApi.completeTable(tableKey)
    },
    onSuccess: () => {
      refresh()
      setError(null)
      showToast("Đã hoàn thành bàn / đóng phiên.", "success")
      navigate("cashier-tables")
    },
    onError: (e) => setError(e.message),
  })

  const due = bill.data?.due ?? 0
  const settled = table ? isTableSettled(table) || (due <= 0 && (bill.data?.paid ?? 0) > 0) : false
  // Counter UX: "Kiểm tra món đã giao rồi đóng phiên" — staff click is the fulfilment check.
  // BE close-eligibility stays advisory-false for unserved / verification_required while SessionBilling
  // is partial; close mutation delivers Ready tickets then frees the seat / closes the session.
  const canClose = settled
  const seatingGroup = seatingStore.groupOf(tableCode)
  const groupPeers = seatingGroup?.members.filter((m) => m.tableCode !== tableCode) ?? []
  const groupDue = useMemo(() => {
    if (!seatingGroup || seatingGroup.billMode !== "combined") return null
    const rows = tables.data ?? []
    return seatingGroup.members.reduce((sum, m) => {
      const t = rows.find((x) => x.code === m.tableCode)
      if (!t) return sum
      return sum + t.orders.filter((o) => o.paymentStatus === "Unpaid").reduce((s, o) => s + o.total, 0)
    }, 0)
  }, [seatingGroup, tables.data])

  return (
    <PageFrame
      page="cashier-session-bill"
      navigate={navigate}
      uc="UC-28"
      eyebrow="Thu ngân"
      title={`Bill bàn ${tableCode}`}
      subtitle={bill.data?.mode === "session-bill" ? "Thanh toán theo hóa đơn phiên" : "Thu theo đơn trên bàn (fallback)"}
      action={
        <Button variant="secondary" onClick={() => navigate("cashier-table-detail", { tableCode })}>
          Chi tiết bàn
        </Button>
      }
    >
      <QueryBoundary query={tables}>
        {() => {
          if (!table) {
            return (
              <EmptyState
                title="Không tìm thấy bàn"
                action={<Button onClick={() => navigate("cashier-tables")}>Về sơ đồ</Button>}
              />
            )
          }
          return (
            <QueryBoundary query={bill}>
              {(view) => (
                <div className="mx-auto grid max-w-3xl gap-5">
                  {view.unavailable && view.unavailableMessage && <Banner>{view.unavailableMessage}</Banner>}
                  {view.mode === "order-pay" && !view.unavailable && (
                    <Banner tone="warn">
                      Đang thu theo từng đơn trên bàn (Session Bill Payments chưa bật hoặc chưa có). Số tiền vẫn khớp đơn chưa trả.
                    </Banner>
                  )}
                  {groupPeers.length > 0 && (
                    <Banner tone={seatingGroup?.billMode === "combined" ? "warn" : "success"}>
                      <span>
                        Ghép chỗ với {groupPeers.map((m) => m.tableCode).join(", ")}
                        {seatingGroup?.billMode === "combined"
                          ? ` · tính gộp nhóm${groupDue != null ? ` · cả nhóm còn ${formatVND(groupDue)}` : ""}`
                          : " · tính riêng từng bàn"}
                        .
                      </span>
                      <span className="mt-1 flex flex-wrap gap-2">
                        {groupPeers.map((m) => (
                          <button
                            key={m.tableCode}
                            type="button"
                            className="underline underline-offset-2"
                            onClick={() => navigate("cashier-session-bill", { tableCode: m.tableCode })}
                          >
                            Bill {m.tableCode}
                          </button>
                        ))}
                      </span>
                    </Banner>
                  )}
                  {error && <Banner>{error}</Banner>}
                  {notServed && view.due > 0 && <Banner tone="warn">{notServed}</Banner>}

                  <StaffPanel tone="warm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="type-eyebrow text-clay">Bàn {view.tableCode || tableCode}</p>
                        <p className="mt-1 font-serif text-4xl tabular-nums text-ink">{formatVND(view.due > 0 ? view.due : view.total)}</p>
                        <p className="mt-1 text-sm text-text-secondary">
                          Đã thu {formatVND(view.paid)}
                          {view.discount > 0 ? ` · Giảm ${formatVND(view.discount)}` : ""}
                        </p>
                      </div>
                      <StatusPill tone={view.due <= 0 ? "success" : "danger"}>
                        {view.status || (view.due <= 0 ? "PAID" : "UNPAID")}
                      </StatusPill>
                    </div>

                    <ul className="mt-5 divide-y divide-border/80 text-sm">
                      {view.lines.length === 0 ? (
                        <li className="py-3 text-text-secondary">Chưa có dòng trên bill.</li>
                      ) : (
                        view.lines.map((l, i) => {
                          const options = drinkOptionsLabel(l)
                          const toppings = (l.toppings ?? []).filter(Boolean)
                          return (
                            <li key={`${l.orderCode}-${i}`} className="flex justify-between gap-3 py-2.5">
                              <span className="min-w-0">
                                <b className="text-text-primary">{l.qty}× {l.name}</b>
                                <span className="text-text-secondary"> · {l.orderCode}</span>
                                {options && <span className="mt-0.5 block text-xs text-text-secondary">{options}</span>}
                                {toppings.length > 0 && (
                                  <span className="mt-0.5 block text-xs text-text-secondary">Topping: {toppings.join(", ")}</span>
                                )}
                              </span>
                              <span className="shrink-0 tabular-nums text-text-primary">{formatVND(l.total)}</span>
                            </li>
                          )
                        })
                      )}
                    </ul>
                  </StaffPanel>

                  {view.due > 0 && view.canCollect && (
                    <StaffPanel title="Thu tiền mặt" hint="Đếm tờ tiền hoặc chọn nhanh số khách đưa.">
                      <div className="space-y-4">
                      <CashTendered key={sessionId} total={view.due} value={received} onChange={setReceived} />
                      <Button
                        className="w-full min-h-11"
                        loading={payCash.isPending}
                        disabled={Number(received) < view.due || !!notServed}
                        disabledReason={notServed ? "Còn món chưa mang ra bàn" : "Số tiền nhận chưa đủ"}
                        onClick={() => payCash.mutate()}
                      >
                        Xác nhận đã nhận tiền
                      </Button>
                      <div className="flex items-center gap-3 text-xs text-text-secondary">
                        <span className="h-px flex-1 bg-border" />
                        hoặc
                        <span className="h-px flex-1 bg-border" />
                      </div>
                      <Button variant="secondary" className="w-full min-h-11" disabled={!!notServed} disabledReason="Còn món chưa mang ra bàn" onClick={() => setDigital(true)}>
                        Khách chuyển khoản QR
                      </Button>
                      </div>
                    </StaffPanel>
                  )}

                  {(settled || view.due <= 0) && (
                    <StaffPanel title="Đóng phiên" hint="Kiểm tra món đã giao rồi hoàn thành bàn.">
                      <div className="space-y-3">
                      <Banner tone="success">Bàn đã thanh toán. Kiểm tra món đã giao rồi đóng phiên.</Banner>
                      <Button
                        variant="secondary"
                        className="w-full min-h-11"
                        onClick={() => {
                          const slip = receiptFromBill(
                            view.payment?.method === "Cash" || view.payment?.method === "cash" ? "Tiền mặt" : "Chuyển khoản / QR",
                            view.paid || view.total,
                            view.payment?.change ?? null,
                          )
                          if (slip) setReceipt(slip)
                        }}
                      >
                        Xem / in biên lai
                      </Button>
                      {eligibility.data && !eligibility.data.canClose && eligibility.data.unservedCount > 0 && (
                        <Banner tone="warn">
                          Còn {eligibility.data.unservedCount} đơn chưa ghi nhận giao trên bếp — bấm đóng phiên sẽ xác nhận đã giao và giải phóng bàn.
                        </Banner>
                      )}
                      <Button
                        className="w-full min-h-11"
                        loading={close.isPending}
                        disabled={!canClose}
                        disabledReason="Chưa đủ điều kiện đóng phiên"
                        onClick={() => close.mutate()}
                      >
                        Hoàn thành bàn / đóng phiên
                      </Button>
                      </div>
                    </StaffPanel>
                  )}
                </div>
              )}
            </QueryBoundary>
          )
        }}
      </QueryBoundary>

      <CounterDigitalPay
        open={digital}
        amount={due}
        start={(provider) =>
          sessionOpsApi.payQrStart(sessionId, {
            tableCode,
            provider,
            fingerprint: bill.data?.fingerprint,
            billId: bill.data?.billId,
          })
        }
        onClose={() => setDigital(false)}
        onSettled={() => {
          setDigital(false)
          const slip = receiptFromBill("Chuyển khoản / QR", bill.data?.due ?? due, null)
          refresh()
          showToast("Cổng thanh toán đã xác nhận.", "success")
          if (slip) setReceipt(slip)
        }}
      />

      <ReceiptModal open={!!receipt} data={receipt} onClose={() => setReceipt(null)} />
    </PageFrame>
  )
}
