import type {
  BrandProfile, BrandSubscription, CancelPolicy, CatalogTopping, CatalogToppingInput, LoyaltySettings,
  MenuCategory, MenuCategoryInput, MerchantSettings, OptionChoice, PayRules, PickupSettings, Product,
  ProductBranchSetting, ProductInput, Topping, Voucher, VoucherEdit, VoucherInput,
} from "../brand"
import { ApiError, http } from "../http"
import { toppingKey, toppingLibrary } from "../../toppingCatalog"
import { indexOptions } from "./optionIndex"
import { tokenStore } from "../tokenStore"
import { bool, itemsOf, num, rec, recs, str, unsupported, type Raw } from "./util"

/** Real backend (reference sections 1, 2, 4, 5, 6, 8). Fields the API does not have are noted in docs/be-integration-gaps.md. */

// ---------- menu (section 2) ----------
const OPTION_KINDS = { size: "Size", sugar: "Sugar", ice: "Ice", topping: "Topping" } as const

function groupOf(p: Raw, kind: string): Raw[] {
  return recs(p.optionGroups).filter((g) => str(g.kind).toLowerCase() === kind.toLowerCase()).flatMap((g) => recs(g.options))
}

export function toProduct(p: Raw, categories: Map<string, string>, publishedBranchIds: string[] = [], branchPrices: Record<string, number> = {}): Product {
  const choice = (o: Raw): OptionChoice => ({ id: str(o.id) || str(o.name), label: str(o.name), priceDelta: num(o.priceDelta) })
  const prices = Object.keys(branchPrices).length
    ? branchPrices
    : Object.fromEntries(recs(p.branchPrices).map((b) => [str(b.branchId), num(b.price)]))
  return {
    id: str(p.id),
    name: str(p.name),
    category: str(p.categoryName) || categories.get(str(p.categoryId)) || "",
    description: str(p.description),
    imageUrl: str(p.imageUrl) || undefined,
    basePrice: num(p.basePrice),
    branchId: str(p.branchId),
    branchPrices: prices,
    publishedBranchIds,
    sizes: groupOf(p, OPTION_KINDS.size).map(choice),
    sugarLevels: groupOf(p, OPTION_KINDS.sugar).map((o) => str(o.name)),
    iceLevels: groupOf(p, OPTION_KINDS.ice).map((o) => str(o.name)),
    toppings: groupOf(p, OPTION_KINDS.topping).map((o): Topping => choice(o)),
    published: bool(p.isActive, true) || publishedBranchIds.length > 0,
    dirty: false,
    soldOutAt: Array.isArray(p.soldOutBranchIds) ? p.soldOutBranchIds.map((b) => str(b)) : [],
  }
}

function toBranchSetting(r: Raw): ProductBranchSetting {
  return {
    branchId: str(r.branchId),
    isPublished: bool(r.isPublished),
    priceOverride: r.priceOverride == null ? null : num(r.priceOverride),
  }
}

function group(name: string, kind: string, selection: "Single" | "Multiple", required: boolean, options: { name: string; priceDelta: number }[]) {
  return { name, kind, selectionType: selection, isRequired: required, options: options.map((o, i) => ({ ...o, isDefault: i === 0 && selection === "Single" })) }
}

async function categoryId(name: string): Promise<string> {
  const list = recs(itemsOf(await http.get<Raw[]>("/menu/categories")))
  const found = list.find((c) => str(c.name).toLowerCase() === name.trim().toLowerCase())
  if (!found) {
    throw new ApiError(422, "Danh mục chưa có. Tạo danh mục trong mục Quản lý danh mục trước khi thêm món.", "category.missing")
  }
  return str(found.id)
}

function toCategory(c: Raw): MenuCategory {
  return {
    id: str(c.id),
    name: str(c.name),
    sortOrder: num(c.sortOrder),
    status: str(c.status) === "Hidden" ? "Hidden" : "Active",
    productCount: num(c.productCount),
  }
}

