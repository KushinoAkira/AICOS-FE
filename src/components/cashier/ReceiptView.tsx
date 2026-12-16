import { useState } from "react"
import { Modal, Button } from "../ui"
import { useBrand } from "../../context/BrandContext"
import { drinkOptionsLabel } from "../../lib/api/orders"
import { formatDateTime, formatVND } from "../../lib/format"

export interface ReceiptLine {
  name: string
  qty: number
  unitPrice?: number
  total: number
  orderCode?: string
  size?: string
  sugar?: string
  ice?: string
  toppings?: string[]
  note?: string
}

export interface ReceiptData {
  title?: string
  brandName?: string
  logoUrl?: string | null
  branchName?: string
  address?: string | null
  phone?: string | null
  tableCode?: string
  orderCode?: string
  cashierName?: string
  lines: ReceiptLine[]
  subtotal?: number
  discount?: number
  total: number
  paid?: number
  change?: number | null
  methodLabel: string
  paidAtUtc?: string
  note?: string
}

/** Tenant (cửa hàng) name + logo for the slip, never the AICOS platform brand. */
export function useReceiptBrand(): { brandName?: string; logoUrl?: string } {
  const b = useBrand()
  return b.kind === "ready" ? { brandName: b.brand.name, logoUrl: b.brand.logoUrl } : {}
}

function ReceiptLogo({ name, url }: { name: string; url?: string | null }) {
  const [failed, setFailed] = useState(false)
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        onError={() => setFailed(true)}
        className="mx-auto mb-1.5 h-12 w-12 rounded-full object-cover"
      />
    )
  }
  const initial = [...name.trim()][0]?.toUpperCase() ?? ""
  if (!initial) return null
  return (
    <div className="mx-auto mb-1.5 flex h-12 w-12 items-center justify-center rounded-full border border-border font-serif text-xl font-semibold">
      {initial}
    </div>
  )
}

