import { type ReactNode, useEffect, useRef, useState } from "react"
import { useAuth } from "../context/AuthContext"
import { useBrand } from "../context/BrandContext"
import { useActiveBranch } from "../hooks/useActiveBranch"
import { DEFAULT_BRAND_COLOR } from "../lib/brand"
import { PlatformLogo } from "./AuthShell"
import UserMenu from "./CustomerUserMenu"
import NotificationBell from "./NotificationBell"
import { useNoticeBadges } from "../lib/useStaffNotices"
import type { Page } from "../router/pages"
import type { Role } from "../router/roles"
import LanguageSwitch from "./LanguageSwitch"
import { useTr } from "../i18n"

type StaffRole = Exclude<Role, "customer">

interface NavItem {
  id: string
  label: string
  icon: ReactNode
}

const ICONS: Record<string, string> = {
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  building: "M3 21h18M5 21V5l7-3 7 3v16M9 9h2M13 9h2M9 13h2M13 13h2",
  users: "M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75",
  menu: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 3h6v4H9zM9 12h6M9 16h4",
  chart: "M3 3v18h18M7 15l4-4 3 3 5-6",
  tag: "M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8zM7.5 7.5h.01",
  heart: "M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 00-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 000-7.8z",
  card: "M2 5h20v14H2zM2 10h20",
  clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 3",
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
  swap: "M17 1l4 4-4 4M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 01-4 4H3",
  cash: "M2 6h20v12H2zM12 9a3 3 0 100 6 3 3 0 000-6z",
  table: "M3 7h18M3 12h18M9 7v10M15 7v10",
  map: "M1 6l7-3 8 3 7-3v15l-7 3-8-3-7 3zM8 3v15M16 6v15",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  cup: "M5 8h12v6a5 5 0 01-5 5H10a5 5 0 01-5-5zM17 9h2a2 2 0 010 4h-2M8 2v3M12 2v3",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  pulse: "M22 12h-4l-3 9L9 3l-3 9H2",
  plug: "M9 2v6M15 2v6M6 8h12v4a6 6 0 01-12 0zM12 18v4",
  doc: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8",
  clock2: "M12 7v5l3 3M3 12a9 9 0 109-9",
}

const ic = (name: string): ReactNode => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={ICONS[name]} />
  </svg>
)

const item = (id: string, label: string, icon: string): NavItem => ({ id, label, icon: ic(icon) })

/** A labelled part of the menu. Short menus have one group without a label. */
interface NavGroup {
  label?: string
  items: NavItem[]
}

