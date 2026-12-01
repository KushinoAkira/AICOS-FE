import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PageFrame } from "../../components/PageFrame"
import { Banner, Button, ConfirmDialog, DataTable, Field, Modal, QueryBoundary, StatusPill, type Column } from "../../components/ui"
import { useToast } from "../../context/ToastContext"
import { brandApi, type MenuCategory, type MenuCategoryInput } from "../../lib/api/brand"

/** Brand Admin: CRUD for menu categories (UC-14). Products pick an existing category — no inline create. */
export default function BrandCategories({ navigate }: { navigate: (p: Page) => void }) {
  const qc = useQueryClient()
  const { showToast } = useToast()
  const categories = useQuery({ queryKey: ["brand", "categories"], queryFn: brandApi.categories })
  const [editing, setEditing] = useState<MenuCategory | "new" | null>(null)
  const [form, setForm] = useState({ name: "", sortOrder: "0" })
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<MenuCategory | null>(null)
  const [hiding, setHiding] = useState<MenuCategory | null>(null)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["brand", "categories"] })
    void qc.invalidateQueries({ queryKey: ["brand", "products"] })
  }

  const save = useMutation({
    mutationFn: (body: MenuCategoryInput) => brandApi.saveCategory(editing && editing !== "new" ? editing.id : null, body),
    onSuccess: () => { refresh(); setEditing(null); showToast("Đã lưu danh mục", "success") },
    onError: (e) => setError(e.message),
  })
  const status = useMutation({
    mutationFn: (c: MenuCategory) => brandApi.setCategoryStatus(c.id, c.status === "Active" ? "Hidden" : "Active"),
    onSuccess: () => { refresh(); setHiding(null); showToast("Đã cập nhật trạng thái danh mục", "success") },
    onError: (e) => showToast(e.message, "error"),
  })
  const remove = useMutation({
    mutationFn: (id: string) => brandApi.removeCategory(id),
    onSuccess: () => { refresh(); setRemoving(null); showToast("Đã xóa danh mục", "success") },
    onError: (e) => { setRemoving(null); showToast(e.message, "error") },
  })

  function open(c: MenuCategory | "new") {
    setError(null)
    setEditing(c)
    setForm(c === "new" ? { name: "", sortOrder: String((categories.data?.length ?? 0) + 1) } : { name: c.name, sortOrder: String(c.sortOrder) })
  }
  function submit() {
    const name = form.name.trim()
    const sortOrder = Number(form.sortOrder)
    if (name.length < 2) return setError("Tên danh mục cần ít nhất 2 ký tự")
    if (!Number.isFinite(sortOrder) || sortOrder < 0) return setError("Thứ tự sắp xếp phải từ 0 trở lên")
    setError(null)
    save.mutate({ name, sortOrder })
  }

  const columns: Column<MenuCategory>[] = [
    { key: "name", header: "Danh mục", sort: (c) => c.name, render: (c) => <span className="font-medium text-text-primary">{c.name}</span> },
    { key: "sort", header: "Thứ tự", sort: (c) => c.sortOrder, render: (c) => c.sortOrder },
    { key: "count", header: "Số món", sort: (c) => c.productCount, render: (c) => c.productCount },
    { key: "status", header: "Trạng thái", render: (c) => <StatusPill tone={c.status === "Active" ? "success" : "neutral"}>{c.status === "Active" ? "Hiện" : "Ẩn"}</StatusPill> },
    {
      key: "act", header: "", className: "text-right",
      render: (c) => (
        <span className="flex justify-end gap-2">
          <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open(c)}>Sửa</Button>
          <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setHiding(c)}>{c.status === "Active" ? "Ẩn" : "Hiện"}</Button>
          <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => {
            if (c.productCount > 0) showToast("Danh mục còn món. Chuyển món sang danh mục khác hoặc ẩn danh mục.", "error")
            else setRemoving(c)
          }}>Xóa</Button>
        </span>
      ),
    },
  ]

  return (
    <PageFrame
      page="brand-categories"
      navigate={navigate}
      uc="UC-14"
      title="Danh mục"
      subtitle="Tạo và chỉnh danh mục trước khi gán vào món. Form thêm món chỉ chọn danh mục có sẵn."
      action={<Button onClick={() => open("new")}>Thêm danh mục</Button>}
    >
      <QueryBoundary query={categories}>
        {(rows) => <DataTable rows={rows} rowKey={(c) => c.id} columns={columns} emptyTitle="Chưa có danh mục nào" />}
      </QueryBoundary>

      <Modal open={!!editing} title={editing === "new" ? "Thêm danh mục" : "Sửa danh mục"} onClose={() => setEditing(null)} footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Hủy</Button><Button loading={save.isPending} onClick={submit}>Lưu</Button></>}>
        <div className="space-y-4">
          {error && <Banner>{error}</Banner>}
          <Field label="Tên danh mục" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ví dụ: Cà phê" />
          <Field label="Thứ tự" inputMode="numeric" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value.replace(/\D/g, "") })} />
        </div>
      </Modal>

      <ConfirmDialog
        open={!!hiding}
        title={`${hiding?.status === "Active" ? "Ẩn" : "Hiện"} danh mục ${hiding?.name ?? ""}?`}
        message={hiding?.status === "Active" ? "Danh mục và các món thuộc danh mục sẽ không hiện trên thực đơn khách." : "Danh mục sẽ hiện lại trên thực đơn."}
        onCancel={() => setHiding(null)}
        onConfirm={() => hiding && status.mutate(hiding)}
      />
      <ConfirmDialog
        open={!!removing}
        danger
        title={`Xóa danh mục ${removing?.name ?? ""}?`}
        message="Danh mục sẽ bị xóa khỏi thương hiệu."
        confirmLabel="Xóa"
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </PageFrame>
  )
}
