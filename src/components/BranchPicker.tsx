import { selectClass } from "./ui"
import { hoursLabel, isOpenAt, type BranchChoice } from "../lib/takeawayBranch"

/**
 * Where the customer picks the order up.
 * Default: one branch just names it; several use a dropdown so a long chain does not push drinks off-screen.
 * Kiosk can pass `alwaysCards` (+ optional label/hint) to keep a card grid even for a single branch.
 */
export function BranchPicker({
  branches,
  value,
  onChange,
  label = "Chi nhánh nhận hàng",
  hint = "Thực đơn, giá và khung giờ theo từng chi nhánh. Đổi chi nhánh sẽ làm trống giỏ hàng.",
  alwaysCards = false,
}: {
  branches: BranchChoice[]
  value: string
  onChange: (id: string) => void
  label?: string
  hint?: string
  alwaysCards?: boolean
}) {
  const now = new Date()
  const current = branches.find((b) => b.id === value)

  if (!alwaysCards && branches.length === 1 && current) {
    return <p className="mb-5 text-sm text-text-secondary">Nhận tại <b className="text-text-primary">{current.name}</b>{current.address ? ` · ${current.address}` : ""}</p>
  }

  if (alwaysCards) {
    const cols =
      branches.length === 1
        ? "grid-cols-1 max-w-md"
        : branches.length === 2
          ? "grid-cols-1 sm:grid-cols-2 max-w-3xl"
          : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
    return (
      <fieldset className="mb-6">
        <legend className="mb-1 font-serif text-lg text-text-primary">{label}</legend>
        {hint && <p className="mb-3 text-sm text-text-secondary">{hint}</p>}
        <div role="radiogroup" aria-label={label} className={`grid gap-3 ${cols}`}>
          {branches.map((b) => {
            const selected = b.id === value
            const open = isOpenAt(b, now)
            const hours = hoursLabel(b)
            return (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(b.id)}
                className={`relative rounded-[18px] border p-4 text-left transition-[border-color,box-shadow,background-color,transform] duration-200 motion-reduce:transform-none ${
                  selected
                    ? "border-ink bg-sand/70 shadow-[0_14px_28px_-18px_rgb(61_40_23/0.55)] ring-1 ring-ink/25"
                    : "border-border bg-surface hover:-translate-y-px hover:border-clay/60 hover:shadow-[0_10px_22px_-16px_rgb(60_40_25/0.4)]"
                }`}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-serif text-xl text-text-primary">{b.name}</span>
                    {b.address && <span className="mt-1 block text-sm text-text-secondary">{b.address}</span>}
                    {hours && <span className="mt-1 block text-xs text-text-secondary">Giờ mở cửa {hours}</span>}
                  </span>
                  {open !== null && (
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                        open ? "bg-state-success/15 text-state-success" : "bg-bg-warm text-text-secondary"
                      }`}
                    >
                      {open ? "Đang mở" : "Đã đóng"}
                    </span>
                  )}
                </span>
                {selected && (
                  <span
                    aria-hidden
                    className="mt-3 inline-flex h-6 w-6 items-center justify-center rounded-full bg-ink text-on-dark"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                      <path d="M5 12l5 5L19 7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </fieldset>
    )
  }

  const open = current ? isOpenAt(current, now) : null
  const hours = current ? hoursLabel(current) : null
  const details = current ? [current.address, hours && `Giờ mở cửa ${hours}`].filter(Boolean).join(" · ") : ""
  return (
    <div className="mb-6 max-w-md">
      <label htmlFor="branch-picker" className="mb-1.5 block text-sm font-medium text-text-primary">{label}</label>
      <select id="branch-picker" value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{isOpenAt(b, now) === false ? " (đã đóng cửa)" : ""}</option>)}
      </select>
      {current && (
        <p className="mt-1.5 text-xs text-text-secondary">
          {open !== null && <span className={open ? "text-state-success" : ""}>{open ? "Đang mở" : "Đã đóng cửa"}</span>}
          {open !== null && details && " · "}{details}
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </div>
  )
}