const navMap: Record<StaffRole, NavGroup[]> = {
  superAdmin: [
    { items: [
      item("platform-tenants", "Tenant", "building"),
      item("platform-plans", "Gói dịch vụ", "tag"),
      item("platform-subscriptions", "Đăng ký", "card"),
      item("platform-providers", "Cổng thanh toán", "plug"),
      item("platform-health", "Sức khỏe hệ thống", "pulse"),
      item("platform-revenue", "Doanh thu nền tảng", "chart"),
      item("platform-leads", "Tư vấn khách hàng", "users"),
      item("platform-audit", "Nhật ký", "shield"),
    ] },
  ],
  brandAdmin: [
    { label: "Cửa hàng", items: [
      item("brand-dashboard", "Tổng quan", "grid"),
      item("brand-profile", "Thương hiệu", "cup"),
      item("admin-branches", "Chi nhánh", "building"),
      item("branch-tables", "Bàn & QR", "table"),
      item("branch-floor-plan", "Sơ đồ tầng", "map"),
      item("kiosk", "Máy khách tự gọi món", "cup"),
      item("admin-users", "Tài khoản", "users"),
      item("branch-staff-support", "Hỗ trợ cao điểm", "users"),
    ] },
    { label: "Bán hàng", items: [
      item("manager-menu", "Thực đơn", "menu"),
      item("brand-categories", "Danh mục", "list"),
      item("brand-toppings", "Món thêm", "tag"),
      item("brand-pickup", "Khung giờ lấy hàng", "clock"),
      item("brand-promotions", "Khuyến mãi", "tag"),
      item("brand-apriori", "Mua kèm AI", "list"),
      item("brand-loyalty", "Tích điểm", "heart"),
    ] },
    { label: "Theo dõi", items: [
      item("manager-reports", "Báo cáo", "chart"),
      item("manager-feedback", "Phản hồi", "heart"),
      item("admin-logs", "Nhật ký", "shield"),
    ] },
    { label: "Thanh toán và gói", items: [
      item("brand-cancel-policy", "Chính sách hủy", "clock"),
      item("brand-manager-payroll", "Lương quản lý", "cash"),
      item("manager-payroll", "Lương nhân viên", "cash"),
      item("brand-pay-rules", "Cấu hình lương", "card"),
      item("brand-merchant", "Cổng thanh toán", "card"),
      item("brand-reconciliation", "Đối soát", "list"),
      item("brand-subscription", "Gói đăng ký", "card"),
    ] },
  ],
  branchManager: [
    { label: "Hằng ngày", items: [
      item("manager-dashboard", "Tổng quan", "grid"),
      item("branch-orders", "Đơn hàng", "list"),
      item("branch-refunds", "Hoàn tiền", "card"),
      item("manager-menu", "Tình trạng món", "menu"),
      item("branch-tables", "Bàn & QR", "table"),
      item("branch-floor-plan", "Sơ đồ tầng", "map"),
      item("kiosk", "Máy khách tự gọi món", "cup"),
      item("branch-pickup", "Khung giờ lấy hàng", "clock"),
    ] },
    { label: "Nhân sự", items: [
      item("manager-staff", "Nhân sự", "users"),
      item("branch-schedule", "Lịch làm việc", "calendar"),
      item("branch-shift-requests", "Ca thay", "swap"),
      item("branch-staff-support", "Hỗ trợ cao điểm", "users"),
      item("branch-attendance", "Chấm công", "calendar"),
      item("manager-payroll", "Bảng lương", "cash"),
      item("branch-cash-closings", "Chốt két", "cash"),
    ] },
    { label: "Theo dõi", items: [
      item("manager-reports", "Báo cáo", "chart"),
      item("manager-feedback", "Phản hồi", "heart"),
    ] },
  ],
  barista: [{ items: [
    item("barista-queue", "Hàng chờ pha chế", "cup"),
    item("floor-plan-view", "Sơ đồ tầng", "map"),
    item("cashier-shift", "Ca làm việc", "clock2"),
    item("staff-orders", "Hóa đơn / đơn", "list"),
    item("my-payslips", "Phiếu lương", "cash"),
  ] }],
  cashier: [
    { items: [
      item("cashier-home", "Trang chủ", "grid"),
      item("cashier-tables", "Sơ đồ bàn", "table"),
      item("cashier-pos", "Bán hàng", "cash"),
      item("staff-orders", "Hóa đơn", "list"),
      item("cashier-shift", "Ca thu ngân", "clock2"),
      item("cashier-overview", "Báo cáo", "chart"),
      item("cashier-payments", "Thanh toán cần xử lý", "card"),
      item("cashier-serve", "Phục vụ và giao món", "cup"),
      item("kiosk", "Máy khách tự gọi món", "cup"),
      item("floor-plan-view", "Sơ đồ tầng", "map"),
      item("my-payslips", "Phiếu lương", "cash"),
    ] },
  ],
}

const roleLabel: Record<StaffRole, string> = {
  superAdmin: "Quản trị nền tảng",
  brandAdmin: "Quản trị thương hiệu",
  branchManager: "Quản lý chi nhánh",
  barista: "Pha chế",
  cashier: "Thu ngân",
}

/** Detail/bill screens keep the parent "Bàn và bill" entry highlighted. */
function navPageOf(page: string): string {
  if (page === "cashier-table-detail" || page === "cashier-session-bill" || page === "cashier-split-draft") return "cashier-tables"
  return page
}

/** The menu entry (and its group) of the page on screen, to name it in the top bar. */
export function currentNavEntry(role: StaffRole, page: string): { group?: string; label: string } | null {
  const key = navPageOf(page)
  for (const g of navMap[role]) {
    const hit = g.items.find((i) => i.id === key)
    if (hit) return { group: g.label, label: hit.label }
  }
  return null
}

interface Props {
  /** Ignored: the sidebar always follows the signed-in user's role. Kept so existing pages compile. */
  role?: string
  activePage: string
  navigate: (page: Page) => void
  children: ReactNode
  headerRight?: ReactNode
}

/**
 * The staff frame: a sidebar menu grouped by topic on wide screens, a drawer behind a menu button on tablets and phones,
 * and a top bar that always says where you are.
 * BR-05: locked roles show branch name/address; brand admins can switch branch.
 */
