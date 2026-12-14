import type { BranchDto, UserDto } from "../../lib/api/identity"
import type { HealthItem, PaymentProvider, Plan, PlatformAuditEntry, RevenuePoint, Subscription, Tenant } from "../../lib/api/platform"

const NOW = new Date()
const iso = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString()
const ahead = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()

/** Demo branch ids (Cà phê Nhà). */
export const BRANCH_Q1 = "00000000-0000-0000-0000-000000000b01"
export const BRANCH_TD = "b02"
export const BRANCH_Q3 = "b03"
/** Trà Sữa Mây single branch. */
export const BRANCH_MAY = "b-may-01"

/** Matches `VITE_DEMO_PASSWORD` in `.env.local` / StaffEntry demo buttons. */
const DEMO_STAFF_PASSWORD = (import.meta.env.VITE_DEMO_PASSWORD as string | undefined)?.trim() || "Brand@12345"

const user = (
  id: string,
  fullName: string,
  email: string,
  role: UserDto["role"],
  branchId: string | null,
  username: string | null = null,
): UserDto => ({
  id, fullName, email, username, phone: "0900000000", role, branchId, status: "Active",
  mustChangePassword: false, lockoutEndUtc: null, lastLoginAtUtc: iso(0), createdAtUtc: iso(60), updatedAtUtc: null,
})

/**
 * Desktop POS staff codes ↔ CapheNha Q1 emails (same demo people on web + Windows).
 * Login accepts either form; password is `VITE_DEMO_PASSWORD` / Brand@12345.
 */
export const DESKTOP_STAFF_ALIASES: Record<string, string> = {
  nv1024: "cashier@caphenha.local",
  pc3001: "barista@caphenha.local",
  ql0001: "manager@caphenha.local",
}

/** Resolve email or POS staff code to the CapheNha demo email (lowercase). */
export function resolveDemoLogin(login: string): string {
  const raw = login.trim().toLowerCase()
  return DESKTOP_STAFF_ALIASES[raw] ?? raw
}

/**
 * Password lookup: `tenantSlug:email` for tenant users, `platform:email` for Super Admin / platform customer.
 * Same email may exist under two tenants (UNIQUE per tenant).
 */
export const passwords: Record<string, string> = {
  "platform:admin@aicos.local": "Admin@12345",
  "caphenha:brand@aicos.local": "Staff@12345",
  "caphenha:manager@aicos.local": "Staff@12345",
  "caphenha:warehouse@aicos.local": "Staff@12345",
  "caphenha:cashier@aicos.local": "Staff@12345",
  // StaffEntry demo buttons (`*@caphenha.local` + VITE_DEMO_PASSWORD).
  "caphenha:owner@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:manager@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:barista@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:cashier@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:manager.td@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:barista.td@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:cashier.td@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:manager.q3@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:barista.q3@caphenha.local": DEMO_STAFF_PASSWORD,
  "caphenha:cashier.q3@caphenha.local": DEMO_STAFF_PASSWORD,
  "trasuamay:brand@aicos.local": "Staff@12345",
  "trasuamay:manager@aicos.local": "Staff@12345",
  "platform:customer@aicos.local": "Customer@12345",
  "platform:khach@demo.local": "Khach@12345",
}

/** userId → tenant slug (staff of a brand). Super Admin / platform customer omitted. */
export const tenantSlugOfUserId: Record<string, string> = {
  u2: "caphenha",
  u3: "caphenha",
  u4: "caphenha",
  u5: "caphenha",
  u2b: "trasuamay",
  u3b: "trasuamay",
  u10: "caphenha",
  u11: "caphenha",
  u12: "caphenha",
  u13: "caphenha",
  u14: "caphenha",
  u15: "caphenha",
  u16: "caphenha",
  u17: "caphenha",
  u18: "caphenha",
  u19: "caphenha",
}

/** @deprecated Prefer tenantSlugOfUserId — kept for older call sites keyed by email (single-tenant demos). */
export const tenantOfUser: Record<string, string> = {
  "brand@aicos.local": "caphenha",
  "manager@aicos.local": "caphenha",
  "warehouse@aicos.local": "caphenha",
  "cashier@aicos.local": "caphenha",
  "owner@caphenha.local": "caphenha",
  "manager@caphenha.local": "caphenha",
  "barista@caphenha.local": "caphenha",
  "cashier@caphenha.local": "caphenha",
}

export function passwordKey(tenantSlug: string | null | undefined, email: string): string {
  return `${tenantSlug ?? "platform"}:${email.trim().toLowerCase()}`
}

export function findUserByEmailInTenant(email: string, tenantSlug: string | null): UserDto | undefined {
  const login = email.trim().toLowerCase()
  if (!tenantSlug) {
    return users.find((u) => u.email === login && (u.role === "SystemAdmin" || u.role === "SuperAdmin" || u.role === "Customer"))
  }
  return users.find((u) => u.email === login && tenantSlugOfUserId[u.id] === tenantSlug)
}

