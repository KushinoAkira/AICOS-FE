import { useEffect, useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useParams } from "react-router"
import type { Page } from "../../App"
import { BranchPicker } from "../../components/BranchPicker"
import { CustomerFrame } from "../../components/CustomerFrame"
import { FloorPlanCanvas } from "../../components/floor/FloorPlanCanvas"
import { Button, EmptyState, ErrorState, LoadingState, chipClass } from "../../components/ui"
import { HomeLogo } from "../../components/AuthShell"
import { ApiError } from "../../lib/api/http"
import { branchesApi } from "../../lib/api/identity"
import { publicFloorPlanApi, toAreaViews } from "../../lib/api/publicFloorPlan"
import { currentBrandSlug } from "../../lib/brand"
import { defaultBranch, rememberBranch, rememberedBranch } from "../../lib/takeawayBranch"

/**
 * Guest / customer map of a branch: areas, table codes and facilities from the public floor-plan API.
 * No live occupancy — that stays staff-only.
 */
export default function BranchFloorPlan({
  navigate,
  page,
}: {
  navigate: (p: Page, params?: Record<string, string>) => void
  page: "customer-floor-plan" | "brand-floor-plan"
}) {
  const { brandSlug = "" } = useParams()
  const isPublic = page === "brand-floor-plan"
  const brand = isPublic ? brandSlug.toLowerCase() : currentBrandSlug()
  const branches = useQuery({
    queryKey: ["public", "branches", brand],
    queryFn: () => branchesApi.listActiveOf(brand!),
    enabled: !!brand,
  })
  const [chosen, setChosen] = useState<string | null>(null)
  const list = branches.data ?? []
  const branch = list.find((b) => b.id === chosen) ?? defaultBranch(list, rememberedBranch(brand))
  const branchId = branch?.id ?? ""

  function pickBranch(id: string) {
    if (id === branchId) return
    setChosen(id)
    if (brand) rememberBranch(brand, id)
  }

  const planQ = useQuery({
    queryKey: ["public", "floor-plan", branchId],
    queryFn: () => publicFloorPlanApi.get(branchId),
    enabled: !!branchId,
    retry: false,
  })

  const areas = useMemo(() => (planQ.data ? toAreaViews(planQ.data) : []), [planQ.data])
  const [areaId, setAreaId] = useState<string | null>(null)
  const active = areas.find((a) => a.id === areaId) ?? areas[0]

  useEffect(() => {
    if (!areaId && areas[0]) setAreaId(areas[0].id)
    if (areaId && areas.length && !areas.some((a) => a.id === areaId)) setAreaId(areas[0]?.id ?? null)
  }, [areas, areaId])

  const missingPlan = planQ.isError && planQ.error instanceof ApiError && planQ.error.status === 404

  const body = (
    <>
      {!brand && (
        <EmptyState
          title="Chưa chọn quán"
          description="Chọn quán trước khi xem sơ đồ."
          action={<Button onClick={() => navigate(isPublic ? "landing" : "customer-shops")}>Chọn quán</Button>}
        />
      )}
      {brand && branches.isError && <ErrorState description={branches.error.message} onRetry={() => void branches.refetch()} />}
      {brand && branches.data?.length === 0 && (
        <EmptyState title="Chưa có chi nhánh" description="Thương hiệu này chưa có chi nhánh đang mở." />
      )}
      {brand && branches.isPending && <LoadingState />}
      {branch && (
        <BranchPicker
          branches={list}
          value={branchId}
          onChange={pickBranch}
          label="Chi nhánh"
          hint="Sơ đồ bàn và khu vực theo từng chi nhánh."
        />
      )}
      {branchId && planQ.isPending && <LoadingState label="Đang tải sơ đồ…" />}
      {missingPlan && (
        <EmptyState
          title="Chưa có sơ đồ"
          description={`${branch?.name ?? "Chi nhánh này"} chưa công bố sơ đồ bàn cho khách.`}
        />
      )}
      {planQ.isError && !missingPlan && (
        <ErrorState description={planQ.error.message} onRetry={() => void planQ.refetch()} />
      )}
      {planQ.data && areas.length === 0 && (
        <EmptyState title="Chưa có khu vực" description="Chi nhánh chưa có khu vực trên sơ đồ." />
      )}
      {active && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label="Khu vực">
            {areas.map((a) => (
              <button
                key={a.id}
                type="button"
                role="tab"
                aria-selected={a.id === active.id}
                onClick={() => setAreaId(a.id)}
                className={`${chipClass(a.id === active.id, "outline")} !min-h-10`}
              >
                {a.name}
              </button>
            ))}
          </div>
          <p className="mb-3 text-sm text-text-secondary">
            {branch?.name} · {active.name}. Vuốt hoặc lăn chuột để xem toàn bộ mặt bằng; mã trên ô là số bàn.
          </p>
          <p className="mb-3 text-sm text-text-secondary">Sơ đồ chỉ để định hướng — trạng thái bàn trống/đang ngồi chỉ nhân viên thấy.</p>
          <div className="mt-4">
            <FloorPlanCanvas
              className="h-[min(70vh,640px)] min-h-[360px]"
              layout={active.layout}
              widthUnits={active.widthUnits}
              heightUnits={active.heightUnits}
              editable={false}
              tool="select"
              tableMeta={active.tableMeta}
            />
          </div>
          <ul className="mt-4 flex flex-wrap gap-4 text-sm text-text-secondary" aria-label="Chú thích">
            <li className="flex items-center gap-2">
              <span className="inline-block h-3.5 w-3.5 rounded-full border border-border" style={{ background: "#E8DCC8" }} /> Bàn
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-3.5 w-3.5 rounded-sm" style={{ background: "#7A8F6E" }} /> WC
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-3.5 w-3.5 rounded-sm" style={{ background: "#C97B4A" }} /> Quầy
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-3.5 w-3.5 rounded-sm" style={{ background: "#C4A35A" }} /> Cửa
            </li>
          </ul>
        </>
      )}
    </>
  )

  if (!isPublic) {
    return (
      <CustomerFrame page="customer-floor-plan" navigate={navigate} uc="UC-25" title="Sơ đồ quán" subtitle="Xem mặt bằng từng chi nhánh.">
        {body}
      </CustomerFrame>
    )
  }

  return (
    <div className="min-h-screen bg-bg-base">
      <header className="border-b border-border bg-surface px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <HomeLogo />
          <Button variant="secondary" onClick={() => navigate("brand-menu", { brandSlug: brand ?? "" })}>
            Về thực đơn
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-8">
        <h1 className="type-title mb-4 text-2xl text-text-primary sm:text-3xl">Sơ đồ quán</h1>
        {body}
      </main>
    </div>
  )
}