export default function InternalLayout({ activePage, navigate, children, headerRight }: Props) {
  const { role: userRole } = useAuth()
  const { tr } = useTr()
  const role: StaffRole = userRole && userRole !== "customer" ? userRole : "cashier"
  const [drawer, setDrawer] = useState(false)
  const here = currentNavEntry(role, activePage)

  useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false) }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [drawer])

  const go = (p: Page) => { setDrawer(false); navigate(p) }

  return (
    <div className="flex h-screen overflow-hidden bg-bg-base">
      <aside aria-label={tr("Trình đơn")} className="hidden w-[15.5rem] shrink-0 lg:flex">
        <Sidebar role={role} activePage={activePage} navigate={go} />
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true" aria-label={tr("Trình đơn")}>
          <button type="button" aria-label={tr("Đóng trình đơn")} className="absolute inset-0 bg-ink/35 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="relative flex w-72 max-w-[85vw] shadow-xl">
            <Sidebar role={role} activePage={activePage} navigate={go} onClose={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-bg-base/90 px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8 lg:py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button" aria-label={tr("Mở trình đơn")} aria-expanded={drawer} onClick={() => setDrawer(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-border bg-surface text-espresso lg:hidden"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <p className="min-w-0 truncate text-sm text-text-secondary" data-testid="where">
              {here?.group && <span className="hidden sm:inline">{tr(here.group)} <span aria-hidden>/</span> </span>}
              <span className="font-medium text-text-primary">{tr(here?.label ?? roleLabel[role])}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            {headerRight}
            <LanguageSwitch />
            <NotificationBell navigate={navigate} />
            <UserMenu variant="staff" navigate={navigate} />
          </div>
        </header>
        <main className={`flex-1 overflow-auto p-4 sm:p-6 lg:p-8 ${role === "superAdmin" ? "bg-gradient-to-b from-bg-warm/40 via-bg-base to-bg-base" : "bg-[#FCF9F4]"}`}>{children}</main>
      </div>
    </div>
  )
}

