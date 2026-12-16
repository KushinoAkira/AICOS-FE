import { env } from "../../config/env"
import { beLoyaltySettingsApi, beMenuApi, bePickupApi, bePolicyApi, beProfileApi, beSubscriptionApi, beVoucherApi } from "./be/brand"
import { http } from "./http"

// ---------- menu (UC-14, UC-15, UC-24) ----------
export interface OptionChoice { id: string; label: string; priceDelta: number }
export interface Topping extends OptionChoice {
  /** Only selectable when this option choice is selected (BR-14), e.g. "tran-chau" needs a cold drink. */
  requiresChoiceId?: string
}
export interface Product {
  id: string
  /** Catalog owner — each branch has its own menu. */
  branchId: string
  name: string
  category: string
  description: string
  imageUrl?: string
  basePrice: number
  /** Per-branch price overrides (only for branches that sell this product). */
  branchPrices: Record<string, number>
  /** Branches where this product is published / sold. Empty = not on any branch menu yet. */
  publishedBranchIds: string[]
  sizes: OptionChoice[]
  sugarLevels: string[]
  iceLevels: string[]
  toppings: Topping[]
  published: boolean
  /** Changed after the last publish. */
  dirty: boolean
  /** When includes this product's branchId, the item is sold out there. */
  soldOutAt: string[]
}
/** Save body: `branchIds` chooses which branches sell the drink; `branchPrices` are optional overrides for those branches. */
export type ProductInput = Omit<Product, "id" | "published" | "dirty" | "soldOutAt" | "branchId" | "publishedBranchIds"> & {
  branchIds: string[]
}

export interface ProductBranchSetting {
  branchId: string
  isPublished: boolean
  priceOverride: number | null
}

/** Brand-wide category (UC-14); create/edit/delete on the Categories page, not inline on a product. */
export interface MenuCategory {
  id: string
  name: string
  sortOrder: number
  status: "Active" | "Hidden"
  productCount: number
}
export type MenuCategoryInput = { name: string; sortOrder: number }

/**
 * Shared topping catalog for the brand. Backend stores toppings on each product; the FE keeps a library
 * (local) and merges names already used on the menu so the product form only picks, never types new ones.
 */
export interface CatalogTopping {
  id: string
  label: string
  priceDelta: number
  productCount: number
}
export type CatalogToppingInput = { label: string; priceDelta: number }

// ---------- settings ----------
export interface PickupSettings { slotMinutes: number; capacityPerSlot: number; cutoffMinutes: number; lockMinutes: number }
export interface BranchPickup { inherited: boolean; values: PickupSettings; defaults: PickupSettings }
export interface LoyaltySettings { earnPer10k: number; redeemPoints: number; voucherValue: number; expiryMonths: number }
export interface CancelPolicy { freeCancelBeforeMinutes: number; refundPercentAfterLock: number; autoRefund: boolean; exceptionNeedsApproval: boolean }
export interface PayRules {
  fullTimeDailyRate: number; partTimeHourlyRate: number; replacementMultiplier: number; lateDeductPerHour: number
  /** Overtime on a normal day, beyond the daily threshold (1.5 = 150%). */
  overtimeMultiplier?: number
  /** The working days of a month a full-time base salary is divided by. */
  standardWorkingDays?: number
  /** Overtime on a Sunday (2 = 200%). Public holidays are not told apart: there is no holiday calendar yet. */
  sundayOvertimeMultiplier?: number
  insuranceEnabled?: boolean
  /** Insurance share deducted from a full-time base salary, in percent (10.5). */
  insuranceRatePercent?: number
  /** A fixed monthly allowance of every full-time employee that has a base salary. */
  fullTimeAllowance?: number
  /** false: the allowance is paid in full; true: multiplied by paid days / standard working days. */
  allowanceProrated?: boolean
  /** Pay of one hour of an approved replacement shift (₫/giờ). */
  replacementHourlyRate?: number
}
export interface MerchantSettings { merchantName: string; merchantId: string; bankCode?: string; accountNumber?: string; acceptCash: boolean; acceptQr: boolean }

export interface Voucher {
  id: string
  code: string
  kind: "percent" | "amount"
  value: number
  minOrder: number
  expiresAt: string
  maxUses: number
  used: number
  active: boolean
  /** A voucher customers hunt for: they need `orders` paid orders of at least `perOrder` (paid from `from`), then claim a personal code. */
  hunt?: { orders: number; perOrder: number; from: string; claimed?: number }
  /** A personal code (claimed from a hunt, or bought with points): the member's name. */
  issuedTo?: string
  /** The one branch where the code works; null or missing: every branch of the brand. */
  branchId?: string | null
}
export type VoucherInput = Omit<Voucher, "id" | "used" | "active" | "issuedTo" | "branchId">
/** What can change on a code nobody has used yet. */
export type VoucherEdit = Pick<Voucher, "kind" | "value" | "minOrder" | "expiresAt"> & { huntOrders?: number; huntPerOrder?: number }

