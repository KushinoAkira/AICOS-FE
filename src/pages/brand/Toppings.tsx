import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, ConfirmDialog, DataTable, Field, Modal, QueryBoundary, type Column } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { brandApi, type CatalogTopping, type CatalogToppingInput } from "../../lib/api/brand"
import { formatVND } from "../../lib/format"

const digits = (s: string) => s.replace(/\D/g, "")

/** Brand Admin: shared topping catalog. Product form only selects from this list. */
export default function BrandToppings({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const toppings = useQuery({ queryKey: ["brand", "toppings"], queryFn: brandApi.toppings })
  const [editing, setEditing] = useState<CatalogTopping | "new" | null>(null)
  const [form, setForm] = useState({ label: "", price: "" })
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<CatalogTopping | null>(null)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["brand", "toppings"] })
    void qc.invalidateQueries({ queryKey: ["brand", "products"] })
  }

  const save = useMutation({
    mutationFn: (body: CatalogToppingInput) => brandApi.saveTopping(editing && editing !== "new" ? editing.id : null, body),
    onSuccess: () => { refresh(); setEditing(null); showToast("Đã lưu món thêm", "success") },
    onError: (e) => setError(e.message),
  })
  const remove = useMutation({
    mutationFn: (id: string) => brandApi.removeTopping(id),
    onSuccess: () => { refresh(); setRemoving(null); showToast("Đã xóa món thêm", "success") },
    onError: (e) => { setRemoving(null); showToast(e.message, "error") },
  })

  function open(t: CatalogTopping | "new") {
    setError(null)
    setEditing(t)
    setForm(t === "new" ? { label: "", price: "" } : { label: t.label, price: String(t.priceDelta) })
  }
  function submit() {
    const label = form.label.trim()
    const priceDelta = Number(form.price || "0")
    if (label.length < 2) return setError("Tên món thêm cần ít nhất 2 ký tự")
    if (!(priceDelta >= 0)) return setError("Giá món thêm không được âm")
    setError(null)
    save.mutate({ label, priceDelta })
  }

  const columns: Column<CatalogTopping>[] = [
    { key: "label", header: "Topping", sort: (t) => t.label, render: (t) => <span className="font-medium text-text-primary">{t.label}</span> },
    { key: "price", header: "Giá thêm", sort: (t) => t.priceDelta, render: (t) => formatVND(t.priceDelta) },
    { key: "count", header: "Đang dùng trên", sort: (t) => t.productCount, render: (t) => `${t.productCount} món` },
    {
      key: "act", header: "", className: "text-right",
      render: (t) => (
        <span className="flex justify-end gap-2">
          <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open(t)}>Sửa</Button>
          <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setRemoving(t)}>Xóa</Button>
        </span>
      ),
    },
  ]

  return (
    <PageFrame
      page="brand-toppings"
      navigate={navigate}
      uc="UC-14"
      title="Món thêm"
      subtitle="Quản lý món thêm dùng chung. Khi thêm món, chỉ chọn món thêm có sẵn — không nhập tay trên form món."
      action={<Button onClick={() => open("new")}>Thêm món thêm</Button>}
    >
      <QueryBoundary query={toppings}>
        {(rows) => <DataTable rows={rows} rowKey={(t) => t.id} columns={columns} emptyTitle="Chưa có món thêm nào" />}
      </QueryBoundary>

      <Modal open={!!editing} title={editing === "new" ? "Thêm món thêm" : "Sửa món thêm"} onClose={() => setEditing(null)} footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button loading={save.isPending} onClick={submit}>Lưu</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <Field label="Tên món thêm" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ví dụ: Trân châu" />
          <Field label="Giá thêm (₫)" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: digits(e.target.value) })} placeholder="0" />
          {editing && editing !== "new" && editing.productCount > 0 && (
            <p className="text-xs text-text-secondary">Đổi tên hoặc giá sẽ cập nhật trên {editing.productCount} món đang dùng món thêm này.</p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!removing}
        danger
        title={`Xóa món thêm ${removing?.label ?? ""}?`}
        message={removing && removing.productCount > 0
          ? `Món thêm sẽ bị gỡ khỏi ${removing.productCount} món đang dùng.`
          : "Món thêm sẽ bị xóa khỏi danh mục dùng chung."}
        confirmLabel="Xóa"
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </PageFrame>
  )
}
