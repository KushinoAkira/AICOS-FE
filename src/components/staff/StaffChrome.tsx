import type { ButtonHTMLAttributes, ReactNode } from "react"

/** Soft roast atmosphere behind staff workspaces — tokens only, no purple/glow. */
export function StaffAtmosphere({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-8 -z-10 h-56 overflow-hidden"
      >
        <div className="absolute -left-16 top-0 h-48 w-48 rounded-full bg-terracotta/10 blur-3xl motion-safe:animate-[staff-drift_18s_ease-in-out_infinite]" />
        <div className="absolute right-0 top-8 h-40 w-64 rounded-full bg-sand/80 blur-3xl motion-safe:animate-[staff-drift_22s_ease-in-out_infinite_reverse]" />
        <div
          className="absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgb(111 78 55 / 0.07) 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
        />
      </div>
      {children}
    </div>
  )
}

export function StaffHero({
  eyebrow,
  title,
  subtitle,
  action,
  flat = false,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  action?: ReactNode
  /** Windows-app look: plain bold sans title, no entrance animation. */
  flat?: boolean
}) {
  if (flat) {
    return (
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          {eyebrow && <p className="mb-1 text-sm font-semibold text-[#835418]">{eyebrow}</p>}
          <h1 className="font-sans text-[1.6rem] font-extrabold leading-tight text-[#553722] sm:text-[1.75rem]">{title}</h1>
          {subtitle && <p className="mt-1 max-w-xl text-sm leading-relaxed text-text-secondary">{subtitle}</p>}
        </div>
        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </header>
    )
  }
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5 motion-safe:animate-[rise-in_0.55s_ease_both]">
      <div className="min-w-0 max-w-2xl">
        {eyebrow && (
          <p className="mb-2 text-sm font-medium capitalize text-clay">{eyebrow}</p>
        )}
        <h1 className="font-serif text-[2.1rem] font-normal leading-[1.08] tracking-[-0.02em] text-ink sm:text-[2.45rem]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-xl text-base leading-relaxed text-text-secondary">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </header>
  )
}

export function StaffPanel({
  title,
  hint,
  action,
  children,
  className = "",
  tone = "surface",
}: {
  title?: string
  hint?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  tone?: "surface" | "warm" | "espresso"
}) {
  const toneCls =
    tone === "espresso"
      ? "border-transparent bg-espresso text-on-dark shadow-[0_18px_40px_-24px_rgb(36_22_16/0.55)]"
      : tone === "warm"
        ? "border-border/80 bg-gradient-to-br from-sand/90 via-surface to-bg-warm"
        : "border-border/80 bg-surface/95 shadow-[0_12px_32px_-28px_rgb(36_22_16/0.45)]"
  return (
    <section className={`rounded-[20px] border p-5 sm:p-6 ${toneCls} ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className={`font-serif text-lg ${tone === "espresso" ? "text-on-dark" : "text-text-primary"}`}>
                {title}
              </h2>
            )}
            {hint && (
              <p className={`mt-1 text-sm ${tone === "espresso" ? "text-on-dark-muted" : "text-text-secondary"}`}>
                {hint}
              </p>
            )}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function StaffMetric({
  label,
  value,
  hint,
  emphasize,
}: {
  label: string
  value: string
  hint?: string
  emphasize?: boolean
}) {
  return (
    <div
      className={`rounded-[16px] px-4 py-3.5 ${
        emphasize
          ? "bg-espresso text-on-dark"
          : "border border-border/70 bg-bg-warm/80"
      }`}
    >
      <p className={`text-[11px] font-medium uppercase tracking-[0.08em] ${emphasize ? "text-on-dark-soft" : "text-text-secondary"}`}>
        {label}
      </p>
      <p className={`mt-1.5 tabular-nums ${emphasize ? "font-serif text-2xl text-on-dark" : "font-serif text-xl text-text-primary"}`}>
        {value}
      </p>
      {hint && (
        <p className={`mt-1 text-xs ${emphasize ? "text-on-dark-muted" : "text-text-secondary"}`}>{hint}</p>
      )}
    </div>
  )
}

type TileProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  hint?: string
  icon: ReactNode
  primary?: boolean
}

export function StaffActionTile({ label, hint, icon, primary, className = "", ...rest }: TileProps) {
  return (
    <button
      type="button"
      className={`group flex min-h-[4.75rem] flex-col items-start justify-between rounded-[16px] border px-4 py-3.5 text-left transition-[transform,box-shadow,border-color,background-color] duration-200 ease-out motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40 ${
        primary
          ? "border-espresso bg-espresso text-on-dark shadow-[0_14px_28px_-18px_rgb(36_22_16/0.7)] hover:bg-ink-lift"
          : "border-border/80 bg-surface hover:border-clay hover:shadow-[0_14px_28px_-20px_rgb(36_22_16/0.35)]"
      } ${className}`}
      {...rest}
    >
      <span
        aria-hidden
        className={`flex h-9 w-9 items-center justify-center rounded-[12px] ${
          primary ? "bg-white/12 text-on-dark" : "bg-sand text-espresso"
        }`}
      >
        {icon}
      </span>
      <span className="mt-3">
        <span className={`block text-sm font-semibold ${primary ? "text-on-dark" : "text-text-primary"}`}>{label}</span>
        {hint && (
          <span className={`mt-0.5 block text-xs ${primary ? "text-on-dark-muted" : "text-text-secondary"}`}>{hint}</span>
        )}
      </span>
    </button>
  )
}

export function StaffUrgentRow({
  title,
  meta,
  amount,
  onClick,
  urgent,
}: {
  title: string
  meta: string
  amount: string
  onClick: () => void
  urgent?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 rounded-[14px] border px-4 py-3.5 text-left transition-colors duration-150 hover:border-clay ${
        urgent ? "border-state-danger/35 bg-danger-bg/60" : "border-border/80 bg-bg-warm/50 hover:bg-surface"
      }`}
    >
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          {urgent && <span className="h-2 w-2 shrink-0 rounded-full bg-state-danger" aria-hidden />}
          <b className="truncate text-text-primary">{title}</b>
        </span>
        <span className="mt-0.5 block truncate text-xs text-text-secondary">{meta}</span>
      </span>
      <span className="shrink-0 font-serif text-lg tabular-nums text-text-primary">{amount}</span>
    </button>
  )
}