export interface BrandSubscription {
  /** From the server: renewal is open (an unpaid period, or the last days before the end); when it opens; what a renewal costs now. */
  canRenew?: boolean
  renewableFromUtc?: string | null
  amountToPay?: number
  planName: string
  status: "Active" | "PastDue" | "Suspended"
  monthlyFee: number
  maxBranches: number
  maxUsers: number
  /** 0 is unlimited. */
  maxTablesPerBranch?: number
  usedBranches: number
  usedUsers: number
  renewsAtUtc: string
}

const B = "/brand"

export interface BrandProfile { description?: string; name: string; slug: string; logoUrl?: string; brandColor?: string }

const mockBrandApi = {
  profile: () => http.get<BrandProfile>(`${B}/profile`),
  saveProfile: (v: { logoUrl?: string; brandColor?: string; description?: string; name?: string }) => http.put<BrandProfile>(`${B}/profile`, v),
  products: () => http.get<Product[]>(`${B}/menu/products`),
  productBranches: (id: string) => http.get<ProductBranchSetting[]>(`${B}/menu/products/${id}/branches`),
  removeProduct: (id: string) => http.delete<void>(`${B}/menu/products/${id}`),
  saveProduct: (id: string | null, body: ProductInput) => (id ? http.put<Product>(`${B}/menu/products/${id}`, body) : http.post<Product>(`${B}/menu/products`, body)),
  publish: (branchIds: string[]) => http.post<{ published: number }>(`${B}/menu/publish`, { branchIds }),
  setAvailability: (productId: string, branchId: string, available: boolean) => http.patch<Product>(`${B}/menu/products/${productId}/availability`, { branchId, available }),

  categories: () => http.get<MenuCategory[]>(`${B}/menu/categories`),
  saveCategory: (id: string | null, body: MenuCategoryInput) =>
    (id ? http.put<MenuCategory>(`${B}/menu/categories/${id}`, body) : http.post<MenuCategory>(`${B}/menu/categories`, body)),
  setCategoryStatus: (id: string, status: MenuCategory["status"]) =>
    http.patch<MenuCategory>(`${B}/menu/categories/${id}/status`, { status }),
  removeCategory: (id: string) => http.delete<void>(`${B}/menu/categories/${id}`),

  toppings: () => http.get<CatalogTopping[]>(`${B}/menu/toppings`),
  saveTopping: (id: string | null, body: CatalogToppingInput) =>
    (id ? http.put<CatalogTopping>(`${B}/menu/toppings/${id}`, body) : http.post<CatalogTopping>(`${B}/menu/toppings`, body)),
  removeTopping: (id: string) => http.delete<void>(`${B}/menu/toppings/${id}`),

  pickupDefault: () => http.get<PickupSettings>(`${B}/settings/pickup`),
  savePickupDefault: (v: PickupSettings) => http.put<PickupSettings>(`${B}/settings/pickup`, v),
  branchPickup: (branchId: string) => http.get<BranchPickup>(`/identity/branches/${branchId}/pickup-settings`),
  saveBranchPickup: (branchId: string, v: PickupSettings | null) => http.put<BranchPickup>(`/identity/branches/${branchId}/pickup-settings`, { override: v }),

  loyalty: () => http.get<LoyaltySettings>(`${B}/settings/loyalty`),
  saveLoyalty: (v: LoyaltySettings) => http.put<LoyaltySettings>(`${B}/settings/loyalty`, v),
  cancelPolicy: () => http.get<CancelPolicy>(`${B}/settings/cancel-policy`),
  saveCancelPolicy: (v: CancelPolicy) => http.put<CancelPolicy>(`${B}/settings/cancel-policy`, v),
  payRules: () => http.get<PayRules>(`${B}/settings/pay-rules`),
  savePayRules: (v: PayRules) => http.put<PayRules>(`${B}/settings/pay-rules`, v),
  merchant: () => http.get<MerchantSettings>(`${B}/settings/merchant`),
  saveMerchant: (v: MerchantSettings) => http.put<MerchantSettings>(`${B}/settings/merchant`, v),

  vouchers: () => http.get<Voucher[]>(`${B}/vouchers`),
  createVoucher: (v: VoucherInput) => http.post<Voucher>(`${B}/vouchers`, v),
  setVoucherActive: (id: string, active: boolean) => http.patch<Voucher>(`${B}/vouchers/${id}`, { active }),
  deleteVoucher: (id: string) => http.delete<void>(`${B}/vouchers/${id}`),
  updateVoucher: (id: string, v: VoucherEdit) => http.put<Voucher>(`${B}/vouchers/${id}`, v),
  setVoucherBranch: (id: string, branchId: string | null) => http.put<Voucher>(`${B}/vouchers/${id}/branch`, { branchId }),
  vouchersAllBranches: () => http.post<{ changed: number }>(`${B}/vouchers/all-branches`, {}),

  subscription: () => http.get<BrandSubscription>(`${B}/subscription`),
  renew: () => http.post<BrandSubscription>(`${B}/subscription/renew`),
}

const beBrandApi = { ...beProfileApi, ...beMenuApi, ...bePickupApi, ...beLoyaltySettingsApi, ...bePolicyApi, ...beVoucherApi, ...beSubscriptionApi }
/** Mock data in demo mode, the real gateway otherwise. */
export const brandApi: typeof mockBrandApi = env.useMock ? mockBrandApi : beBrandApi