/** Merge the local topping library with toppings already used on products. */
async function listToppings(): Promise<CatalogTopping[]> {
  const products = await listProducts()
  const byKey = new Map<string, CatalogTopping>()
  for (const p of products) {
    for (const t of p.toppings) {
      const key = toppingKey(t.label)
      if (!key) continue
      const cur = byKey.get(key)
      if (cur) cur.productCount += 1
      else byKey.set(key, { id: `name:${key}`, label: t.label.trim(), priceDelta: t.priceDelta, productCount: 1 })
    }
  }
  for (const lib of toppingLibrary.list()) {
    const key = toppingKey(lib.label)
    const cur = byKey.get(key)
    if (cur) {
      cur.id = lib.id
      cur.label = lib.label
      cur.priceDelta = lib.priceDelta
    } else {
      byKey.set(key, { id: lib.id, label: lib.label, priceDelta: lib.priceDelta, productCount: 0 })
    }
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label, "vi"))
}

async function rewriteToppingOnProducts(fromLabel: string, next: CatalogToppingInput | null): Promise<number> {
  const from = toppingKey(fromLabel)
  const products = await listProducts()
  let touched = 0
  for (const p of products) {
    const has = p.toppings.some((t) => toppingKey(t.label) === from)
    if (!has) continue
    const toppings = next
      ? p.toppings.map((t) => (toppingKey(t.label) === from ? { ...t, label: next.label.trim(), priceDelta: next.priceDelta } : t))
      : p.toppings.filter((t) => toppingKey(t.label) !== from)
    const input: ProductInput = {
      name: p.name, category: p.category, description: p.description, imageUrl: p.imageUrl,
      basePrice: p.basePrice, branchIds: p.publishedBranchIds.length ? p.publishedBranchIds : [p.branchId].filter(Boolean),
      branchPrices: p.branchPrices, sizes: p.sizes,
      sugarLevels: p.sugarLevels, iceLevels: p.iceLevels, toppings,
    }
    await beMenuApi.saveProduct(p.id, input)
    touched += 1
  }
  return touched
}

/** Every product of the brand. The API serves at most 100 per page, so a long menu takes several calls. */
async function allProducts(): Promise<Raw[]> {
  const out: Raw[] = []
  for (let page = 1; ; page++) {
    const r = rec(await http.get<Raw>("/menu/products", { query: { page, pageSize: 100 } }))
    const items = recs(r.items)
    out.push(...items)
    if (items.length === 0 || out.length >= num(r.totalCount)) return out
  }
}

async function listProductBranches(productId: string): Promise<ProductBranchSetting[]> {
  return recs(itemsOf(await http.get<Raw[]>(`/menu/products/${productId}/branches`))).map(toBranchSetting)
}

async function listProducts(): Promise<Product[]> {
  const [products, cats] = await Promise.all([allProducts(), http.get<Raw[]>("/menu/categories")])
  products.forEach(indexOptions)   // the POS sends option ids from this list
  const names = new Map(recs(itemsOf(cats)).map((c) => [str(c.id), str(c.name)]))
  // Branch publication is per product; load in parallel so the editor can pre-check the right shops.
  // Only management may read it: the counter screens (POS, kiosk) use the same list and must not fire one forbidden call per product.
  const role = tokenStore.get()?.user.role
  const counterStaff = role === "Cashier" || role === "Barista"
  const branchRows = counterStaff ? [] : await Promise.all(products.map(async (p) => {
    try { return await listProductBranches(str(p.id)) } catch { return [] as ProductBranchSetting[] }
  }))
  return products.map((p, i) => {
    const settings = branchRows[i] ?? []
    const published = settings.filter((s) => s.isPublished)
    const prices = Object.fromEntries(published.filter((s) => s.priceOverride != null).map((s) => [s.branchId, s.priceOverride!]))
    return toProduct(p, names, published.map((s) => s.branchId), prices)
  })
}

