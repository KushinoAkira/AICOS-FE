import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { QRCodeSVG } from "qrcode.react"
import { Banner, Button, StatusPill } from "./ui"
import { env } from "../config/env"
import type { DigitalCharge } from "../lib/api/orders"
import { formatVND } from "../lib/format"
import { transferContentOf } from "../lib/vietQr"

const isLink = (url: string) => /^https?:\/\//.test(url)
const isImage = (url: string) => /^https?:\/\//.test(url) && /\.(png|jpe?g|svg|webp)(\?|$)/i.test(url)

/**
 * One online payment: prefer VietQR (amount locked in the payload) so banking apps
 * pre-fill VND; fall back to a hosted checkout link QR when no bank payload exists.
 */
export function DigitalPayment({ charges, check, simulate, onSettled }: {
  charges: DigitalCharge[]
  check: (c: DigitalCharge) => Promise<DigitalCharge>
  simulate: (c: DigitalCharge) => Promise<DigitalCharge>
  onSettled: () => void
}) {
  const [rows, setRows] = useState(charges)
  const [message, setMessage] = useState<string | null>(null)
  const replace = (next: DigitalCharge) => {
    setRows((all) => all.map((c) => (c.id === next.id ? next : c)))
    setMessage(
      next.state === "Paid"
        ? null
        : next.state === "Failed"
          ? "Giao dịch không thành công. Hãy thử lại hoặc chọn cách khác."
          : "PayOS chưa ghi nhận tiền. Khách quét QR / chuyển khoản xong rồi bấm «Kiểm tra giao dịch» lại.",
    )
    if (next.state === "Paid") onSettled()
  }
  const ask = useMutation({ mutationFn: check, onSuccess: replace, onError: (e) => setMessage(e.message) })
  const play = useMutation({ mutationFn: simulate, onSuccess: replace, onError: (e) => setMessage(e.message) })
  const allPaid = rows.every((c) => c.state === "Paid")

  return (
    <div className="space-y-3">
      {allPaid && <Banner tone="success">Đã thanh toán xong. Cảm ơn bạn!</Banner>}
      {message && !allPaid && <Banner tone="warn">{message}</Banner>}
      <ul className="space-y-4">
        {rows.map((c) => (
          <li key={c.id} className="rounded-[14px] border border-border bg-bg-warm/40 p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Thanh toán QR</p>
                <p className="mt-0.5 font-medium text-text-primary">{c.orderCode}</p>
              </div>
              <StatusPill tone={c.state === "Paid" ? "success" : c.state === "Failed" ? "danger" : "pending"}>
                {c.state === "Paid" ? "Đã nhận tiền" : c.state === "Failed" ? "Không thành công" : "Chờ quét QR"}
              </StatusPill>
            </div>

            {c.state === "Pending" && (
              <div className="mt-4 flex flex-col items-center text-center" data-testid="counter-qr-pay">
                <p className="text-xs font-semibold uppercase tracking-wide text-clay">Số tiền cần chuyển</p>
                <p className="mt-1 font-serif text-[2rem] font-semibold tabular-nums leading-none text-ink sm:text-[2.35rem]">
                  {formatVND(c.amount)}
                </p>
                <p className="mt-2 max-w-[16rem] text-[11px] leading-snug text-text-secondary">
                  Số tiền đã gắn sẵn trong mã QR — khách quét bằng app ngân hàng, không nhập tay để tránh chuyển nhầm.
                </p>

                {c.bankQrPayload ? (
                  <div className="mt-4 rounded-[12px] border border-border bg-white p-3 shadow-sm">
                    <QRCodeSVG
                      value={c.bankQrPayload}
                      size={200}
                      marginSize={2}
                      aria-label={`Mã VietQR thanh toán ${formatVND(c.amount)} đơn ${c.orderCode}`}
                    />
                  </div>
                ) : c.checkoutUrl && isImage(c.checkoutUrl) ? (
                  <img src={c.checkoutUrl} alt={`Mã QR thanh toán đơn ${c.orderCode}`} className="mx-auto mt-4 w-full max-w-[220px] rounded-[8px]" />
                ) : c.checkoutUrl && isLink(c.checkoutUrl) ? (
                  <div className="mt-4 rounded-[12px] border border-border bg-white p-3 shadow-sm" data-testid="checkout-link">
                    <QRCodeSVG value={c.checkoutUrl} size={200} marginSize={2} aria-label={`Mã QR mở trang thanh toán đơn ${c.orderCode}`} />
                  </div>
                ) : (
                  <Banner>Chưa tạo được mã QR. Thử chọn lại cổng thanh toán.</Banner>
                )}

                <dl className="mt-4 w-full max-w-[18rem] space-y-1 text-left text-[11px]">
                  {(c.accountName || c.bankName) && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-secondary">Thụ hưởng</dt>
                      <dd className="font-semibold text-text-primary">{c.accountName ?? c.bankName}</dd>
                    </div>
                  )}
                  {c.bankName && c.accountName && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-secondary">Ngân hàng</dt>
                      <dd className="text-text-primary">{c.bankName}</dd>
                    </div>
                  )}
                  {c.accountNumber && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-text-secondary">STK</dt>
                      <dd className="font-mono tabular-nums text-text-primary">{c.accountNumber}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-secondary">Nội dung CK</dt>
                    <dd className="font-mono font-semibold text-text-primary">
                      {c.bankQrPayload ? transferContentOf(c.reference) : c.reference}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-dashed border-border pt-1">
                    <dt className="font-semibold text-clay">Số tiền</dt>
                    <dd className="text-base font-semibold tabular-nums text-ink">{formatVND(c.amount)}</dd>
                  </div>
                </dl>

                {c.checkoutUrl && isLink(c.checkoutUrl) && !c.bankQrPayload && (
                  <a href={c.checkoutUrl} target="_blank" rel="noreferrer" className="mt-3 text-sm font-medium text-clay underline underline-offset-2">
                    Mở trang thanh toán PayOS
                  </a>
                )}
              </div>
            )}

            {c.state === "Pending" && (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="secondary" className="min-h-10 flex-1" loading={ask.isPending && ask.variables?.id === c.id} onClick={() => ask.mutate(c)}>
                  Kiểm tra giao dịch
                </Button>
                {env.useMock && (
                  <Button className="min-h-10 flex-1" loading={play.isPending && play.variables?.id === c.id} onClick={() => play.mutate(c)}>
                    Giả lập đã trả tiền
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
