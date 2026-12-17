import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { QRCodeSVG } from "qrcode.react"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, EmptyState, Field, Modal, QueryBoundary, Select, StatusPill } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { useActiveBranch } from "../../hooks/useActiveBranch"
import { env } from "../../config/env"
import { floorLabel } from "../../lib/branch"
import { tableApi } from "../../lib/api/manage"
import { ordersApi, type TableRow } from "../../lib/api/orders"

const qrUrl = (t: TableRow) => `${window.location.origin}/t/${t.qrToken}`
const PRINT_QR_ID = "qr-print"

/** The floor a table stands on: the area of the floor plan when the server gives one, else the old floor number. */
const floorKey = (t: TableRow) => t.areaId || `f${t.floor}`
const floorName = (t: TableRow) => t.areaName || floorLabel(t.floor)

/**
 * The code the server accepts (letters, digits, "-" and "_", at most 20): "Bàn T2" becomes "T2", "bàn số 5" becomes "SO5".
 * Vietnamese marks are dropped, spaces removed, letters made upper case.
 */
function tableCodeOf(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "D")
    .replace(/^\s*ban\s+/i, "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .toUpperCase()
    .slice(0, 20)
}

function tableError(message: string): string {
  if (/may only contain/i.test(message)) return "Mã bàn chỉ gồm chữ không dấu, số, dấu - hoặc _ (ví dụ T2, A-01)."
  if (/already|exists|duplicate|unique/i.test(message)) return "Chi nhánh đã có bàn mang mã này. Hãy chọn mã khác."
  if (/limit|plan/i.test(message)) return "Gói dịch vụ đã hết số bàn cho phép."
  return message
}

function downloadPng(id: string, filename: string) {
  const svg = document.getElementById(id)
  if (!(svg instanceof SVGSVGElement)) return
  const src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" }))
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement("canvas")
    canvas.width = 640
    canvas.height = 640
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.fillStyle = "white"
    ctx.fillRect(0, 0, 640, 640)
    ctx.drawImage(img, 0, 0, 640, 640)
    URL.revokeObjectURL(src)
    canvas.toBlob((blob) => {
      if (!blob) return
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob)
      a.download = filename
      a.click()
      URL.revokeObjectURL(a.href)
    })
  }
  img.src = src
}

function printSticker(t: TableRow) {
  const svg = document.getElementById(PRINT_QR_ID)
  if (!(svg instanceof SVGSVGElement)) return
  const w = window.open("", "_blank", "width=480,height=640")
  if (!w) return
  w.document.write(`<!doctype html><html><head><title>QR bàn ${t.code}</title>
    <style>body{font-family:Inter,system-ui,sans-serif;text-align:center;padding:32px;color:black;background:white}h1{font-size:28px;margin:0 0 8px}p{margin:0 0 16px;font-size:14px}svg{width:240px;height:240px}</style>
    </head><body><h1>Bàn ${t.code}</h1><p>${floorName(t)} · Quét mã để gọi món</p>${svg.outerHTML}</body></html>`)
  w.document.close()
  w.focus()
  w.print()
}

function TableCard({ t, onOpen }: { t: TableRow; onOpen: () => void }) {
  const busy = t.orders.length > 0
  return (
    <li className="rounded-[16px] border border-border bg-surface p-5">
      <div className="flex items-start gap-4">
        <QRCodeSVG value={qrUrl(t)} size={88} className="shrink-0 rounded-[8px] bg-surface p-1" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="font-serif text-xl text-text-primary">Bàn {t.code}</p>
            <StatusPill tone={busy ? "pending" : "neutral"}>{busy ? (t.billRequested ? "Chờ thanh toán" : "Đang phục vụ") : "Trống"}</StatusPill>
          </div>
          <p className="mt-1 text-sm text-text-secondary">{t.seats} chỗ · {floorName(t)}</p>
        </div>
      </div>
      <Button variant="secondary" className="mt-4 w-full" onClick={onOpen}>Xem / in QR</Button>
    </li>
  )
}

