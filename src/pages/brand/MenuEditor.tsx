import { useState } from "react"
import { shrinkImage } from "../../lib/shrinkImage"
import { ProductImage } from "../../components/OrderComposer"
import { Banner, Button, Check, Field, Modal, Select } from "../../components/ui"
import type { BranchDto } from "../../lib/api/identity"
import type { CatalogTopping, MenuCategory, OptionChoice, Product, ProductInput, Topping } from "../../lib/api/brand"

const digits = (s: string) => s.replace(/\D/g, "")
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean)
const money = (n: number) => `${Math.max(0, Math.round(n)).toLocaleString("vi-VN")}₫`

type SizeRow = { label: string; extra: string }

/**
 * Giá niêm yết = giá cỡ mặc định (priceDelta 0). Cỡ khác chỉ lưu phần cộng thêm.
 * Nếu món cũ để mọi cỡ cao hơn giá gốc, dồn phần chênh nhỏ nhất vào giá niêm yết và giá riêng
 * để số tiền khách trả không đổi, và cỡ rẻ nhất đúng bằng giá niêm yết.
 */
function seedPricing(product: Product | null): { price: string; sizes: SizeRow[]; branchPrices: Record<string, string> } {
  const raw = product?.sizes?.length ? product.sizes : [{ id: "s", label: "S", priceDelta: 0 }]
  const minDelta = Math.min(...raw.map((s) => s.priceDelta))
  const shift = product && Number.isFinite(minDelta) && minDelta > 0 ? minDelta : 0
  const rows: SizeRow[] = raw.map((s) => ({
    label: s.label,
    extra: String(Math.max(0, s.priceDelta - shift) || ""),
  }))
  const baseAt = rows.findIndex((s) => !Number(s.extra))
  const ordered = baseAt > 0 ? [rows[baseAt]!, ...rows.filter((_, i) => i !== baseAt)] : rows
  if (ordered[0]) ordered[0] = { ...ordered[0], extra: "" }
  return {
    price: product ? String((product.basePrice || 0) + shift) : "",
    sizes: ordered,
    branchPrices: Object.fromEntries(Object.entries(product?.branchPrices ?? {}).map(([k, v]) => [k, String(v + shift)])),
  }
}

