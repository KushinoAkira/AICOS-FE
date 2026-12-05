import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { OrderStatusPill, PaymentPill } from "../../components/OrderStatusPill"
import { PageFrame } from "../../components/PageFrame"
import { StaffPanel } from "../../components/staff/StaffChrome"
import { Button, ConfirmDialog, EmptyState, Field, QueryBoundary } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { ordersApi, type Order } from "../../lib/api/orders"
import { formatTime } from "../../lib/format"
import { pollWhile, useBranchRealtime } from "../../lib/realtime"

/** Served in the last hours, shown so the cashier sees what already went out. */
const RECENT_MS = 3 * 60 * 60 * 1000

/**
 * Serving and handing over: only what the bar has finished shows here. "Mang ra bàn" marks it brought to the table; it then moves to
 * "Đã mang ra bàn". Orders the bar has not finished stay folded away (opened only to cancel one).
 */
export default function CashierServe({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const live = useBranchRealtime()
  const orders = useQuery({ queryKey: ["orders"], queryFn: ordersApi.orders, refetchInterval: pollWhile(live, 5000) })
  const [search, setSearch] = useState("")
  const [voiding, setVoiding] = useState<Order | null>(null)
  const [reason, setReason] = useState("")
  const done = () => { void qc.invalidateQueries({ queryKey: ["orders"] }); void qc.invalidateQueries({ queryKey: ["tables"] }) }
  const hand = useMutation({
    mutationFn: (o: Order) => ordersApi.transition(o.id, { status: o.channel === "takeaway" ? "PickedUp" : "Served" }),
    onSuccess: (o) => { done(); showToast(`Đã giao ${o.code}.`, "success") },
    onError: (e) => showToast(e.message, "error"),
  })
  const noShow = useMutation({
    mutationFn: (o: Order) => ordersApi.transition(o.id, { status: "NoShow" }),
    onSuccess: (o) => { done(); showToast(`Đã ghi nhận khách không đến nhận ${o.code}.`, "success") },
    onError: (e) => showToast(e.message, "error"),
  })
  const voidOrder = useMutation({
    mutationFn: (v: { o: Order; reason: string }) => ordersApi.transition(v.o.id, { status: "Cancelled", reason: v.reason }),
    onSuccess: (o) => { done(); setVoiding(null); setReason(""); showToast(`Đã hủy ${o.code}.`, "success") },
    onError: (e) => showToast(e.message, "error"),
  })
  const needle = search.trim().toLowerCase()
  const matches = (o: Order) => !needle || o.code.toLowerCase().includes(needle) || o.tableCode.toLowerCase().includes(needle)

  return (
    <PageFrame
      page="cashier-serve"
      navigate={navigate}
      uc="UC-45"
      eyebrow="Vận hành quầy"
      title="Phục vụ và giao món"
      subtitle="Món đã pha xong để mang ra bàn hoặc giao cho khách lấy mang đi."
    >
      <div className="mb-5 max-w-sm">
        <Field label="Tìm theo mã đơn hoặc bàn" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <QueryBoundary query={orders}>
        {(rows) => {
          // The server keeps a dine-in order "Ready" after it was brought out (until the table closes): deliveredAtUtc tells them apart.
          const ready = rows.filter((o) => o.status === "Ready" && !o.deliveredAtUtc && matches(o))
          const served = rows
            .filter((o) => o.channel === "dine-in" && !!o.deliveredAtUtc && (o.status === "Ready" || o.status === "Served") && matches(o)
              && Date.now() - Date.parse(o.deliveredAtUtc!) < RECENT_MS)
            .sort((a, b) => Date.parse(b.deliveredAtUtc!) - Date.parse(a.deliveredAtUtc!))
          const waiting = rows.filter((o) => o.status === "Pending" && matches(o))
          return (
            <div className="space-y-5">
              <StaffPanel
                tone="warm"
                title="Sẵn sàng giao"
                hint={`${ready.length} đơn quầy pha chế đã làm xong, đang chờ mang ra bàn hoặc giao mang đi.`}
              >
                {ready.length === 0 ? (
                  <EmptyState title="Chưa có món nào cần giao" />
                ) : (
                  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {ready.map((o) => (
                      <li
                        key={o.id}
                        className="flex flex-col rounded-[16px] border border-border/80 bg-surface p-4 shadow-sm transition-shadow hover:shadow-md"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <b className="text-text-primary">{o.code}</b>
                          <PaymentPill status={o.paymentStatus} />
                        </div>
                        <p className="mt-1 text-sm text-text-secondary">
                          {o.channel === "takeaway" ? "Mang đi" : `Bàn ${o.tableCode}`} · {formatTime(o.createdAtUtc)}
                        </p>
                        <ul className="mt-2 flex-1 space-y-0.5 text-sm text-text-primary">
                          {o.lines.map((l, i) => (
                            <li key={i}>
                              {l.qty}× {l.name}
                            </li>
                          ))}
                        </ul>
                        <Button
                          className="mt-3 min-h-11 w-full"
                          loading={hand.isPending && hand.variables?.id === o.id}
                          onClick={() => hand.mutate(o)}
                        >
                          {o.channel === "takeaway" ? "Giao cho khách" : "Mang ra bàn"}
                        </Button>
                        {o.channel === "takeaway" && (
                          <Button
                            variant="danger"
                            className="mt-2 w-full"
                            loading={noShow.isPending && noShow.variables?.id === o.id}
                            onClick={() => noShow.mutate(o)}
                          >
                            Không đến nhận
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </StaffPanel>

              <StaffPanel title="Đã mang ra bàn" hint={`${served.length} đơn đã mang ra trong 3 giờ qua.`}>
                {served.length === 0 ? (
                  <EmptyState title="Chưa mang đơn nào ra bàn" />
                ) : (
                  <ul className="divide-y divide-border/80 overflow-hidden rounded-[14px] border border-border/70">
                    {served.map((o) => (
                      <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 bg-surface/80 p-3 text-sm">
                        <span className="text-text-primary">
                          <b>{o.code}</b> · Bàn {o.tableCode} · {o.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}
                        </span>
                        <span className="font-medium text-state-success">Đã mang ra bàn · {formatTime(o.deliveredAtUtc!)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </StaffPanel>

              <details className="rounded-[14px] border border-border/70 bg-surface/60 p-4">
                <summary className="cursor-pointer text-sm text-text-secondary">
                  {waiting.length} đơn quầy pha chế chưa làm xong — chưa cần mang ra. Mở ra khi cần hủy đơn.
                </summary>
                <div className="mt-3">
                {waiting.length === 0 ? (
                  <EmptyState title="Không có đơn nào đang chờ" />
                ) : (
                  <ul className="divide-y divide-border/80 overflow-hidden rounded-[14px] border border-border/70 bg-bg-warm/40">
                    {waiting.map((o) => (
                      <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 bg-surface/80 p-4">
                        <div className="min-w-0 text-sm">
                          <p className="font-medium text-text-primary">
                            {o.code} · {o.channel === "takeaway" ? "Mang đi" : `Bàn ${o.tableCode}`}
                          </p>
                          <p className="text-text-secondary">{o.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <OrderStatusPill status={o.status} />
                          {o.paymentStatus === "Unpaid" ? (
                            <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setVoiding(o)}>
                              Hủy đơn
                            </Button>
                          ) : (
                            <span className="text-xs text-text-secondary">Đã trả tiền, quản lý mới hủy được</span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                </div>
              </details>
            </div>
          )
        }}
      </QueryBoundary>
      <ConfirmDialog
        open={!!voiding}
        danger
        requireReason
        reason={reason}
        onReason={setReason}
        title={`Hủy đơn ${voiding?.code ?? ""}?`}
        message="Đơn sẽ bị hủy và quầy pha chế không làm nữa. Lý do được lưu lại."
        confirmLabel="Hủy đơn"
        onCancel={() => {
          setVoiding(null)
          setReason("")
        }}
        onConfirm={() => voiding && voidOrder.mutate({ o: voiding, reason })}
      />
    </PageFrame>
  )
}