export default function BranchTables({ navigate }: { navigate: (p: Page) => void }) {
  const { branchId, branch, needsSelection, canSwitch } = useActiveBranch()
  const qc = useQueryClient()
  const { showToast } = useToast()
  const tables = useQuery({
    queryKey: ["tables", branchId],
    queryFn: () => ordersApi.tables(),
    enabled: !!branchId,
  })
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState("")
  const [seats, setSeats] = useState("2")
  const [floor, setFloor] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<TableRow | null>(null)
  const [floorTab, setFloorTab] = useState<string>("all")
  // The floors are the floors of the floor plan (Sơ đồ tầng), empty ones included.
  const areas = useQuery({
    queryKey: ["table-areas", branchId],
    queryFn: () => tableApi.areas(branchId ?? undefined),
    enabled: !!branchId && !env.useMock,
  })

  const floors = useMemo(() => {
    const list: { key: string; label: string }[] = [...(areas.data ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((a) => ({ key: a.id, label: a.name }))
    for (const t of tables.data ?? []) {
      if (!list.some((f) => f.key === floorKey(t))) list.push({ key: floorKey(t), label: floorName(t) })
    }
    if (env.useMock) {
      for (const n of [1, 2, 3, 4, 5]) if (!list.some((f) => f.key === `f${n}`)) list.push({ key: `f${n}`, label: floorLabel(n) })
    }
    return list
  }, [areas.data, tables.data])
  const pickedFloor = floors.find((f) => f.key === floor) ?? floors[0]
  const finalCode = tableCodeOf(code)

  const add = useMutation({
    mutationFn: () => {
      const key = pickedFloor?.key ?? ""
      return ordersApi.addTable({
        code: finalCode,
        seats: Math.min(50, Math.max(1, Number(seats) || 2)),
        floor: key.startsWith("f") ? Number(key.slice(1)) || 1 : 1,
        areaId: key.startsWith("f") ? undefined : key,
      })
    },
    onSuccess: (row) => {
      void qc.invalidateQueries({ queryKey: ["tables", branchId] })
      void qc.invalidateQueries({ queryKey: ["floor-tables"] })
      void qc.invalidateQueries({ queryKey: ["floor-layout"] })
      void qc.invalidateQueries({ queryKey: ["table-areas", branchId] })
      setOpen(false)
      setCode("")
      setFloorTab(floorKey(row))
      setQr(row)
      showToast(`Đã tạo bàn ${row.code} (${floorName(row)}) và mã QR.`, "success")
    },
    onError: (e) => setError(tableError(e.message)),
  })
  const openAdd = () => {
    setError(null)
    setFloor(floorTab !== "all" ? floorTab : floors[0]?.key ?? "")
    setOpen(true)
  }

  if (needsSelection) {
    return (
      <PageFrame page="branch-tables" navigate={navigate} uc="UC-23" title="Bàn và mã QR" subtitle="Chọn chi nhánh để quản lý bàn và QR.">
        <EmptyState title="Chưa chọn chi nhánh" description={canSwitch ? "Dùng bộ chọn chi nhánh ở thanh bên." : "Tài khoản chưa gán chi nhánh."} />
      </PageFrame>
    )
  }

  return (
    <PageFrame
      page="branch-tables"
      navigate={navigate}
      uc="UC-23"
      title="Bàn và mã QR"
      subtitle={`Bàn của ${branch?.name ?? "chi nhánh"}, chia theo tầng như Sơ đồ tầng. Mỗi bàn một mã QR để in dán lên bàn.`}
      action={<Button onClick={openAdd}>Thêm bàn</Button>}
    >
      <QueryBoundary query={tables}>
        {(rows) => {
          if (rows.length === 0) {
            return <EmptyState title="Chưa có bàn" description="Thêm bàn đầu tiên để hệ thống tạo mã QR gọi món." action={<Button onClick={openAdd}>Thêm bàn</Button>} />
          }
          const visible = floorTab === "all" ? rows : rows.filter((t) => floorKey(t) === floorTab)
          return (
            <>
              <div className="mb-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFloorTab("all")}
                  className={`rounded-full px-4 py-1.5 text-sm ${floorTab === "all" ? "bg-espresso text-white" : "bg-sand text-text-secondary"}`}
                >
                  Tất cả
                </button>
                {floors.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFloorTab(f.key)}
                    className={`rounded-full px-4 py-1.5 text-sm ${floorTab === f.key ? "bg-espresso text-white" : "bg-sand text-text-secondary"}`}
                  >
                    {f.label} ({rows.filter((t) => floorKey(t) === f.key).length})
                  </button>
                ))}
              </div>
              {visible.length === 0 ? (
                <EmptyState title="Tầng này chưa có bàn" description="Bấm Thêm bàn, hoặc đặt bàn trong Sơ đồ tầng." action={<Button onClick={openAdd}>Thêm bàn</Button>} />
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {visible.map((t) => <TableCard key={t.id} t={t} onOpen={() => setQr(t)} />)}
                </ul>
              )}
            </>
          )
        }}
      </QueryBoundary>
      <Modal open={open} title="Thêm bàn" onClose={() => setOpen(false)} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Hủy</Button><Button loading={add.isPending} disabled={!finalCode || !pickedFloor} disabledReason={!pickedFloor ? "Tạo tầng trong Sơ đồ tầng trước" : "Nhập mã bàn"} onClick={() => add.mutate()}>Tạo bàn và QR</Button></>}>
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">
            Tạo nhanh một bàn mới kèm mã QR (không cần vẽ sơ đồ). Bàn được đặt vào tầng bạn chọn; muốn đổi chỗ bàn thì kéo thả trong Sơ đồ tầng.
          </p>
          {error && <Banner>{error}</Banner>}
          <Field
            label="Mã bàn"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            hint={code.trim() && finalCode !== code.trim() ? `Mã sẽ lưu: ${finalCode || "(trống)"} — chỉ gồm chữ không dấu, số, - và _.` : "Ví dụ T2 hoặc A-01. Khách thấy \"Bàn T2\"."}
          />
          <Field label="Số chỗ" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, ""))} hint="Từ 1 đến 50 chỗ." />
          <Select
            label="Tầng"
            value={pickedFloor?.key ?? ""}
            onChange={(v) => setFloor(v)}
            options={floors.map((f) => ({ value: f.key, label: f.label }))}
          />
        </div>
      </Modal>
      <Modal
        open={!!qr}
        title={`QR bàn ${qr?.code ?? ""}`}
        onClose={() => setQr(null)}
        footer={qr && (
          <>
            <Button variant="secondary" onClick={() => setQr(null)}>Đóng</Button>
            <Button variant="secondary" onClick={() => downloadPng(PRINT_QR_ID, `qr-ban-${qr.code}.png`)}>Tải PNG</Button>
            <Button onClick={() => printSticker(qr)}>In</Button>
          </>
        )}
      >
        {qr && (
          <div className="flex flex-col items-center gap-3">
            <QRCodeSVG id={PRINT_QR_ID} value={qrUrl(qr)} size={200} />
            <p className="text-sm text-text-secondary">{floorName(qr)} · Khách quét để gọi món tại bàn {qr.code}.</p>
            <a href={qrUrl(qr)} target="_blank" rel="noreferrer" className="break-all text-sm text-clay underline">{qrUrl(qr)}</a>
            <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(qrUrl(qr)).then(() => showToast("Đã sao chép liên kết QR", "success"))}>Sao chép liên kết</Button>
          </div>
        )}
      </Modal>
    </PageFrame>
  )
}