function productBody(catId: string, b: ProductInput) {
  const groups = [
    b.sizes.length ? group("Size", OPTION_KINDS.size, "Single", true, b.sizes.map((s) => ({ name: s.label, priceDelta: s.priceDelta }))) : null,
    b.sugarLevels.length ? group("Đường", OPTION_KINDS.sugar, "Single", false, b.sugarLevels.map((n) => ({ name: n, priceDelta: 0 }))) : null,
    b.iceLevels.length ? group("Đá", OPTION_KINDS.ice, "Single", false, b.iceLevels.map((n) => ({ name: n, priceDelta: 0 }))) : null,
    b.toppings.length ? group("Topping", OPTION_KINDS.topping, "Multiple", false, b.toppings.map((t) => ({ name: t.label, priceDelta: t.priceDelta }))) : null,
  ].filter((g) => g !== null)
  return { categoryId: catId, name: b.name, description: b.description, imageUrl: b.imageUrl ?? null, basePrice: b.basePrice, tags: [], optionGroups: groups }
}

export const beMenuApi = {
  products: listProducts,
  removeProduct: (id: string) => http.delete<void>(`/menu/products/${id}`),
  async saveProduct(id: string | null, body: ProductInput): Promise<Product> {
    if (!body.branchIds.length) {
      throw new ApiError(422, "Chọn ít nhất một chi nhánh để bán món này.", "product.no_branch")
    }
    const payload = productBody(await categoryId(body.category), body)
    const saved = rec(id ? await http.put<Raw>(`/menu/products/${id}`, payload) : await http.post<Raw>("/menu/products", payload))
    const productId = str(saved.id) || (id ?? "")
    // Publish only the branches the brand admin ticked; unpublish the ones they cleared.
    const settings = await listProductBranches(productId)
    const wanted = new Set(body.branchIds)
    const touched = new Set([...wanted, ...settings.map((s) => s.branchId)])
    await Promise.all([...touched].map((branchId) => {
      const publish = wanted.has(branchId)
      const price = publish ? (body.branchPrices[branchId] ?? null) : null
      const current = settings.find((s) => s.branchId === branchId)
      if (current && current.isPublished === publish && (current.priceOverride ?? null) === price) return null
      return http.put<Raw>(`/menu/products/${productId}/branches/${branchId}`, { isPublished: publish, priceOverride: price })
    }))
    // Keep chosen toppings in the shared library so the next product can pick them without retyping.
    for (const t of body.toppings) {
      if (!t.label.trim()) continue
      const existing = toppingLibrary.findByLabel(t.label)
      toppingLibrary.save({ id: existing?.id ?? crypto.randomUUID(), label: t.label.trim(), priceDelta: t.priceDelta })
    }
    return {
      ...toProduct(saved, new Map([[str(saved.categoryId), body.category]]), body.branchIds, body.branchPrices),
      id: productId,
    }
  },
  productBranches: listProductBranches,
  async publish(branchIds: string[]): Promise<{ published: number }> {
    const products = await listProducts()
    const res = rec(await http.post<Raw>("/menu/publications", { branchIds, productIds: products.map((p) => p.id), publish: true }))
    return { published: num(res.changed, products.length) }
  },
  async setAvailability(productId: string, branchId: string, available: boolean): Promise<Product> {
    await http.patch<Raw>(`/menu/branches/${branchId}/products/${productId}/availability`, { isAvailable: available })
    const found = (await listProducts()).find((p) => p.id === productId)
    return found ?? unsupported("đọc lại món sau khi đổi tình trạng")
  },

  categories: async (): Promise<MenuCategory[]> =>
    recs(itemsOf(await http.get<Raw[]>("/menu/categories"))).map(toCategory).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi")),
  async saveCategory(id: string | null, body: MenuCategoryInput): Promise<MenuCategory> {
    const payload = { name: body.name.trim(), sortOrder: body.sortOrder }
    const raw = id ? await http.put<Raw>(`/menu/categories/${id}`, payload) : await http.post<Raw>("/menu/categories", payload)
    return toCategory(rec(raw))
  },
  async setCategoryStatus(id: string, status: MenuCategory["status"]): Promise<MenuCategory> {
    return toCategory(rec(await http.patch<Raw>(`/menu/categories/${id}/status`, { status })))
  },
  removeCategory: (id: string) => http.delete<void>(`/menu/categories/${id}`),

  toppings: listToppings,
  async saveTopping(id: string | null, body: CatalogToppingInput): Promise<CatalogTopping> {
    const label = body.label.trim()
    if (label.length < 2) throw new ApiError(422, "Tên món thêm cần ít nhất 2 ký tự.", "topping.name")
    if (!(body.priceDelta >= 0)) throw new ApiError(422, "Giá món thêm không được âm.", "topping.price")
    const all = await listToppings()
    const dup = all.find((t) => toppingKey(t.label) === toppingKey(label) && t.id !== id)
    if (dup) throw new ApiError(409, `Topping "${label}" đã có trong danh mục.`, "topping.duplicate")
    const current = id ? all.find((t) => t.id === id) : null
    const libId = current && !current.id.startsWith("name:") ? current.id : crypto.randomUUID()
    if (current && toppingKey(current.label) !== toppingKey(label)) {
      await rewriteToppingOnProducts(current.label, { label, priceDelta: body.priceDelta })
    } else if (current && current.priceDelta !== body.priceDelta) {
      await rewriteToppingOnProducts(current.label, { label, priceDelta: body.priceDelta })
    }
    toppingLibrary.save({ id: libId, label, priceDelta: body.priceDelta })
    const next = (await listToppings()).find((t) => t.id === libId || toppingKey(t.label) === toppingKey(label))
    return next ?? { id: libId, label, priceDelta: body.priceDelta, productCount: current?.productCount ?? 0 }
  },
  async removeTopping(id: string): Promise<void> {
    const all = await listToppings()
    const row = all.find((t) => t.id === id)
    if (!row) return
    if (row.productCount > 0) await rewriteToppingOnProducts(row.label, null)
    toppingLibrary.remove(row.id.startsWith("name:") ? (toppingLibrary.findByLabel(row.label)?.id ?? row.id) : row.id)
    if (row.id.startsWith("name:")) {
      const lib = toppingLibrary.findByLabel(row.label)
      if (lib) toppingLibrary.remove(lib.id)
    }
  },
}

