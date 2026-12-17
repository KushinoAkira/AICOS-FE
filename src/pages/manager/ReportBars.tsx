import { EmptyState } from "../../components/ui"

export type BarRow = { key: string; label: string; value: number; figure: string; detail?: string; share?: string; tone?: "main" | "soft" | "danger" }

const FILL: Record<NonNullable<BarRow["tone"]>, string> = { main: "bg-terracotta", soft: "bg-clay/60", danger: "bg-state-danger/70" }

/** One ranked bar per row: label, a bar sized against the largest value, the figure and its share. */
export function BarList({ rows, empty }: { rows: BarRow[]; empty: string }) {
  if (rows.length === 0) return <EmptyState title={empty} />
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="divide-y divide-border/60 text-sm">
      {rows.map((r) => (
        <li key={r.key} className="py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-text-primary">{r.label}</span>
            <span className="flex items-baseline gap-3 whitespace-nowrap">
              <span className="font-medium text-text-primary">{r.figure}</span>
              {r.share && <span className="w-14 text-right text-text-secondary">{r.share}</span>}
            </span>
          </div>
          <span className="mt-1.5 block h-1.5 rounded-full bg-bg-warm"><span className={`block h-1.5 rounded-full ${FILL[r.tone ?? "main"]}`} style={{ width: `${Math.max(3, (r.value / max) * 100)}%` }} /></span>
          {r.detail && <span className="mt-1 block text-xs text-text-secondary">{r.detail}</span>}
        </li>
      ))}
    </ul>
  )
}
