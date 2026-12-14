/**
 * The money shift of the cashier (Mobile `MainCashierShiftScreen` parity).
 *
 * The drawer is opened with the money the cashier counted and closed with the money that was actually
 * in it. When the counted cash differs from the expected cash the backend wants a note explaining the
 * difference — the ledger is never adjusted automatically.
 */
import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Banner, Button, EmptyState, Field, Modal, QueryBoundary, StatusPill } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { cashierShiftsApi, type CashierMoneyShift } from "../../lib/api/cashierShifts"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { formatDateTime, formatSignedVND, formatVND } from "../../lib/format"

/** How the drawer panel is used from the shift page. */
export function CashierMoneyShiftPanel() {
  const qc = useQueryClient()
  const { branchId } = useActiveBranch()

  const shifts = useQuery({
    queryKey: ["cashier-money-shifts", branchId],
    queryFn: () => cashierShiftsApi.list({ branchId: branchId ?? undefined }),
    retry: false,
  })

  const [opening, setOpening] = useState(false)
  const [closing, setClosing] = useState<CashierMoneyShift | null>(null)
  const [viewing, setViewing] = useState<CashierMoneyShift | null>(null)

  const rows = shifts.data ?? []
  const openShift = rows.find((s) => s.status === "OPEN") ?? null
  const closedShifts = rows.filter((s) => s.status === "CLOSED")

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["cashier-money-shifts"] })
    void qc.invalidateQueries({ queryKey: ["cashier-collections"] })
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg text-text-primary">Ca thu ngân (két tiền)</h2>
          <p className="mt-1 text-sm text-text-secondary">
            Mở két lúc đầu ca và kiểm đếm lúc kết ca. QR được báo cáo riêng theo chi nhánh, không cộng vào két.
          </p>
        </div>
        <Button
          variant={openShift ? "secondary" : "primary"}
          disabled={!branchId}
          disabledReason="Chưa có chi nhánh"
          onClick={() => setOpening(true)}
        >
          {openShift ? "Kiểm đếm / Kết ca" : "Mở ca thu ngân"}
        </Button>
      </div>

      {shifts.isError && (
        <Banner>
          Máy chủ chưa bật ca thu ngân (CashierShifts) — thao tác bàn vẫn bình thường, phần két tạm ẩn.
        </Banner>
      )}

      <QueryBoundary query={shifts}>
        {() => (
          <div className="space-y-4">
            {openShift ? (
              <div className="rounded-[16px] border border-border bg-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-text-primary">Ca hiện tại · {openShift.code}</p>
                    <p className="text-sm text-text-secondary">Mở lúc {formatDateTime(openShift.openedAtUtc)}</p>
                  </div>
                  <StatusPill tone="success">Đang mở</StatusPill>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      ["Két đầu ca", formatVND(openShift.openingCash)],
                      ["Tiền mặt trong ca", formatVND(openShift.cashCollected)],
                      ["Hóa đơn đã thu", String(openShift.paidBills)],
                      ["Dự kiến trong két", formatVND(openShift.expectedCash)],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="rounded-[12px] bg-sand px-3 py-2.5">
                      <dt className="text-xs text-text-secondary">{k}</dt>
                      <dd className="mt-1 font-serif text-lg tabular-nums text-text-primary">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setViewing(openShift)}>
                    Giao dịch trong ca
                  </Button>
                  <Button onClick={() => setClosing(openShift)}>Kết ca / Kiểm đếm</Button>
                </div>
              </div>
            ) : (
              <EmptyState
                title="Chưa mở ca thu ngân"
                description="Mở ca để theo dõi tiền mặt và kiểm đếm. Điều kiện thu tiền mặt do máy chủ xác nhận."
              />
            )}

            <div>
              <h3 className="mb-2 text-sm font-medium text-text-primary">Lịch sử ca thu ngân</h3>
              {closedShifts.length === 0 ? (
                <p className="rounded-[16px] border border-dashed border-border p-6 text-center text-sm text-text-secondary">
                  Chưa có ca nào đã kết.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {closedShifts.map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-text-primary">{s.code}</p>
                        <p className="text-xs text-text-secondary">
                          {s.closedAtUtc ? `Kết lúc ${formatDateTime(s.closedAtUtc)}` : "—"} · {s.transactions} giao dịch
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {s.difference != null && s.difference !== 0 && (
                          <span className="text-xs font-semibold text-state-danger">
                            Lệch {formatSignedVND(s.difference)}
                          </span>
                        )}
                        <span className="font-serif text-base tabular-nums text-text-primary">
                          {formatVND(s.expectedCash)}
                        </span>
                        <Button variant="secondary" onClick={() => setViewing(s)}>
                          Chi tiết
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </QueryBoundary>

      <OpenShiftModal open={opening} onClose={() => setOpening(false)} onDone={refresh} />
      <CloseShiftModal shift={closing} onClose={() => setClosing(null)} onDone={refresh} />
      <ShiftTransactionsModal shift={viewing} onClose={() => setViewing(null)} />
    </section>
  )
}

/** Open the drawer: the counted money and an optional note. */
function OpenShiftModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { showToast } = useToast()
  const { branchId } = useActiveBranch()
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")

  const save = useMutation({
    mutationFn: () =>
      cashierShiftsApi.open({
        branchId: branchId!,
        openingCash: Number(amount),
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      setAmount("")
      setNote("")
      onDone()
      onClose()
      showToast("Đã mở ca thu ngân. Két bắt đầu với số tiền bạn đếm.", "success")
    },
    onError: (e) => showToast(e.message, "error"),
  })

  return (
    <Modal
      open={open}
      title="Mở ca thu ngân"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Huỷ
          </Button>
          <Button
            loading={save.isPending}
            disabled={amount === "" || !branchId}
            disabledReason="Nhập số tiền đếm được trong két"
            onClick={() => save.mutate()}
          >
            Mở ca
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-text-secondary">
          Đếm tiền mặt trong két và xác nhận. Số này là mốc để đối soát khi kết ca.
        </p>
        <Field
          label="Tiền mặt đầu ca (₫)"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
          placeholder="Ví dụ: 500000"
        />
        <Field
          label="Ghi chú (không bắt buộc)"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ví dụ: két nhận từ ca sáng"
        />
      </div>
    </Modal>
  )
}

/** Close the drawer: the counted money, and a note when it differs from the expected cash. */
function CloseShiftModal({
  shift,
  onClose,
  onDone,
}: {
  shift: CashierMoneyShift | null
  onClose: () => void
  onDone: () => void
}) {
  const { showToast } = useToast()
  const [counted, setCounted] = useState("")
  const [note, setNote] = useState("")

  const difference = shift ? Number(counted || 0) - shift.expectedCash : 0
  const needsNote = shift != null && counted !== "" && difference !== 0

  const save = useMutation({
    mutationFn: () =>
      cashierShiftsApi.close(shift!.id, {
        version: shift!.version,
        countedCash: Number(counted),
        note: note.trim() || undefined,
      }),
    onSuccess: (closed) => {
      onDone()
      onClose()
      setCounted("")
      setNote("")
      showToast(
        closed.difference === 0
          ? "Đã kết ca, két khớp với số dự kiến."
          : `Đã kết ca. Lệch ${formatSignedVND(closed.difference ?? 0)} đã được ghi nhận.`,
        closed.difference === 0 ? "success" : "info",
      )
    },
    onError: (e) => showToast(e.message, "error"),
  })

  return (
    <Modal
      open={!!shift}
      title="Kết ca / Kiểm đếm két"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Huỷ
          </Button>
          <Button
            loading={save.isPending}
            disabled={counted === "" || (needsNote && !note.trim())}
            disabledReason="Nhập số tiền đếm được, và lý do nếu lệch"
            onClick={() => save.mutate()}
          >
            {needsNote ? "Xác nhận và ghi lý do" : "Kết ca"}
          </Button>
        </>
      }
    >
      {shift && (
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">
            Ca <b className="text-text-primary">{shift.code}</b> · mở lúc {formatDateTime(shift.openedAtUtc)}
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-text-secondary">Két đầu ca</dt>
            <dd className="text-right text-text-primary">{formatVND(shift.openingCash)}</dd>
            <dt className="text-text-secondary">Tiền mặt thu trong ca</dt>
            <dd className="text-right text-text-primary">+{formatVND(shift.cashCollected)}</dd>
            <dt className="border-t border-border pt-1.5 font-medium text-text-primary">Két phải có</dt>
            <dd className="border-t border-border pt-1.5 text-right font-serif text-lg text-text-primary">
              {formatVND(shift.expectedCash)}
            </dd>
          </dl>
          {shift.blocker && <Banner tone="warn">{shift.blocker}</Banner>}
          <Field
            label="Tiền mặt bạn đếm được trong két (₫)"
            inputMode="numeric"
            value={counted}
            onChange={(e) => setCounted(e.target.value.replace(/\D/g, ""))}
            hint={
              counted
                ? difference === 0
                  ? "Khớp với số két phải có"
                  : `Lệch ${formatSignedVND(difference)} so với số két phải có`
                : undefined
            }
          />
          {needsNote && (
            <Field
              label="Lý do chênh lệch (bắt buộc)"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ví dụ: thiếu 20.000 ₫, đã gọi báo chị Lan ca sáng"
            />
          )}
        </div>
      )}
    </Modal>
  )
}

/** The confirmed collections of one money shift. */
function ShiftTransactionsModal({ shift, onClose }: { shift: CashierMoneyShift | null; onClose: () => void }) {
  const rows = useQuery({
    queryKey: ["cashier-shift-transactions", shift?.id],
    queryFn: () => cashierShiftsApi.transactions(shift!.id),
    enabled: !!shift,
    retry: false,
  })

  return (
    <Modal open={!!shift} title={`Giao dịch trong ca ${shift?.code ?? ""}`} onClose={onClose} size="lg">
      {shift && (
        <QueryBoundary query={rows}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState title="Ca này chưa có giao dịch đã xác nhận" />
            ) : (
              <ul className="divide-y divide-border">
                {list.map((r) => (
                  <li key={r.eventId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-text-primary">
                        {r.method === "Cash" ? "Thanh toán tiền mặt" : `Khoản thu ${r.method}`}
                      </p>
                      <p className="text-xs text-text-secondary">
                        {formatDateTime(r.paidAtUtc)} · {r.reference}
                      </p>
                    </div>
                    <span className="font-serif text-lg tabular-nums text-text-primary">{formatVND(r.amount)}</span>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryBoundary>
      )}
    </Modal>
  )
}
