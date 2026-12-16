import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { ReceiptModal, useReceiptBrand, type ReceiptData } from "../../components/cashier/ReceiptView"
import { CounterDigitalPay } from "../../components/CounterDigitalPay"
import { OrderComposer, type MenuItem } from "../../components/OrderComposer"
import { CashTendered } from "../../components/CashTendered"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, Modal, QueryBoundary } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { useToast } from "../../context/ToastContext"
import { clusterTables, useSeatingGroups } from "../../hooks/useSeatingGroups"
import { brandApi } from "../../lib/api/brand"
import { ordersApi, type LineInput, type Order, type TableRow } from "../../lib/api/orders"
import { formatVND } from "../../lib/format"
import { discountNote, orderErrorMessage } from "../../lib/promotionCode"

const DEFAULT_BRANCH = "00000000-0000-0000-0000-000000000b01"
const WALK_IN = "__walk-in"

/** Cashier POS — layout parity with Windows `PosBoard` (bàn | menu+giỏ). Web-only: hàng chờ kiosk. */
export default function CashierPOS({ navigate }: { navigate: (p: Page, params?: Record<string, string>) => void }) {
  const { user } = useAuth()
  const brand = useReceiptBrand()
  const { branch } = useActiveBranch()
  const branchId = user?.branchId ?? DEFAULT_BRANCH
  const qc = useQueryClient()
  const { showToast } = useToast()
  const products = useQuery({ queryKey: ["brand", "products"], queryFn: brandApi.products, refetchInterval: 15000 })
  const tables = useQuery({ queryKey: ["tables"], queryFn: ordersApi.tables })
  const kiosk = useQuery({ queryKey: ["kiosk", "queue"], queryFn: ordersApi.kioskQueue, refetchInterval: 10000 })
  const [tableId, setTableId] = useState(WALK_IN)
  const [error, setError] = useState<string | null>(null)
  const [toPay, setToPay] = useState<Order | null>(null)
  const [digital, setDigital] = useState(false)
  const [placed, setPlaced] = useState(0)
  const [received, setReceived] = useState("")
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["tables"] }); void qc.invalidateQueries({ queryKey: ["orders"] }); void qc.invalidateQueries({ queryKey: ["kiosk", "queue"] }) }

  function receiptFromOrder(o: Order, methodLabel: string, tendered?: number, change?: number): ReceiptData {
    return {
      ...brand,
      branchName: branch?.name,
      address: branch?.address,
      phone: branch?.phone,
      tableCode: o.tableCode || undefined,
      orderCode: o.code,
      lines: o.lines.map((l) => ({
        name: l.name,
        qty: l.qty,
        unitPrice: l.unitPrice,
        total: l.qty * l.unitPrice,
        size: l.size,
        sugar: l.sugar,
        ice: l.ice,
        toppings: l.toppings,
        note: l.note,
      })),
      subtotal: o.originalAmount ?? o.total + (o.discountAmount ?? 0),
      discount: o.discountAmount ?? 0,
      total: o.total,
      paid: tendered ?? o.total,
      change: change ?? null,
      methodLabel,
      paidAtUtc: new Date().toISOString(),
      note: methodLabel.includes("QR") ? "Đã xác nhận chuyển khoản / QR" : undefined,
    }
  }
  const place = useMutation({
    mutationFn: ({ lines, code }: { lines: LineInput[]; code: string }) => (tableId === WALK_IN ? ordersApi.placeCounter(lines, code) : ordersApi.place(tableId, lines, code)),
    onSuccess: (o) => {
      refresh()
      setError(null)
      setPlaced((n) => n + 1)
      if (tableId === WALK_IN) { setReceived(""); setConfirmCancel(false); setToPay(o) } else showToast(`Đã đặt món ${o.code} cho bàn ${o.tableCode}.${discountNote(o, formatVND)}`, "success")
    },
    onError: (e, v) => setError(orderErrorMessage(e, v.code)),
  })
  const payCash = useMutation({
    mutationFn: () => ordersApi.payOrderCash(toPay?.id ?? "", Number(received)),
    onSuccess: (r) => {
      const order = toPay
      const slip = order ? receiptFromOrder(order, "Tiền mặt", Number(received), r.change) : null
      refresh()
      setToPay(null)
      showToast(r.change > 0 ? `Đã thu tiền. Trả lại khách ${formatVND(r.change)}.` : "Đã thu đủ tiền.", "success")
      if (slip) setReceipt(slip)
    },
    onError: (e) => setError(e.message),
  })
  const cancelOrder = useMutation({
    mutationFn: (o: Order) => ordersApi.transition(o.id, { status: "Cancelled", reason: "Khách không lấy đơn tại quầy" }),
    onSuccess: (o) => { refresh(); setToPay(null); setConfirmCancel(false); showToast(`Đã hủy đơn ${o.code}. Quầy pha chế sẽ không làm đơn này.`, "success") },
    onError: (e) => { setConfirmCancel(false); setError(e.message) },
  })
  const items: MenuItem[] = (products.data ?? []).filter((p) => p.published).map((p) => ({ ...p, price: p.branchPrices[branchId] ?? p.basePrice, soldOut: p.soldOutAt.includes(branchId) }))
  const total = toPay?.total ?? 0
  const fromKiosk = !!toPay && !!kiosk.data?.some((k) => k.id === toPay.id)
  const selectedTable = tableId === WALK_IN ? null : (tables.data ?? []).find((t) => t.id === tableId) ?? null
  const selectedLabel = tableId === WALK_IN
    ? "Khách tại quầy (trả tiền ngay)"
    : `Bàn ${selectedTable?.code ?? "…"}`
  const openOnTable = selectedTable
    ? [...selectedTable.orders].sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc))
    : []
  const openOnTableTotal = openOnTable.reduce((s, o) => s + o.total, 0)
  const openOnTableCups = openOnTable.reduce((n, o) => n + o.lines.reduce((m, l) => m + l.qty, 0), 0)

  return (
    <PageFrame
      page="cashier-pos"
      navigate={navigate}
      uc="UC-41"
      bare
      atmosphere={false}
    >
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-clay">Bán hàng</p>
          <h1 className="mt-1 font-serif text-[2rem] font-normal text-ink sm:text-[2.35rem]">Tạo đơn tại quầy</h1>
          <p className="mt-1.5 text-sm text-text-secondary">
            Chọn bàn hoặc khách tại quầy bên trái — menu và giỏ bên phải. Khách mang đi thu ngay sau khi đặt; bàn dùng nút Thu tiền trong khối «Món đã đặt».
          </p>
        </div>
        <span className="rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-text-primary">
          Đang chọn: {selectedLabel}
        </span>
      </header>

      <QueryBoundary query={products}>
        {() => (
          <>
            {(kiosk.data?.length ?? 0) > 0 && (
              <section aria-label="Đơn từ kiosk chờ thu tiền" data-testid="kiosk-queue" className="mb-5 rounded-[14px] border border-border bg-surface p-4">
                <h2 className="mb-2 font-medium text-text-primary">Đơn từ kiosk chờ thu tiền ({kiosk.data?.length})</h2>
                <ul className="divide-y divide-border">
                  {kiosk.data?.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                      <span><b className="text-text-primary">{o.code}</b> · {o.lines.reduce((n, l) => n + l.qty, 0)} món · {formatVND(o.total)}{o.customerId ? " · thành viên" : ""}</span>
                      <Button className="px-4 py-1.5 text-xs" onClick={() => { setError(null); setReceived(""); setConfirmCancel(false); setToPay(o) }}>Thu tiền</Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="flex flex-col gap-4 xl:flex-row xl:items-stretch">
              <aside className="w-full shrink-0 rounded-[18px] border border-border bg-surface p-3 xl:w-[280px]">
                <p className="mb-2 px-1 text-sm font-extrabold text-text-primary">Bàn / quầy</p>
                <TablePicker
                  tables={tables.data ?? []}
                  selectedId={tableId}
                  onSelect={setTableId}
                  loading={tables.isLoading}
                />
              </aside>
              <div className="min-w-0 flex-1">
                <OrderComposer
                  clearSignal={placed}
                  products={items}
                  submitLabel={tableId ? "Đặt món" : "Chọn bàn trước"}
                  submitting={place.isPending}
                  error={tableId ? error : "Chọn bàn hoặc khách tại quầy trước khi đặt món."}
                  onSubmit={(lines, code) => { if (tableId) place.mutate({ lines, code }) }}
                  voucher={{ preview: (code, amount) => ordersApi.previewVoucher(code, amount, user?.branchId ?? undefined) }}
                  cartAbove={
                    openOnTable.length > 0 && selectedTable ? (
                      <section aria-label="Món đã đặt trên bàn" className="rounded-[14px] border border-border bg-bg-warm/60 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-serif text-base text-text-primary">Món đã đặt</h3>
                            <p className="text-xs text-text-secondary">
                              Bàn {selectedTable.code} · {openOnTable.length} đơn · {openOnTableCups} món · chưa thu
                            </p>
                          </div>
                          <p className="shrink-0 font-serif text-lg tabular-nums text-text-primary">{formatVND(openOnTableTotal)}</p>
                        </div>
                        <ul className="mt-3 max-h-48 space-y-2 overflow-y-auto">
                          {openOnTable.map((o) => (
                            <li key={o.id} className="rounded-[10px] border border-border/80 bg-surface px-2.5 py-2">
                              <div className="flex justify-between gap-2 text-[11px]">
                                <span className="font-bold text-text-primary">{o.code.startsWith("#") ? o.code : `#${o.code}`}</span>
                                <span className="tabular-nums font-semibold">{formatVND(o.total)}</span>
                              </div>
                              <ul className="mt-1 space-y-0.5">
                                {o.lines.map((l, i) => (
                                  <li key={`${o.id}-${i}`} className="flex justify-between gap-2 text-xs text-text-primary">
                                    <span className="min-w-0">
                                      <span className="font-semibold">{l.qty}×</span> {l.name}
                                      {(l.size || l.sugar || l.ice) && (
                                        <span className="mt-0.5 block truncate text-[11px] text-text-secondary">
                                          {[l.size && `Size ${l.size}`, l.sugar && `Đường ${l.sugar}`, l.ice && (/đá/i.test(l.ice) ? l.ice : `Đá ${l.ice}`)].filter(Boolean).join(" · ")}
                                        </span>
                                      )}
                                      {(l.toppings?.length ?? 0) > 0 && (
                                        <span className="mt-0.5 block truncate text-[11px] text-text-secondary">
                                          Topping: {l.toppings!.join(", ")}
                                        </span>
                                      )}
                                    </span>
                                    <span className="shrink-0 tabular-nums text-text-secondary">{formatVND(l.qty * l.unitPrice)}</span>
                                  </li>
                                ))}
                              </ul>
                            </li>
                          ))}
                        </ul>
                        <Button
                          className="mt-3 w-full"
                          onClick={() => navigate("cashier-session-bill", { tableCode: selectedTable.code })}
                        >
                          Thu tiền · {formatVND(openOnTableTotal)}
                        </Button>
                      </section>
                    ) : undefined
                  }
                />
              </div>
            </div>
          </>
        )}
      </QueryBoundary>

      <Modal
        open={!!toPay && !digital}
        title={`Thu tiền đơn ${toPay?.code ?? ""}`}
        onClose={() => { if (fromKiosk) setToPay(null) }}
        footer={confirmCancel
          ? <div className="flex w-full flex-wrap items-center justify-end gap-2">
              <span className="mr-auto text-sm text-text-secondary">Hủy đơn này? Món sẽ không được pha.</span>
              <Button variant="secondary" onClick={() => setConfirmCancel(false)}>Quay lại</Button>
              <Button variant="danger" loading={cancelOrder.isPending} onClick={() => toPay && cancelOrder.mutate(toPay)}>Hủy đơn</Button>
            </div>
          : <>
              <Button variant="ghost" className="mr-auto" onClick={() => setConfirmCancel(true)}>Khách không lấy nữa</Button>
              {fromKiosk && <Button variant="secondary" onClick={() => setToPay(null)}>Đóng</Button>}
              <Button loading={payCash.isPending} disabled={Number(received) < total} disabledReason="Số tiền nhận chưa đủ" onClick={() => payCash.mutate()}>Xác nhận đã nhận tiền</Button>
            </>}
      >
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          {!!toPay?.discountAmount && (
            <p className="flex justify-between text-sm text-state-success"><span>Đã giảm (mã {toPay.promotionCode})</span><span>−{formatVND(toPay.discountAmount)}</span></p>
          )}
          <CashTendered key={toPay?.id} total={total} value={received} onChange={setReceived} />
          <div className="flex items-center gap-3 text-xs text-text-secondary"><span className="h-px flex-1 bg-border" />hoặc<span className="h-px flex-1 bg-border" /></div>
          <Button variant="secondary" className="min-h-11 w-full" onClick={() => setDigital(true)}>Khách chuyển khoản QR</Button>
        </div>
      </Modal>
      <CounterDigitalPay
        open={!!toPay && digital}
        amount={total}
        start={(provider) => ordersApi.orderPayStart(toPay as Order, provider)}
        onClose={() => setDigital(false)}
        onSettled={() => {
          const order = toPay
          const slip = order ? receiptFromOrder(order, "Chuyển khoản / QR") : null
          refresh()
          setDigital(false)
          setToPay(null)
          showToast("Đã nhận tiền chuyển khoản.", "success")
          if (slip) setReceipt(slip)
        }}
      />
      <ReceiptModal open={!!receipt} data={receipt} onClose={() => setReceipt(null)} />
    </PageFrame>
  )
}

function tableCard(
  t: TableRow,
  selectedId: string,
  onSelect: (id: string) => void,
  opts?: { nested?: boolean; peers?: string },
) {
  const busy = t.orders.length > 0
  const selected = selectedId === t.id
  const preview = t.orders
    .flatMap((o) => o.lines)
    .slice(0, 2)
    .map((l) => `${l.qty}× ${l.name}`)
    .join(", ")
  const more = t.orders.flatMap((o) => o.lines).length > 2
  return (
    <button
      type="button"
      onClick={() => onSelect(t.id)}
      className={`w-full rounded-[12px] border px-3 py-3 text-left transition-colors ${
        selected
          ? "border-terracotta bg-[#F8EEE2]"
          : opts?.nested
            ? "border-border/70 bg-surface hover:border-terracotta/40"
            : "border-border bg-surface hover:border-terracotta/40"
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-extrabold text-text-primary">Bàn {t.code}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${busy ? "bg-[#FBE3CF] text-[#8A5A2B]" : "bg-sand text-clay"}`}>
          {busy ? `${t.orders.length} đơn mở` : "Trống"}
        </span>
      </span>
      <span className="mt-0.5 block text-xs text-text-secondary">
        {busy ? `${preview}${more ? "…" : ""}` : `${t.seats} chỗ`}
        {t.areaName ? ` · ${t.areaName}` : ""}
        {opts?.peers ? ` · ghép ${opts.peers}` : ""}
      </span>
    </button>
  )
}

function TablePicker({
  tables,
  selectedId,
  onSelect,
  loading,
}: {
  tables: TableRow[]
  selectedId: string
  onSelect: (id: string) => void
  loading: boolean
}) {
  const groups = useSeatingGroups()
  const blocks = useMemo(() => clusterTables(tables, groups), [tables, groups])
  if (loading) return <p className="px-2 py-6 text-center text-sm text-text-secondary">Đang tải bàn…</p>
  return (
    <ul className="max-h-[70vh] space-y-2 overflow-auto pr-0.5">
      <li>
        <button
          type="button"
          onClick={() => onSelect(WALK_IN)}
          className={`w-full rounded-[12px] border px-3 py-3 text-left transition-colors ${
            selectedId === WALK_IN
              ? "border-terracotta bg-[#F8EEE2]"
              : "border-border bg-bg-warm/50 hover:border-terracotta/40"
          }`}
        >
          <span className="block text-sm font-extrabold text-text-primary">Khách tại quầy</span>
          <span className="mt-0.5 block text-xs text-text-secondary">Trả tiền ngay · mang đi</span>
        </button>
      </li>
      {blocks.map((block) => {
        if (block.kind === "solo") {
          return <li key={block.table.id}>{tableCard(block.table, selectedId, onSelect)}</li>
        }
        const busyCount = block.tables.filter((t) => t.orders.length > 0).length
        const selectedIn = block.tables.some((t) => t.id === selectedId)
        return (
          <li key={block.group.groupId}>
            <div
              className={`rounded-[14px] border-2 p-2 ${
                selectedIn ? "border-espresso bg-[#F3E6D4]/40" : "border-clay/50 bg-sand/40"
              }`}
            >
              <div className="mb-2 flex items-start justify-between gap-2 px-1">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-clay">Cụm ghép chỗ</p>
                  <p className="text-sm font-extrabold text-text-primary">{block.label}</p>
                  <p className="text-xs text-text-secondary">
                    {block.seats} chỗ · {block.group.billMode === "combined" ? "bill gộp" : "bill riêng"}
                    {busyCount > 0 ? ` · ${busyCount}/${block.tables.length} bàn có đơn` : ""}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-espresso/90 px-2 py-0.5 text-[10px] font-semibold text-on-espresso">
                  {block.tables.length} bàn
                </span>
              </div>
              <ul className="space-y-1.5">
                {block.tables.map((t) => (
                  <li key={t.id}>
                    {tableCard(t, selectedId, onSelect, {
                      nested: true,
                      peers: block.tables.filter((x) => x.code !== t.code).map((x) => x.code).join(", "),
                    })}
                  </li>
                ))}
              </ul>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
