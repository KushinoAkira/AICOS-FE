import type { Plan } from "../lib/api/platform"
import { formatVND } from "../lib/format"
import { Button } from "./ui"

const limit = (n: number | undefined, unit: string) => (n ? `Tối đa ${n} ${unit}` : `Không giới hạn ${unit}`)

function features(p: Plan, prev?: Plan): { intro?: string; items: string[] } {
  const limits = [limit(p.maxBranches, "chi nhánh"), limit(p.maxUsers, "tài khoản nhân sự").replace("Tối đa", "Đến")]
  if (p.maxTablesPerBranch !== undefined) limits.push(p.maxTablesPerBranch ? `Đến ${p.maxTablesPerBranch} bàn mỗi quán` : "Không giới hạn số bàn mỗi quán")
  const chain = p.maxBranches !== 1 ? ["Thực đơn chung, giá riêng từng quán", "Báo cáo toàn chuỗi"] : []
  if (!prev) return { items: [...limits, "Gọi món QR tại bàn", "Thu ngân và màn hình pha chế", "Báo cáo doanh thu", ...chain] }
  return { intro: `Mọi thứ trong ${prev.name}, thêm:`, items: [...limits, ...(prev.maxBranches === 1 ? chain : [])] }
}

function Tick() {
  return (
    <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m4 10.5 4 4 8-9" />
    </svg>
  )
}

function Mark({ level }: { level: number }) {
  return (
    <svg viewBox="0 0 48 48" className="h-12 w-12 text-terracotta" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10 22h24v8a10 10 0 0 1-10 10h-4a10 10 0 0 1-10-10z" />
      <path d="M34 25h2.5a4.5 4.5 0 0 1 0 9H33" />
      {Array.from({ length: level }, (_, i) => <path key={i} d={`M${16 + i * 6} 16c-2-2 2-3 0-6`} />)}
    </svg>
  )
}

/** Pricing cards: the middle plan of three or more is highlighted; every card starts the registration itself. */
export default function PlanCards({ plans, onPick }: { plans: Plan[]; onPick: (id: string) => void }) {
  const sorted = [...plans].sort((a, b) => a.monthlyFee - b.monthlyFee)
  const popular = sorted.length >= 3 ? sorted[Math.floor(sorted.length / 2)]!.id : undefined
  return (
    <ul className="mt-6 grid items-stretch gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="plan-cards">
      {sorted.map((p, i) => {
        const hot = p.id === popular
        const f = features(p, sorted[i - 1])
        return (
          <li key={p.id} className={`relative flex flex-col rounded-[16px] border bg-surface p-6 ${hot ? "border-2 border-terracotta shadow-lg lg:-translate-y-2" : "border-border"}`}>
            {hot && <span className="absolute right-5 top-5 rounded-full bg-terracotta px-3 py-1 text-xs font-medium text-bg-base">Phổ biến</span>}
            <Mark level={Math.min(i + 1, 3)} />
            <h3 className="mt-4 font-serif text-2xl text-text-primary">{p.name}</h3>
            {p.description && <p className="mt-1 min-h-[3.75rem] text-sm text-text-secondary">{p.description}</p>}
            <p className="mt-4 flex items-baseline gap-1.5">
              <span className="whitespace-nowrap font-serif text-3xl font-semibold text-text-primary">{p.monthlyFee > 0 ? formatVND(p.monthlyFee) : "Miễn phí"}</span>
              {p.monthlyFee > 0 && <span className="whitespace-nowrap text-sm text-text-secondary">/ tháng</span>}
            </p>
            <Button variant={hot ? "primary" : "secondary"} onClick={() => onPick(p.id)} aria-label={`Chọn ${p.name}`} className="mt-5 min-h-11 w-full">
              Chọn gói này
            </Button>
            <p className="mt-2 text-center text-xs text-text-secondary">Không ràng buộc dài hạn</p>
            <div className="mt-5 border-t border-border pt-5">
              {f.intro && <p className="mb-3 text-sm text-text-secondary">{f.intro}</p>}
              <ul className="space-y-2.5 text-sm text-text-primary">
                {f.items.map((t) => <li key={t} className="flex gap-2.5"><Tick />{t}</li>)}
              </ul>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