/** Create / edit a product: pick existing category & toppings (managed elsewhere), sizes, and per-branch prices (UC-14). */
export function MenuEditor({ product, branches, saving, serverError, onSave, onClose, categories = [], toppingsCatalog = [], onManageCategories, onManageToppings }: {
  product: Product | null
  /** Active categories from Quản lý danh mục — select only, no inline create. */
  categories?: MenuCategory[]
  /** Shared topping catalog — select only, no free-text create. */
  toppingsCatalog?: CatalogTopping[]
  branches: BranchDto[]
  saving: boolean
  serverError: string | null
  onSave: (input: ProductInput) => void
  onClose: () => void
  onManageCategories?: () => void
  onManageToppings?: () => void
}) {
  const activeCats = categories.filter((c) => c.status === "Active")
  const catNames = [...new Set([
    ...(product?.category ? [product.category] : []),
    ...activeCats.map((c) => c.name),
  ].filter(Boolean))]
  const [name, setName] = useState(product?.name ?? "")
  const [category, setCategory] = useState(product?.category || catNames[0] || "")
  const [description, setDescription] = useState(product?.description ?? "")
  const [imageUrl, setImageUrl] = useState(product?.imageUrl ?? "")
  const [showImageUrl, setShowImageUrl] = useState(false)
  const seeded = seedPricing(product)
  const [price, setPrice] = useState(seeded.price)
  const [sizes, setSizes] = useState<SizeRow[]>(seeded.sizes)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  async function pickPhoto(file: File | undefined) {
    if (!file) return
    setPhotoError(null)
    setPhotoBusy(true)
    try { setImageUrl(await shrinkImage(file)) } catch (e) { setPhotoError(e instanceof Error ? e.message : "Không đọc được ảnh") } finally { setPhotoBusy(false) }
  }
  const [sugar, setSugar] = useState((product?.sugarLevels ?? ["0%", "50%", "100%"]).join(", "))
  const [ice, setIce] = useState((product?.iceLevels ?? ["Ít đá", "Vừa", "Nhiều đá"]).join(", "))
  const initialSelected = new Set((product?.toppings ?? []).map((t) => t.label.trim().toLowerCase()))
  const [selectedToppings, setSelectedToppings] = useState<Set<string>>(() => new Set(initialSelected))
  /** New drink: all active branches checked. Edit: only branches already selling it. */
  const [selectedBranches, setSelectedBranches] = useState<Set<string>>(() => {
    if (product?.publishedBranchIds?.length) return new Set(product.publishedBranchIds)
    if (product) return new Set(Object.keys(product.branchPrices).length ? Object.keys(product.branchPrices) : branches.map((b) => b.id))
    return new Set(branches.map((b) => b.id))
  })
  const [branchPrices, setBranchPrices] = useState<Record<string, string>>(seeded.branchPrices)
  const [error, setError] = useState<string | null>(null)

  function toggleTopping(label: string) {
    const key = label.trim().toLowerCase()
    setSelectedToppings((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleBranch(id: string) {
    setSelectedBranches((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
        setBranchPrices((prices) => {
          const { [id]: _, ...rest } = prices
          return rest
        })
      } else next.add(id)
      return next
    })
  }

  function submit() {
    const base = Number(price)
    if (!name.trim()) return setError("Nhập tên món")
    if (!(base > 0)) return setError("Giá niêm yết phải lớn hơn 0")
    if (!category.trim()) return setError("Chọn danh mục. Nếu chưa có, tạo trong Quản lý danh mục.")
    if (selectedBranches.size === 0) return setError("Chọn ít nhất một chi nhánh để bán món này.")
    for (const id of selectedBranches) {
      const v = branchPrices[id]
      if (v !== undefined && v !== "" && !(Number(v) > 0)) return setError(`Giá riêng tại ${branches.find((b) => b.id === id)?.name ?? "chi nhánh"} phải lớn hơn 0`)
    }
    if (sizes.some((s) => !s.label.trim())) return setError("Mỗi kích cỡ cần có tên")
    const extras = sizes.map((s, i) => (i === 0 ? 0 : Number(s.extra || "0")))
    if (extras.some((n) => !Number.isFinite(n) || n < 0)) return setError("Số tiền cộng thêm của mỗi cỡ phải từ 0 trở lên")
    const sizeChoices: OptionChoice[] = sizes.map((s, i) => ({ id: `sz${i}`, label: s.label.trim(), priceDelta: extras[i]! }))
    const toppingList: Topping[] = toppingsCatalog
      .filter((t) => selectedToppings.has(t.label.trim().toLowerCase()))
      .map((t, i) => ({ id: t.id || `tp${i}`, label: t.label, priceDelta: t.priceDelta }))
    // Keep toppings that were on the product but missing from catalog (edge case) if still selected by label.
    for (const t of product?.toppings ?? []) {
      const key = t.label.trim().toLowerCase()
      if (selectedToppings.has(key) && !toppingList.some((x) => x.label.trim().toLowerCase() === key)) {
        toppingList.push(t)
      }
    }
    const branchIds = [...selectedBranches]
    setError(null)
    onSave({
      name: name.trim(), category: category.trim(), description, imageUrl: imageUrl.trim() || undefined, basePrice: base,
      branchIds,
      branchPrices: Object.fromEntries(
        branchIds
          .filter((id) => branchPrices[id] !== undefined && branchPrices[id] !== "")
          .map((id) => [id, Number(branchPrices[id])]),
      ),
      sizes: sizeChoices, sugarLevels: list(sugar), iceLevels: list(ice), toppings: toppingList,
    })
  }

  return (
    <Modal open title={product ? "Sửa món" : "Thêm món"} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button loading={saving} onClick={submit}>Lưu</Button></>}>
      <div className="space-y-4">
        {(error || serverError) && <Banner>{error ?? serverError}</Banner>}
        <Field label="Tên món" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <div className="block text-sm font-medium text-text-primary">
            {catNames.length === 0 ? (
              <>
                <span className="mb-1.5 block">Danh mục</span>
                <span className="block rounded-[10px] border border-border bg-bg-base px-3 py-3 text-sm font-normal text-text-secondary">
                  Chưa có danh mục.{" "}
                  {onManageCategories
                    ? <button type="button" onClick={onManageCategories} className="text-clay underline">Tạo danh mục</button>
                    : "Tạo trong Quản lý danh mục."}
                </span>
              </>
            ) : (
              <Select
                label="Danh mục"
                value={category}
                onChange={setCategory}
                options={catNames.map((c) => ({ value: c, label: c }))}
              />
            )}
            {onManageCategories && catNames.length > 0 && (
              <button type="button" onClick={onManageCategories} className="mt-1 text-xs font-normal text-clay hover:underline">Quản lý danh mục</button>
            )}
          </div>
          <Field label="Giá niêm yết (₫)" inputMode="numeric" value={price} onChange={(e) => setPrice(digits(e.target.value))} />
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-text-primary">Ảnh món</span>
          <div className="flex items-center gap-3">
            <ProductImage src={imageUrl || undefined} name={name || "Món"} className="h-20 w-20" />
            <div className="flex flex-col gap-2">
              <label className="inline-flex cursor-pointer items-center rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-text-primary hover:border-clay">
                {photoBusy ? "Đang xử lý ảnh…" : imageUrl ? "Đổi ảnh" : "Tải ảnh lên"}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = "" }} />
              </label>
              {imageUrl && <button type="button" onClick={() => setImageUrl("")} className="text-left text-xs text-state-danger hover:underline">Xóa ảnh</button>}
            </div>
          </div>
          {photoError ? <p className="mt-1 text-xs text-state-danger">{photoError}</p> : <p className="mt-1 text-xs text-text-secondary">JPG, PNG hoặc WebP. Ảnh được thu nhỏ tự động. Khách thấy ảnh này trên thực đơn QR, mang đi và máy bán hàng.</p>}
          {/* Toggle thay cho <details>: Chrome đóng nội dung <details> bằng content-visibility nên ô nhập
              vẫn chiếm chỗ trong flow và đè lên nhãn "Mô tả" bên dưới. */}
          <div className="mt-2 text-xs text-text-secondary">
            <button type="button" onClick={() => setShowImageUrl((v) => !v)} aria-expanded={showImageUrl} className="cursor-pointer text-left hover:underline">
              {showImageUrl ? "− Ẩn đường dẫn ảnh" : "+ Hoặc dán đường dẫn ảnh"}
            </button>
            {showImageUrl && (
              <input aria-label="Đường dẫn ảnh" value={imageUrl.startsWith("data:") ? "" : imageUrl} placeholder="https://..." onChange={(e) => setImageUrl(e.target.value)} className="mt-1.5 w-full rounded-[10px] border border-border px-3 py-2 text-sm" />
            )}
          </div>
        </div>
        <Field label="Mô tả" value={description} onChange={(e) => setDescription(e.target.value)} />

        <fieldset>
          <legend className="mb-1 text-sm font-medium text-text-primary">Kích cỡ</legend>
          <p className="mb-2 text-xs text-text-secondary">Cỡ đầu tiên bán đúng giá niêm yết. Cỡ lớn hơn chỉ nhập số tiền cộng thêm — giá riêng từng chi nhánh vẫn cộng đúng số này.</p>
          {sizes.map((s, i) => {
            const extra = i === 0 ? 0 : Number(s.extra || "0")
            const listed = Number(price || "0")
            const total = listed > 0 ? listed + extra : null
            return (
              <div key={i} className="mb-2 grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2">
                <input aria-label="Tên kích cỡ" value={s.label} onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className="aicos-control min-h-11 w-full px-3 py-2 text-sm" />
                {i === 0 ? (
                  <span className="flex min-h-11 items-center rounded-[12px] border border-border bg-bg-warm/70 px-3 text-sm text-text-secondary">
                    Bằng giá niêm yết{total != null && total > 0 ? ` · ${money(total)}` : ""}
                  </span>
                ) : (
                  <span className="flex min-h-11 items-center gap-2">
                    <span className="text-sm text-text-secondary">+</span>
                    <input
                      aria-label={`Cộng thêm cỡ ${s.label || i + 1}`}
                      inputMode="numeric"
                      value={s.extra}
                      placeholder="0"
                      onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, extra: digits(e.target.value) } : x)))}
                      className="aicos-control min-h-11 w-28 px-3 py-2 text-sm"
                    />
                    <span className="text-xs text-text-secondary">{total != null && total > 0 ? `= ${money(total)}` : "₫"}</span>
                  </span>
                )}
                {sizes.length > 1 && (
                  <button
                    type="button"
                    aria-label="Xóa kích cỡ"
                    onClick={() => setSizes((rows) => {
                      const next = rows.filter((_, j) => j !== i)
                      if (next[0]) next[0] = { ...next[0], extra: "" }
                      return next
                    })}
                    className="px-2 text-state-danger"
                  >
                    ✕
                  </button>
                )}
              </div>
            )
          })}
          <button type="button" onClick={() => setSizes([...sizes, { label: "", extra: "" }])} className="text-sm text-clay hover:underline">+ Thêm kích cỡ</button>
        </fieldset>

        <Field label="Mức đường (cách nhau bằng dấu phẩy)" value={sugar} onChange={(e) => setSugar(e.target.value)} />
        <Field label="Mức đá (cách nhau bằng dấu phẩy)" value={ice} onChange={(e) => setIce(e.target.value)} />

        <fieldset>
          <legend className="mb-1 text-sm font-medium text-text-primary">Món thêm</legend>
          <p className="mb-2 text-xs text-text-secondary">Chọn topping có sẵn. Khách chọn thêm khi gọi món; giá topping cộng vào giá ly.</p>
          {toppingsCatalog.length === 0 ? (
            <p className="text-sm text-text-secondary">
              Chưa có topping.{" "}
              {onManageToppings
                ? <button type="button" onClick={onManageToppings} className="text-clay underline">Tạo món thêm</button>
                : "Tạo trong Quản lý topping."}
            </p>
          ) : (
            <ul className="space-y-2">
              {toppingsCatalog.map((t) => {
                const key = t.label.trim().toLowerCase()
                const checked = selectedToppings.has(key)
                return (
                  <li key={t.id}>
                    <Check checked={checked} onChange={() => toggleTopping(t.label)} trailing={`+${t.priceDelta.toLocaleString("vi-VN")}₫`}>
                      {t.label}
                    </Check>
                  </li>
                )
              })}
            </ul>
          )}
          {onManageToppings && toppingsCatalog.length > 0 && (
            <button type="button" onClick={onManageToppings} className="mt-2 text-sm text-clay hover:underline">Quản lý món thêm</button>
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-sm font-medium text-text-primary">Chi nhánh bán món</legend>
          <p className="mb-2 text-xs text-text-secondary">Giá riêng thay giá niêm yết của cỡ mặc định tại chi nhánh đó. Để trống thì dùng giá niêm yết. Các cỡ khác vẫn cộng thêm như trên.</p>
          {branches.length === 0 ? (
            <p className="text-sm text-text-secondary">Chưa có chi nhánh nào.</p>
          ) : (
            <>
              <Check
                className="mb-2"
                checked={selectedBranches.size === branches.length && branches.length > 0}
                onChange={(on) => {
                  if (on) setSelectedBranches(new Set(branches.map((b) => b.id)))
                  else { setSelectedBranches(new Set()); setBranchPrices({}) }
                }}
              >
                Tất cả chi nhánh ({branches.length})
              </Check>
              <ul className="space-y-2">
                {branches.map((b) => {
                  const on = selectedBranches.has(b.id)
                  return (
                    <li key={b.id} className="flex flex-wrap items-center gap-2">
                      <Check className="min-w-[8rem] flex-1" checked={on} onChange={() => toggleBranch(b.id)}>
                        {b.name}
                      </Check>
                      {on && (
                        <span className="flex flex-col items-end gap-0.5">
                          <input
                            aria-label={`Giá niêm yết riêng tại ${b.name}`}
                            inputMode="numeric"
                            value={branchPrices[b.id] ?? ""}
                            placeholder="Giá niêm yết riêng"
                            onChange={(e) => setBranchPrices({ ...branchPrices, [b.id]: digits(e.target.value) })}
                            className="aicos-control min-h-11 w-40 px-3 py-2 text-sm"
                          />
                          {branchPrices[b.id] && Number(branchPrices[b.id]) > 0 && (
                            <span className="text-[11px] text-text-secondary">
                              {sizes.map((s, i) => `${s.label || "Cỡ"} ${money(Number(branchPrices[b.id]) + (i === 0 ? 0 : Number(s.extra || "0")))}`).join(" · ")}
                            </span>
                          )}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </fieldset>
      </div>
    </Modal>
  )
}