/** Thermal-style receipt body (K80 cafe parity) — printable via browser. */
export function ReceiptPaper({ data }: { data: ReceiptData }) {
  const subtotal = data.subtotal ?? data.lines.reduce((s, l) => s + l.total, 0)
  const discount = data.discount ?? 0
  const shop = data.brandName ?? data.branchName ?? ""
  const cups = data.lines.reduce((n, l) => n + l.qty, 0)
  return (
    <div
      id="aicos-receipt-print"
      className="mx-auto w-full max-w-[20rem] rounded-[12px] border border-border bg-white px-4 py-5 font-mono text-[12px] leading-relaxed text-ink shadow-sm"
    >
      <div className="text-center">
        <ReceiptLogo name={shop} url={data.logoUrl} />
        <p className="font-serif text-lg font-semibold tracking-wide">{shop}</p>
        {data.branchName && data.brandName && data.branchName !== data.brandName && (
          <p className="mt-0.5 text-[11px] font-semibold text-text-primary">{data.branchName}</p>
        )}
        {data.address && <p className="mt-1 text-[10px] text-text-secondary">{data.address}</p>}
        {data.phone && <p className="text-[10px] text-text-secondary">ĐT: {data.phone}</p>}
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-text-primary">
          {data.title ?? "HÓA ĐƠN THANH TOÁN"}
        </p>
      </div>

      <div className="my-3 border-t border-dashed border-border" />

      <dl className="space-y-0.5 text-[11px]">
        {data.tableCode && (
          <div className="flex justify-between gap-2">
            <dt className="text-text-secondary">Bàn</dt>
            <dd className="font-semibold">{data.tableCode}</dd>
          </div>
        )}
        {data.orderCode && (
          <div className="flex justify-between gap-2">
            <dt className="text-text-secondary">Mã đơn</dt>
            <dd className="font-semibold">{data.orderCode}</dd>
          </div>
        )}
        {data.paidAtUtc && (
          <div className="flex justify-between gap-2">
            <dt className="text-text-secondary">Thời gian</dt>
            <dd>{formatDateTime(data.paidAtUtc)}</dd>
          </div>
        )}
        {data.cashierName && (
          <div className="flex justify-between gap-2">
            <dt className="text-text-secondary">Thu ngân</dt>
            <dd>{data.cashierName}</dd>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <dt className="text-text-secondary">Thanh toán</dt>
          <dd>{data.methodLabel}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-text-secondary">Số món</dt>
          <dd>{cups}</dd>
        </div>
      </dl>

      <div className="my-3 border-t border-dashed border-border" />

      <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wide text-text-secondary">
        <span>Món</span>
        <span>Thành tiền</span>
      </div>
      <ul className="space-y-2.5">
        {data.lines.map((l, i) => {
          const options = drinkOptionsLabel(l)
          const toppingOnly = (l.toppings ?? []).filter(Boolean)
          return (
            <li key={`${l.name}-${i}`}>
              <div className="flex justify-between gap-2">
                <span className="min-w-0 font-semibold">
                  {l.qty}× {l.name}
                </span>
                <span className="shrink-0 tabular-nums">{formatVND(l.total)}</span>
              </div>
              {options && (
                <p className="mt-0.5 text-[10px] leading-snug text-text-secondary">{options}</p>
              )}
              {toppingOnly.length > 0 && (
                <p className="mt-0.5 text-[10px] leading-snug text-text-secondary">
                  Topping: {toppingOnly.join(", ")}
                </p>
              )}
              <div className="mt-0.5 flex justify-between gap-2 text-[10px] text-text-secondary">
                <span className="min-w-0 truncate">
                  {l.unitPrice != null ? `@ ${formatVND(l.unitPrice)}` : null}
                  {l.orderCode ? `${l.unitPrice != null ? " · " : ""}${l.orderCode}` : null}
                </span>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="my-3 border-t border-dashed border-border" />

      <dl className="space-y-1">
        <div className="flex justify-between gap-2">
          <dt>Tạm tính</dt>
          <dd className="tabular-nums">{formatVND(subtotal)}</dd>
        </div>
        {discount > 0 && (
          <div className="flex justify-between gap-2 text-state-success">
            <dt>Giảm giá</dt>
            <dd className="tabular-nums">−{formatVND(discount)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-2 border-t border-border pt-2 text-sm font-bold">
          <dt>Tổng cộng</dt>
          <dd className="tabular-nums">{formatVND(data.total)}</dd>
        </div>
        {data.paid != null && data.paid > 0 && (
          <div className="flex justify-between gap-2">
            <dt>Khách đưa</dt>
            <dd className="tabular-nums">{formatVND(data.paid)}</dd>
          </div>
        )}
        {data.change != null && data.change > 0 && (
          <div className="flex justify-between gap-2">
            <dt>Tiền thối</dt>
            <dd className="tabular-nums">{formatVND(data.change)}</dd>
          </div>
        )}
      </dl>

      {data.note && <p className="mt-3 text-center text-[10px] text-text-secondary">{data.note}</p>}

      <div className="my-3 border-t border-dashed border-border" />
      <p className="text-center text-[11px] font-semibold text-text-primary">Cảm ơn quý khách!</p>
      <p className="mt-1 text-center text-[10px] text-text-secondary">
        Hẹn gặp lại · Giữ hóa đơn khi cần hỗ trợ
      </p>
      <p className="mt-2 text-center text-[9px] text-text-secondary">AICOS Quầy · In khổ K80</p>
    </div>
  )
}

/** Open a short print window so Chrome/PDF does not keep a blank A4 under the slip. */
function printReceiptSlip() {
  const node = document.getElementById("aicos-receipt-print")
  if (!node) return
  const win = window.open("", "_blank", "noopener,noreferrer,width=360,height=720")
  if (!win) {
    window.print()
    return
  }
  const links = [...document.querySelectorAll('link[rel="stylesheet"]')]
    .map((el) => (el as HTMLLinkElement).href)
    .filter(Boolean)
    .map((href) => `<link rel="stylesheet" href="${href}">`)
    .join("")
  const styles = [...document.querySelectorAll("style")]
    .map((el) => `<style>${el.innerHTML}</style>`)
    .join("")
  win.document.open()
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Hóa đơn</title>${links}${styles}
<style>
  @page { size: 80mm auto; margin: 3mm; }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #fff !important;
    height: auto !important;
    min-height: 0 !important;
  }
  body { display: block; }
  #aicos-receipt-print {
    margin: 0 auto !important;
    width: 72mm !important;
    max-width: 72mm !important;
    border: none !important;
    box-shadow: none !important;
    border-radius: 0 !important;
  }
</style></head><body>${node.outerHTML}</body></html>`)
  win.document.close()
  const run = () => {
    try {
      win.focus()
      win.print()
    } finally {
      // Close after the print dialog so the blank app page is never what gets printed.
      setTimeout(() => { try { win.close() } catch { /* ignore */ } }, 400)
    }
  }
  // Wait a tick for linked Tailwind CSS before painting the slip.
  if (win.document.readyState === "complete") setTimeout(run, 300)
  else win.onload = () => setTimeout(run, 300)
}

/** After payment: view receipt + print (desktop receipt dialog parity). */
export function ReceiptModal({
  open,
  data,
  onClose,
}: {
  open: boolean
  data: ReceiptData | null
  onClose: () => void
}) {
  if (!data) return null

  return (
    <>
      <style>{`
        @media print {
          html, body {
            height: auto !important;
            min-height: 0 !important;
            overflow: hidden !important;
            margin: 0 !important;
            background: #fff !important;
          }
          body * { visibility: hidden !important; }
          #aicos-receipt-print, #aicos-receipt-print * { visibility: visible !important; }
          #aicos-receipt-print {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 72mm !important;
            max-width: 72mm !important;
            margin: 0 !important;
            border: none !important;
            box-shadow: none !important;
            border-radius: 0 !important;
          }
          @page { size: 80mm auto; margin: 3mm; }
        }
      `}</style>
      <Modal
        open={open}
        title="Hóa đơn"
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Đóng</Button>
            <Button onClick={printReceiptSlip}>In hóa đơn</Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-text-secondary">
          Khổ K80 · xem trước rồi in. Trong hộp thoại in chọn máy nhiệt (hoặc PDF) và lề tối thiểu — không thu thêm tiền.
        </p>
        <ReceiptPaper data={data} />
      </Modal>
    </>
  )
}
