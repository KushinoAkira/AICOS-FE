import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useParams } from "react-router"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, EmptyState, Field, QueryBoundary } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { ordersApi } from "../../lib/api/orders"
import { sessionOpsApi, type SplitPlanGroup } from "../../lib/api/sessionOps"
import { formatVND } from "../../lib/format"

/**
 * Draft split-bill groups (Mobile MainSplitBillScreen parity).
 * Allocation only — group payment stays blocked by Backend policy.
 */
export default function CashierSplitDraft({ navigate }: { navigate: (p: Page, params?: Record<string, string>) => void }) {
  const { tableCode: rawCode = "" } = useParams()
  const tableCode = decodeURIComponent(rawCode)
  const { branchId } = useActiveBranch()
  const qc = useQueryClient()
  const { showToast } = useToast()

  const tables = useQuery({ queryKey: ["tables", branchId], queryFn: () => ordersApi.tables(), enabled: !!branchId })
  const table = useMemo(() => (tables.data ?? []).find((t) => t.code === tableCode) ?? null, [tables.data, tableCode])
  const session = useQuery({
    queryKey: ["table-session", tableCode, branchId],
    queryFn: () => sessionOpsApi.sessionByTable(tableCode, branchId ?? undefined),
    enabled: !!tableCode,
  })
  const bill = useQuery({
    queryKey: ["session-bill", session.data?.id, tableCode],
    queryFn: () => sessionOpsApi.bill(session.data!.id, table),
    enabled: !!session.data?.id && !!table,
  })

  const plan = useQuery({
    queryKey: ["split-plan", bill.data?.billId, session.data?.id],
    queryFn: () => sessionOpsApi.splitPlan(bill.data!.billId!, session.data!.id),
    enabled: !!bill.data?.billId && !!session.data?.id,
  })

  const [groups, setGroups] = useState<SplitPlanGroup[] | null>(null)
  const [name, setName] = useState("")
  const liveGroups = groups ?? plan.data?.groups ?? []

  const save = useMutation({
    mutationFn: async () => {
      if (!bill.data?.billId || !session.data?.id || !plan.data) throw new Error("Chưa tải được kế hoạch tách.")
      return sessionOpsApi.saveSplitPlan(bill.data.billId, {
        sessionId: session.data.id,
        version: plan.data.version,
        fingerprint: plan.data.fingerprint,
        groups: liveGroups.map((g) => ({ id: g.id, name: g.name, items: g.items })),
      })
    },
    onSuccess: (p) => {
      setGroups(p.groups)
      void qc.invalidateQueries({ queryKey: ["split-plan"] })
      showToast("Đã lưu nhóm tách nháp.", "success")
    },
    onError: (e) => showToast(e.message, "error"),
  })

  const addGroup = () => {
    const label = name.trim() || `Nhóm ${liveGroups.length + 1}`
    setGroups([...liveGroups, { id: crypto.randomUUID(), name: label, items: [], subtotal: 0 }])
    setName("")
  }

  const assign = (orderItemId: string, quantity: number, groupId: string) => {
    const next = liveGroups.map((g) => ({
      ...g,
      items: g.items.filter((i) => i.orderItemId !== orderItemId),
    }))
    const target = next.find((g) => g.id === groupId)
    if (target) target.items.push({ orderItemId, quantity })
    const lines = plan.data?.lines ?? []
    setGroups(
      next.map((g) => ({
        ...g,
        subtotal: g.items.reduce((s, i) => {
          const line = lines.find((l) => l.orderItemId === i.orderItemId)
          return s + (line ? line.unitPrice * i.quantity : 0)
        }, 0),
      })),
    )
  }

  return (
    <PageFrame
      page="cashier-split-draft"
      navigate={navigate}
      uc="UC-28"
      title={`Tách hóa đơn · Bàn ${tableCode}`}
      subtitle="Nhóm phân bổ nháp — chưa thu tiền theo nhóm."
      action={<Button variant="secondary" onClick={() => navigate("cashier-table-detail", { tableCode })}>Chi tiết bàn</Button>}
    >
      {!session.data && <EmptyState title="Chưa có phiên" description="Mở bàn có đơn trước." />}
      {session.data && !bill.data?.billId && bill.isFetched && (
        <Banner>Cần hóa đơn phiên (Payments) để tách nháp. Thu theo đơn vẫn dùng được ở màn hóa đơn.</Banner>
      )}
      <QueryBoundary query={plan}>
        {(view) => {
          if (view.unavailable) {
            return <Banner>{view.unavailableMessage ?? "Chưa bật SplitBill."}</Banner>
          }
          return (
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-[16px] border border-border bg-surface p-5">
                <h2 className="font-serif text-lg text-text-primary">Dòng trên hóa đơn</h2>
                {view.paymentBlockedReason && <p className="mt-2 text-sm text-text-secondary">{view.paymentBlockedReason}</p>}
                <ul className="mt-4 space-y-3">
                  {view.lines.map((l) => (
                    <li key={l.orderItemId} className="rounded-[12px] border border-border p-3 text-sm">
                      <div className="flex justify-between gap-2">
                        <span>
                          <b className="text-text-primary">{l.quantity}× {l.name}</b>
                          <span className="text-text-secondary"> · {l.orderCode}</span>
                        </span>
                        <span className="tabular-nums">{formatVND(l.unitPrice * l.quantity)}</span>
                      </div>
                      {liveGroups.length > 0 && view.editable && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {liveGroups.map((g) => (
                            <Button key={g.id} variant="secondary" className="!min-h-9 !px-3 !py-1 text-xs" onClick={() => assign(l.orderItemId, l.quantity, g.id)}>
                              → {g.name}
                            </Button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-4">
                <div className="rounded-[16px] border border-border bg-surface p-5">
                  <h2 className="font-serif text-lg text-text-primary">Nhóm nháp</h2>
                  <div className="mt-3 flex gap-2">
                    <Field label="Tên nhóm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nhóm A" />
                    <Button className="self-end" variant="secondary" disabled={!view.editable} onClick={addGroup}>Thêm</Button>
                  </div>
                  <ul className="mt-4 space-y-3">
                    {liveGroups.length === 0 ? (
                      <li className="text-sm text-text-secondary">Chưa có nhóm. Thêm nhóm rồi gán dòng từ cột trái.</li>
                    ) : (
                      liveGroups.map((g) => (
                        <li key={g.id} className="rounded-[12px] border border-border p-3">
                          <div className="flex justify-between">
                            <b className="text-text-primary">{g.name}</b>
                            <span className="tabular-nums text-sm">{formatVND(g.subtotal)}</span>
                          </div>
                          <p className="mt-1 text-xs text-text-secondary">{g.items.length} dòng đã gán</p>
                        </li>
                      ))
                    )}
                  </ul>
                  <p className="mt-3 text-sm text-text-secondary">
                    Đã phân {formatVND(liveGroups.reduce((s, g) => s + g.subtotal, 0))} · còn {formatVND(view.unallocatedSubtotal)}
                  </p>
                  <Button
                    className="mt-4 w-full"
                    loading={save.isPending}
                    disabled={!view.editable}
                    disabledReason="Plan đang khóa"
                    onClick={() => save.mutate()}
                  >
                    Lưu nhóm nháp
                  </Button>
                </div>
              </section>
            </div>
          )
        }}
      </QueryBoundary>
    </PageFrame>
  )
}
