import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { DigitalPayment } from "./DigitalPayment"
import { Banner, Button, Modal } from "./ui"
import { ordersApi, type DigitalCharge } from "../lib/api/orders"
import { formatVND } from "../lib/format"

/**
 * At the counter: pick a provider (auto-starts PayOS when available), show VietQR with
 * amount locked in, and wait for provider confirmation (staff cannot confirm by eye, BR-26).
 */
export function CounterDigitalPay({ open, amount, start, onClose, onSettled }: {
  open: boolean
  amount: number
  start: (provider: string) => Promise<DigitalCharge[]>
  onClose: () => void
  onSettled: () => void
}) {
  const [charges, setCharges] = useState<DigitalCharge[] | null>(null)
  const methods = useQuery({ queryKey: ["counter", "pay-methods"], queryFn: ordersApi.counterPayMethods, enabled: open })
  const [startingCode, setStartingCode] = useState<string | null>(null)
  const begin = useMutation({
    mutationFn: async (code: string) => {
      setStartingCode(code)
      try { return await start(code) } finally { setStartingCode(null) }
    },
    onSuccess: setCharges,
  })
  const autoStarted = useRef(false)

  // Reset only when the modal closes — calling begin.reset() on every closed render loops forever.
  useEffect(() => {
    if (!open) {
      if (!autoStarted.current && charges == null) return
      autoStarted.current = false
      setCharges(null)
      begin.reset()
      return
    }
    if (autoStarted.current || charges || methods.isPending || !methods.data?.length || begin.isPending) return
    const preferred = methods.data.find((m) => m.code === "PayOS") ?? methods.data[0]
    if (!preferred) return
    autoStarted.current = true
    begin.mutate(preferred.code)
    // Only auto-start once per open; do not re-run on begin identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, methods.data, methods.isPending, charges])

  const close = () => {
    setCharges(null)
    begin.reset()
    autoStarted.current = false
    onClose()
  }

  return (
    <Modal
      open={open}
      title="Chuyển khoản QR"
      onClose={close}
      size="md"
      footer={<Button variant="secondary" onClick={close}>Đóng</Button>}
    >
      <div className="mb-4 rounded-[12px] border border-border bg-bg-warm/50 px-4 py-3 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Tổng cần thu</p>
        <p className="mt-1 font-serif text-2xl font-semibold tabular-nums text-ink">{formatVND(amount)}</p>
      </div>

      {charges ? (
        <DigitalPayment charges={charges} check={ordersApi.chargeCheck} simulate={ordersApi.chargeSimulate} onSettled={onSettled} />
      ) : methods.isPending || (begin.isPending && !begin.isError) ? (
        <p className="text-center text-sm text-text-secondary">Đang tạo mã QR thanh toán…</p>
      ) : methods.isError ? (
        <Banner>{methods.error.message}</Banner>
      ) : methods.data.length === 0 ? (
        <Banner>Chưa có cổng thanh toán nào được bật cho chi nhánh này.</Banner>
      ) : (
        <>
          <p className="text-sm text-text-secondary">
            Chọn cổng để tạo QR (số tiền <b className="text-text-primary">{formatVND(amount)}</b> sẽ gắn sẵn trong mã):
          </p>
          {begin.isError && <div className="mt-3"><Banner>{begin.error.message}</Banner></div>}
          <div className="mt-4 space-y-2">
            {methods.data.map((m) => (
              <Button
                key={m.code}
                variant="secondary"
                className="min-h-11 w-full"
                loading={begin.isPending && startingCode === m.code}
                disabled={begin.isPending}
                onClick={() => begin.mutate(m.code)}
              >
                {m.name}
              </Button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