export const users: UserDto[] = [
  user("u1", "Quản trị nền tảng", "admin@aicos.local", "SystemAdmin", null),
  user("u2", "Chủ chuỗi mẫu", "brand@aicos.local", "BrandAdmin", null),
  user("u3", "Quản lý Quận 1", "manager@aicos.local", "BranchManager", BRANCH_Q1),
  user("u4", "Pha chế Minh", "warehouse@aicos.local", "Barista", BRANCH_Q1),
  user("u5", "Thu ngân Lan", "cashier@aicos.local", "Cashier", BRANCH_Q1),
  // CapheNha + desktop POS codes (QL0001 / PC3001 / NV1024) — same accounts on web & Windows.
  user("u10", "Chủ Cà phê Nhà", "owner@caphenha.local", "BrandAdmin", null),
  user("u11", "Quản lý Quận 1", "manager@caphenha.local", "BranchManager", BRANCH_Q1, "QL0001"),
  user("u12", "Pha chế Quận 1", "barista@caphenha.local", "Barista", BRANCH_Q1, "PC3001"),
  user("u13", "Thu ngân Quận 1", "cashier@caphenha.local", "Cashier", BRANCH_Q1, "NV1024"),
  user("u14", "Quản lý Thủ Đức", "manager.td@caphenha.local", "BranchManager", BRANCH_TD),
  user("u15", "Pha chế Thủ Đức", "barista.td@caphenha.local", "Barista", BRANCH_TD),
  user("u16", "Thu ngân Thủ Đức", "cashier.td@caphenha.local", "Cashier", BRANCH_TD),
  user("u17", "Quản lý Quận 3", "manager.q3@caphenha.local", "BranchManager", BRANCH_Q3),
  user("u18", "Pha chế Quận 3", "barista.q3@caphenha.local", "Barista", BRANCH_Q3),
  user("u19", "Thu ngân Quận 3", "cashier.q3@caphenha.local", "Cashier", BRANCH_Q3),
  user("u2b", "Chủ Trà Sữa Mây", "brand@aicos.local", "BrandAdmin", null),
  user("u3b", "QL Chi nhánh Mây", "manager@aicos.local", "BranchManager", BRANCH_MAY),
  user("u6", "Khách hàng mẫu", "customer@aicos.local", "Customer", null),
  user("u7", "Nguyễn Văn Khách", "khach@demo.local", "Customer", null),
]

const branch = (id: string, name: string, address: string): BranchDto => ({
  id, name, address, phone: "0281234567", openingTime: "07:00:00", closingTime: "22:00:00", status: "Active", createdAtUtc: iso(60), updatedAtUtc: null,
})

export const branches: BranchDto[] = [
  branch(BRANCH_Q1, "AICOS Quận 1", "1 Nguyễn Huệ, Q1, TP.HCM"),
  branch(BRANCH_TD, "AICOS Thủ Đức", "12 Võ Văn Ngân, TP.Thủ Đức"),
  branch(BRANCH_Q3, "AICOS Quận 3", "45 Võ Văn Tần, Q3, TP.HCM"),
  branch(BRANCH_MAY, "Trà Sữa Mây Q3", "88 Nguyễn Thị Minh Khai, Q3"),
]

/** Upcoming shift of a staff member at a branch other than the home one (BR-05 / BR-12). */
export interface StaffBranchShift {
  branchId: string
  /** "yyyy-MM-dd" */
  date: string
  shiftName: string
  /** "HH:mm:ss" */
  start: string
  /** "HH:mm:ss" */
  end: string
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const dayIn = (days: number) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return ymd(d)
}

/**
 * Coming shifts of the demo staff at another branch of the same brand: the pha chế / cashier
 * work at Thủ Đức too, so the sign-in may pick that branch (after login — BR-05 / BR-12).
 * Branch managers stay at the home branch only.
 */
export const staffBranchShifts: Record<string, StaffBranchShift[]> = {
  u4: [{ branchId: BRANCH_TD, date: dayIn(1), shiftName: "Ca sáng", start: "06:00:00", end: "12:00:00" }],
  u5: [{ branchId: BRANCH_TD, date: dayIn(1), shiftName: "Ca chiều", start: "12:00:00", end: "18:00:00" }],
  // CapheNha demo (StaffEntry buttons) — same multi-branch step as web auth order.
  u12: [{ branchId: BRANCH_TD, date: dayIn(1), shiftName: "Ca sáng", start: "06:00:00", end: "12:00:00" }],
  u13: [{ branchId: BRANCH_TD, date: dayIn(1), shiftName: "Ca chiều", start: "12:00:00", end: "18:00:00" }],
}