// ---------- pickup slots (section 5) ----------
function toPickup(r: Raw): PickupSettings {
  return { slotMinutes: num(r.slotMinutes, 15), capacityPerSlot: num(r.capacityPerSlot, 10), cutoffMinutes: num(r.cutoffMinutes, 15), lockMinutes: 0 }
}
const pickupBody = (branchId: string | null, v: PickupSettings) => ({ branchId, slotMinutes: v.slotMinutes, capacityPerSlot: v.capacityPerSlot, cutoffMinutes: v.cutoffMinutes, advanceDays: 1 })

export const bePickupApi = {
  pickupDefault: async () => toPickup(rec(await http.get<Raw>("/orders/pickup-slots/effective"))),
  savePickupDefault: async (v: PickupSettings) => { await http.put<Raw>("/orders/pickup-slots", pickupBody(null, v)); return v },
  async branchPickup(branchId: string) {
    const [eff, rows] = await Promise.all([
      http.get<Raw>("/orders/pickup-slots/effective", { query: { branchId } }).then(rec),
      http.get<Raw[]>("/orders/pickup-slots").then((l) => recs(itemsOf(l))),
    ])
    // "/effective" without a branch answers for the caller's own branch when a manager asks, so the brand default is the row without a branch.
    const brandRow = rows.find((s) => !str(s.branchId))
    const brandDefault = brandRow ? toPickup(brandRow) : toPickup({})
    return { inherited: str(eff.source) !== "Branch", values: toPickup(eff), defaults: brandDefault }
  },
  async saveBranchPickup(branchId: string, v: PickupSettings | null) {
    if (v) await http.put<Raw>("/orders/pickup-slots", pickupBody(branchId, v))
    else {
      const mine = recs(itemsOf(await http.get<Raw[]>("/orders/pickup-slots"))).find((s) => str(s.branchId) === branchId)
      if (mine) await http.delete<void>(`/orders/pickup-slots/${str(mine.id)}`)
    }
    return bePickupApi.branchPickup(branchId)
  },
}