/** Fixed Warm Roast copper — stays readable on dark sidebar even when brand remaps `--color-terracotta`. */
function BranchPin() {
  return (
    <span aria-hidden className="shrink-0" style={{ color: DEFAULT_BRAND_COLOR }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11zM12 12a2 2 0 100-4 2 2 0 000 4z" />
      </svg>
    </span>
  )
}

/** Custom listbox — native <select> options cannot be Warm Roast themed (browser blue). */
function StaffBranchSwitcher({
  branches,
  branchId,
  branch,
  onSelect,
}: {
  branches: { id: string; name: string; address: string | null }[]
  branchId: string | null
  branch: { name: string; address: string | null } | null
  onSelect: (id: string) => void
}) {
  const { tr } = useTr()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={root} className="relative mt-3.5">
      <button
        type="button"
        aria-label={tr("Chi nhánh đang xem")}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 rounded-[18px] border border-white/[0.08] bg-white/[0.09] px-3.5 py-3 text-left transition-colors hover:bg-white/[0.12]"
      >
        <BranchPin />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold leading-tight text-on-dark">
            {branch?.name ?? tr("Chọn chi nhánh")}
          </span>
          {branch?.address && (
            <span className="mt-0.5 block truncate text-[12px] leading-snug text-on-dark-soft">{branch.address}</span>
          )}
        </span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={`shrink-0 text-on-dark-soft transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={tr("Chi nhánh")}
          className="absolute left-0 right-0 z-50 mt-2 max-h-64 overflow-auto rounded-[16px] border border-white/10 bg-ink-lift p-1.5 shadow-[0_18px_40px_-18px_rgb(0_0_0/0.55)]"
        >
          {branches.map((b) => {
            const active = b.id === branchId
            return (
              <li key={b.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(b.id)
                    setOpen(false)
                  }}
                  className={`flex w-full flex-col rounded-[12px] px-3 py-2.5 text-left transition-colors ${
                    active
                      ? "bg-white/15 text-on-dark"
                      : "text-on-dark-muted hover:bg-white/10 hover:text-on-dark"
                  }`}
                >
                  <span className="text-[13px] font-semibold">{b.name}</span>
                  {b.address && (
                    <span className="mt-0.5 truncate text-[11px] text-on-dark-soft">{b.address}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function Sidebar({ role, activePage, navigate, onClose }: { role: StaffRole; activePage: string; navigate: (p: Page) => void; onClose?: () => void }) {
  const { tr } = useTr()
  const { user, role: userRole, logout } = useAuth()
  const brand = useBrand()
  const { branches, branchId, canSwitch, select, branch, branchesLoading, staffCanSwitch } = useActiveBranch()
  // New notifications counted on the menu item that handles them, so staff see where to go without reading the whole bell list.
  const badges = useNoticeBadges(userRole, activePage, !!userRole && userRole !== "customer")
  const closeRef = useRef<HTMLButtonElement>(null)
  const shop = role !== "superAdmin" && brand.kind === "ready" ? brand.brand : null
  const markColor = shop?.brandColor || "#C97B4A"
  /** Every brand role uses the frame of the Windows app (DesktopColors.sidebar #4A2F1F); only the platform admin keeps its own. */
  const posShell = role !== "superAdmin"
  useEffect(() => { closeRef.current?.focus() }, [])
  return (
    <div
      className={`flex h-full w-full flex-col overflow-y-auto text-bg-base ${
        posShell
          ? "bg-gradient-to-b from-[#4A2F1F] via-[#3F2919] to-[#2E1C12]"
          : "bg-gradient-to-b from-ink-lift via-espresso to-[#5A3F2C]"
      }`}
    >
      <div className="flex items-start justify-between px-5 pb-5 pt-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5 min-w-0">
            {shop?.logoUrl ? (
              <img
                src={shop.logoUrl}
                alt=""
                className="h-8 w-8 shrink-0 rounded-[10px] object-contain bg-white/10"
              />
            ) : shop ? (
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] font-serif text-sm font-medium text-bg-base"
                style={{ backgroundColor: markColor }}
              >
                {shop.name.charAt(0)}
              </span>
            ) : (
              <PlatformLogo tone="light" layout="horizontal" />
            )}
            {shop && (
              <span className="truncate font-serif text-xl font-medium" title={shop.name}>
                {shop.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-bg-base/60">{tr(roleLabel[role])}</p>
          {canSwitch && (
            <StaffBranchSwitcher
              branches={branches}
              branchId={branchId}
              branch={branch}
              onSelect={select}
            />
          )}
          {!canSwitch && staffCanSwitch && (
            <StaffBranchSwitcher
              branches={branches}
              branchId={branchId}
              branch={branch}
              onSelect={select}
            />
          )}
          {!canSwitch && !staffCanSwitch && role !== "superAdmin" && (
            <div
              className="mt-3.5 flex items-center gap-3 rounded-[18px] border border-white/[0.06] bg-white/[0.09] px-3.5 py-3"
              title={[branch?.name, branch?.address].filter(Boolean).join(" · ") || undefined}
            >
              <BranchPin />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold leading-tight text-on-dark">
                  {branch?.name
                    ?? (branchesLoading ? tr("Đang tải chi nhánh…") : user?.branchId ? tr("Không tải được chi nhánh") : tr("Chưa gán chi nhánh"))}
                </p>
                {branch?.address && (
                  <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-on-dark-soft">
                    {branch.address}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
        {onClose && (
          <button ref={closeRef} type="button" aria-label={tr("Đóng trình đơn")} onClick={onClose} className="-mr-2 flex h-10 w-10 items-center justify-center rounded-[10px] text-bg-base/80 hover:bg-white/10">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        )}
      </div>

      <nav aria-label={tr("Chức năng")} className="flex-1 space-y-5 px-3">
        {navMap[role].map((g, gi) => (
          <div key={g.label ?? gi}>
            {g.label && <p className="mb-1 px-3 text-xs font-medium text-bg-base/50">{tr(g.label)}</p>}
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const active = navPageOf(activePage) === it.id
                return (
                  <li key={it.id}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => navigate(it.id as Page)}
                      className={`flex w-full items-center gap-3 rounded-[12px] px-3 py-[11px] text-left text-sm transition-colors ${active ? "bg-[#B8805A] font-extrabold text-[#F6EBDF]" : "font-semibold text-[#F6EBDF]/70 hover:bg-white/10 hover:text-[#F6EBDF]"}`}
                    >
                      <span className={active ? "" : "opacity-75"}>{it.icon}</span>
                      <span className="min-w-0 flex-1 truncate">{tr(it.label)}</span>
                      {(badges.get(it.id) ?? 0) > 0 && (
                        <span aria-label={tr("{{n}} thông báo mới", { n: badges.get(it.id) ?? 0 })} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-state-danger px-1.5 text-[11px] font-semibold leading-none text-white">
                          {(badges.get(it.id) ?? 0) > 99 ? "99+" : badges.get(it.id)}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-6 p-4">
        <button type="button" onClick={() => navigate("account-settings")} className="flex w-full items-center gap-3 rounded-xl bg-white/5 p-3 text-left transition-colors hover:bg-white/15">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-terracotta font-serif text-sm">{(user?.fullName ?? "?").charAt(0).toUpperCase()}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">{user?.fullName ?? tr("Tài khoản")}</span>
            <span className="block truncate text-xs text-bg-base/55">{tr(roleLabel[role])}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-[#CDB8A8] px-3 py-2 text-sm font-medium text-[#F6EBDF] transition-colors hover:bg-white/10"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
          </svg>
          {tr("Đăng xuất")}
        </button>
      </div>
    </div>
  )
}

