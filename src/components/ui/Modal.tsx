import { useEffect, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Button } from "./Button"

export function Modal({ open, title, onClose, children, footer, size = "md" }: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** `md` for forms, `lg` for wide pickers. */
  size?: "md" | "lg"
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  // Keep the page behind from scrolling while the dialog is open.
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  if (!open) return null
  // Rendered through a portal into <body>: staff pages wrap content in `isolate` stacking contexts
  // (StaffAtmosphere), which would trap the dialog below the app header (z-30) no matter how high
  // its own z-index is.
  return createPortal(
    // z-[80] sits above the app progress bar (z-[60]) and toasts (z-[70]) so nothing overlays the dialog.
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto overscroll-contain bg-[rgba(58,46,34,0.45)] p-3 sm:items-center sm:p-6"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={`my-auto flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden rounded-[20px] bg-surface shadow-xl sm:max-h-[calc(100dvh-3rem)] ${size === "lg" ? "max-w-3xl" : "max-w-lg"}`}
      >
        {/* Fixed header: the title never scrolls away nor gets overlapped by the body. */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border bg-surface px-5 py-4 sm:px-6">
          <h2 className="font-serif text-xl leading-tight text-text-primary">{title}</h2>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="-mr-1 -mt-1 shrink-0 rounded-full p-2 text-lg leading-none text-text-secondary transition-colors hover:bg-bg-warm hover:text-text-primary"
          >
            ×
          </button>
        </div>
        {/* Only this area scrolls; the header and footer stay put. */}
        <div className="min-h-0 flex-1 overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border bg-surface px-5 py-4 sm:px-6">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** Sensitive actions: confirmation + optional mandatory reason (audit) or typed phrase (GitHub-style). */
export function ConfirmDialog({ open, title, message, confirmLabel = "Xác nhận", requireReason, confirmPhrase, danger, loading, onConfirm, onCancel, reason, onReason, phrase, onPhrase }: {
  open: boolean; title: string; message: string; confirmLabel?: string; requireReason?: boolean
  /** Exact string the user must type to enable confirm (e.g. floor name). */
  confirmPhrase?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void; onCancel: () => void; reason?: string; onReason?: (v: string) => void
  phrase?: string; onPhrase?: (v: string) => void
}) {
  const reasonBlocked = requireReason && !(reason ?? "").trim()
  const phraseBlocked = !!confirmPhrase && (phrase ?? "").trim() !== confirmPhrase
  const blocked = reasonBlocked || phraseBlocked
  const disabledReason = reasonBlocked
    ? "Vui lòng nhập lý do"
    : phraseBlocked
      ? `Nhập đúng “${confirmPhrase}” để xác nhận`
      : undefined
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" disabled={loading} onClick={onCancel}>Hủy</Button>
          <Button variant={danger ? "danger" : "primary"} loading={loading} disabled={blocked} disabledReason={disabledReason} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="text-sm text-text-secondary">{message}</p>
      {confirmPhrase && (
        <div className="mt-4">
          <label className="mb-1.5 block text-sm text-text-secondary">
            Nhập <span className="font-medium text-text-primary">{confirmPhrase}</span> để xác nhận
          </label>
          <input
            aria-label="Xác nhận bằng cách nhập tên"
            value={phrase ?? ""}
            onChange={(e) => onPhrase?.(e.target.value)}
            placeholder={confirmPhrase}
            autoComplete="off"
            className="w-full rounded-[10px] border border-border px-3 py-2 text-sm outline-none focus:border-terracotta"
          />
        </div>
      )}
      {requireReason && (
        <textarea
          aria-label="Lý do"
          value={reason ?? ""}
          onChange={(e) => onReason?.(e.target.value)}
          placeholder="Nhập lý do (bắt buộc)"
          className="mt-4 w-full rounded-[10px] border border-border p-3 text-sm outline-none focus:border-terracotta"
          rows={3}
        />
      )}
    </Modal>
  )
}