// ---------- loyalty rules (section 4) ----------
const loyaltyRaw = async () => rec(await http.get<Raw>("/customers/loyalty/rules"))
export const beLoyaltySettingsApi = {
  async loyalty(): Promise<LoyaltySettings> {
    const r = await loyaltyRaw()
    const min = num(r.minPointsToRedeem, 1)
    return { earnPer10k: Math.round(10000 / Math.max(1, num(r.amountPerPoint, 10000))), redeemPoints: min, voucherValue: num(r.redeemValuePerPoint) * min, expiryMonths: 3 }
  },
  async saveLoyalty(v: LoyaltySettings): Promise<LoyaltySettings> {
    const r = await loyaltyRaw()
    await http.put<Raw>("/customers/loyalty/rules", {
      isActive: true, amountPerPoint: Math.round(10000 / Math.max(1, v.earnPer10k)), redeemValuePerPoint: Math.round(v.voucherValue / Math.max(1, v.redeemPoints)),
      minPointsToRedeem: v.redeemPoints, silverThreshold: num(r.silverThreshold, 100), goldThreshold: num(r.goldThreshold, 500),
    })
    return v
  },
}

// ---------- refund policy, pay rules, merchant (sections 6, 8) ----------
const policyRaw = async () => rec(await http.get<Raw>("/payments/policies/cancellation"))
export const bePolicyApi = {
  async cancelPolicy(): Promise<CancelPolicy> {
    const r = await policyRaw()
    return { freeCancelBeforeMinutes: num(r.noShowAfterMinutes, 30), refundPercentAfterLock: num(r.noShowRefundPercent), autoRefund: bool(r.autoApproveWithinPolicy, true), exceptionNeedsApproval: str(r.exceptionApprover, "BranchManager") !== "None" }
  },
  async saveCancelPolicy(v: CancelPolicy): Promise<CancelPolicy> {
    const r = await policyRaw()
    await http.put<Raw>("/payments/policies/cancellation", {
      cancelRefundPercent: num(r.cancelRefundPercent, 100), noShowAfterMinutes: v.freeCancelBeforeMinutes, noShowRefundPercent: v.refundPercentAfterLock,
      unpaidOrderTimeoutMinutes: num(r.unpaidOrderTimeoutMinutes, 15), autoApproveWithinPolicy: v.autoRefund, exceptionApprover: r.exceptionApprover ?? "BranchManager",
    })
    return v
  },
  async payRules(): Promise<PayRules> {
    const r = rec(await http.get<Raw>("/workforce/pay-rules"))
    const part = num(r.partTimeHourRate)
    return {
      fullTimeDailyRate: num(r.fullTimeDayRate), partTimeHourlyRate: part, replacementMultiplier: part ? Math.round((num(r.replacementHourRate) / part) * 100) / 100 : 1, lateDeductPerHour: 0,
      overtimeMultiplier: num(r.overtimeMultiplier, 1.5), standardWorkingDays: num(r.standardWorkingDays, 26), sundayOvertimeMultiplier: num(r.sundayOvertimeMultiplier, 2),
      insuranceEnabled: r.insuranceEnabled === undefined ? true : bool(r.insuranceEnabled), insuranceRatePercent: Math.round(num(r.insuranceRate, 0.105) * 10000) / 100,
      fullTimeAllowance: num(r.fullTimeAllowance), allowanceProrated: bool(r.allowanceProrated), replacementHourlyRate: num(r.replacementHourRate),
    }
  },
  async savePayRules(v: PayRules): Promise<PayRules> {
    const r = rec(await http.get<Raw>("/workforce/pay-rules"))
    await http.put<Raw>("/workforce/pay-rules", {
      fullTimeDayRate: v.fullTimeDailyRate, partTimeHourRate: v.partTimeHourlyRate, replacementHourRate: v.replacementHourlyRate ?? Math.round(v.partTimeHourlyRate * v.replacementMultiplier),
      overtimeAfterHours: num(r.overtimeAfterHours, 8), overtimeMultiplier: v.overtimeMultiplier ?? num(r.overtimeMultiplier, 1.5),
      standardWorkingDays: v.standardWorkingDays ?? num(r.standardWorkingDays, 26), sundayOvertimeMultiplier: v.sundayOvertimeMultiplier ?? num(r.sundayOvertimeMultiplier, 2),
      insuranceEnabled: v.insuranceEnabled ?? true, insuranceRate: v.insuranceRatePercent === undefined ? num(r.insuranceRate, 0.105) : Math.round(v.insuranceRatePercent * 100) / 10000,
      fullTimeAllowance: v.fullTimeAllowance ?? num(r.fullTimeAllowance), allowanceProrated: v.allowanceProrated ?? false,
    })
    return v
  },
  async merchant(): Promise<MerchantSettings> {
    const s = recs(itemsOf(await http.get<Raw[]>("/payments/merchant-settings")))[0] ?? {}
    return { merchantName: str(s.accountName), merchantId: str(s.merchantCode), bankCode: str(s.bankCode), accountNumber: "", acceptCash: true, acceptQr: bool(s.isEnabled) }
  },
  async saveMerchant(v: MerchantSettings): Promise<MerchantSettings> {
    await http.put<Raw>("/payments/merchant-settings", { branchId: null, providerCode: "VietQR", isEnabled: v.acceptQr, accountName: v.merchantName, merchantCode: v.merchantId || null, bankCode: v.bankCode?.trim() || null, accountNumber: v.accountNumber?.trim() || null })
    return v
  },
}