/** Branches owned by each tenant slug (mock isolation). */
export const branchesOfTenant: Record<string, string[]> = {
  caphenha: [BRANCH_Q1, BRANCH_TD, BRANCH_Q3],
  trasuamay: [BRANCH_MAY],
  highlanddemo: [],
}

/**
 * The branch a staff member activated for this device (sign-in step 2). Empty = the branch of the account.
 * Mirrors `UserSession.ActiveBranchId` of the backend.
 */
export const activeBranchByUserId: Record<string, string> = {}

export const plans: Plan[] = [
  { id: "p-starter", name: "Starter", monthlyFee: 490_000, billingCycle: "Monthly", maxBranches: 1, maxUsers: 10, graceDays: 7 },
  { id: "p-growth", name: "Growth", monthlyFee: 1_490_000, billingCycle: "Monthly", maxBranches: 5, maxUsers: 50, graceDays: 7 },
  { id: "p-chain", name: "Chain", monthlyFee: 3_990_000, billingCycle: "Monthly", maxBranches: 20, maxUsers: 200, graceDays: 14 },
]

export const tenants: Tenant[] = [
  {
    id: "t1", name: "Cà phê Nhà", slug: "caphenha", planId: "p-growth", status: "Active", branchCount: 2, createdAtUtc: iso(120), brandColor: "#4F7A5A",
    coverUrl: "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=1200&q=70&auto=format&fit=crop",
  },
  {
    id: "t2", name: "Trà Sữa Mây", slug: "trasuamay", planId: "p-starter", status: "Active", branchCount: 1, createdAtUtc: iso(45), brandColor: "#B5483A",
    coverUrl: "https://images.unsplash.com/photo-1558857563-b371033873b8?w=1200&q=70&auto=format&fit=crop",
  },
  { id: "t3", name: "Highland Demo", slug: "highlanddemo", planId: "p-chain", status: "Suspended", branchCount: 6, createdAtUtc: iso(300), brandColor: "#3E6A8A" },
]

export function tenantBySlug(slug: string | null | undefined): Tenant | undefined {
  if (!slug) return undefined
  return tenants.find((t) => t.slug === slug)
}

export function tenantIdOfSlug(slug: string): string | null {
  return tenantBySlug(slug)?.id ?? null
}

export const subscriptions: Subscription[] = [
  { id: "s1", tenantId: "t1", tenantName: "Cà phê Nhà", planId: "p-growth", status: "Active", paymentStatus: "Paid", renewsAtUtc: ahead(12), overdueDays: 0 },
  { id: "s2", tenantId: "t2", tenantName: "Trà Sữa Mây", planId: "p-starter", status: "PastDue", paymentStatus: "Unpaid", renewsAtUtc: iso(5), overdueDays: 5 },
  { id: "s3", tenantId: "t3", tenantName: "Highland Demo", planId: "p-chain", status: "Suspended", paymentStatus: "Unpaid", renewsAtUtc: iso(40), overdueDays: 40 },
]

export const providers: PaymentProvider[] = [
  { id: "pp1", code: "Mock", name: "Cổng giả lập", mode: "mock", enabled: true, hasApiKey: false, hasSecretKey: false },
  { id: "pp2", code: "VietQR", name: "VietQR thử nghiệm", mode: "sandbox", enabled: false, hasApiKey: true, apiKeyHint: "a91f", hasSecretKey: true },
]

export const health = (): HealthItem[] => {
  const at = new Date().toISOString()
  return [
    { name: "API Gateway", status: "Up", latencyMs: 42, checkedAtUtc: at },
    { name: "PostgreSQL", status: "Up", latencyMs: 8, checkedAtUtc: at },
    { name: "Redis", status: "Up", latencyMs: 2, checkedAtUtc: at },
    { name: "SignalR", status: "Up", latencyMs: 31, checkedAtUtc: at },
    { name: "Nhà cung cấp AI", status: "Degraded", latencyMs: 1850, checkedAtUtc: at },
    { name: "Nhà cung cấp thanh toán", status: "Up", latencyMs: 210, checkedAtUtc: at },
  ]
}

export const revenue: RevenuePoint[] = ["T5", "T6", "T7", "T8", "T9", "T10"].map((month, i) => ({ month, revenue: [4.2, 5.1, 5.9, 6.4, 7.8, 8.2][i] * 1_000_000 }))

export const audit: PlatformAuditEntry[] = [
  { id: "a1", at: iso(0.1), actor: "admin@aicos.local", action: "Tạm ngưng thương hiệu", target: "Highland Demo" },
  { id: "a2", at: iso(1), actor: "admin@aicos.local", action: "Đổi gói", target: "Trà Sữa Mây: Starter" },
  { id: "a3", at: iso(3), actor: "admin@aicos.local", action: "Tạo thương hiệu", target: "Trà Sữa Mây" },
  { id: "a4", at: iso(6), actor: "admin@aicos.local", action: "Bật cổng thanh toán", target: "Cổng giả lập" },
]