// ---------- vouchers (section 4) ----------
const toVoucher = (v: Raw): Voucher => ({
  id: str(v.id), code: str(v.code), kind: str(v.discountType) === "Percentage" ? "percent" : "amount", value: num(v.value), minOrder: num(v.minOrderAmount),
  expiresAt: str(v.expiresAtUtc) || str(v.expiresAt), maxUses: 1, used: str(v.status) === "Redeemed" ? 1 : 0, active: str(v.status, "Active") === "Active",
  hunt: v.requiredOrders == null ? undefined : { orders: num(v.requiredOrders), perOrder: num(v.requiredOrderAmount), from: str(v.countOrdersFromUtc), claimed: num(v.claimedCount) },
  issuedTo: str(v.issuedToName) || undefined,
  branchId: str(v.branchId) || null,
})
export const beVoucherApi = {
  vouchers: async () => recs(itemsOf(await http.get<Raw[]>("/customers/vouchers"))).map(toVoucher),
  createVoucher: async (v: VoucherInput) =>
    toVoucher(rec(await http.post<Raw>("/customers/vouchers", {
      branchId: null, code: v.code || null, type: "Voucher", discountType: v.kind === "percent" ? "Percentage" : "FixedAmount", value: v.value, minOrderAmount: v.minOrder, expiresAt: v.expiresAt,
      requiredOrders: v.hunt?.orders ?? null, requiredOrderAmount: v.hunt ? v.hunt.perOrder : null, countOrdersFrom: v.hunt?.from || null,
    }))),
  /** For good. A code already used on an order is refused (409): it stays for the records. */
  deleteVoucher: (id: string) => http.delete<void>(`/customers/vouchers/${id}`),
  async setVoucherActive(id: string, active: boolean): Promise<Voucher> {
    if (active) return toVoucher(rec(await http.post<Raw>(`/customers/vouchers/${id}/reactivate`, {})))
    await http.post<Raw>(`/customers/vouchers/${id}/revoke`, { reason: "Tắt trên trang Khuyến mãi" })
    return toVoucher({ ...rec(await http.get<Raw>(`/customers/vouchers/${id}`)) })
  },
  /** Expiry, discount, minimum order, and for a hunt voucher the orders it needs. */
  updateVoucher: async (id: string, v: VoucherEdit) =>
    toVoucher(rec(await http.put<Raw>(`/customers/vouchers/${id}`, {
      discountType: v.kind === "percent" ? "Percentage" : "FixedAmount", value: v.value, minOrderAmount: v.minOrder, expiresAt: v.expiresAt,
      requiredOrders: v.huntOrders ?? null, requiredOrderAmount: v.huntOrders == null ? null : v.huntPerOrder ?? 0,
    }))),
  /** One branch, or every branch of the brand (null). */
  setVoucherBranch: async (id: string, branchId: string | null) => toVoucher(rec(await http.put<Raw>(`/customers/vouchers/${id}/branch`, { branchId }))),
  vouchersAllBranches: async () => ({ changed: num(rec(await http.post<Raw>("/customers/vouchers/all-branches", {})).changed) }),
}

// ---------- subscription (section 1) ----------
export const beSubscriptionApi = {
  async subscription(): Promise<BrandSubscription> {
    const r = rec(await http.get<Raw>("/identity/subscription"))
    return { ...toBrandSubscription(rec(r.subscription)), canRenew: bool(r.canRenew), renewableFromUtc: str(r.renewableFromUtc) || null, amountToPay: num(r.amountToPay) }
  },
  async renew(): Promise<BrandSubscription> {
    const r = rec(await http.post<Raw>("/identity/subscription/renew", {}))
    const after = rec(r.subscription)   // the renewal answers with the same shape as GET
    return { ...toBrandSubscription(rec(after.subscription)), canRenew: bool(after.canRenew), renewableFromUtc: str(after.renewableFromUtc) || null, amountToPay: num(after.amountToPay) }
  },
}
function toBrandSubscription(s: Raw): BrandSubscription {
  const health = str(s.health)
  return {
    planName: str(s.planName), monthlyFee: num(s.fee), maxBranches: num(s.maxBranches), maxUsers: num(s.maxStaffAccounts), maxTablesPerBranch: num(s.maxTablesPerBranch),
    usedBranches: num(s.activeBranches), usedUsers: num(s.staffAccounts), renewsAtUtc: str(s.periodEndUtc),
    status: str(s.status) === "Suspended" ? "Suspended" : health === "Overdue" || health === "GracePeriod" ? "PastDue" : "Active",
  }
}

// ---------- profile ----------
const toProfile = (p: Raw): BrandProfile => ({ name: str(p.name), slug: str(p.code), logoUrl: str(p.logoUrl) || undefined, brandColor: str(p.primaryColor) || undefined, description: str(p.description) || undefined })

export const beProfileApi = {
  profile: async (): Promise<BrandProfile> => toProfile(rec(await http.get<Raw>("/identity/brand/profile"))),
  saveProfile: async (v: { logoUrl?: string; brandColor?: string; description?: string; name?: string }): Promise<BrandProfile> =>
    toProfile(rec(await http.put<Raw>("/identity/brand/profile", { description: v.description ?? null, logoUrl: v.logoUrl ?? null, primaryColor: v.brandColor ?? null, secondaryColor: null, name: v.name ?? null }))),
}
