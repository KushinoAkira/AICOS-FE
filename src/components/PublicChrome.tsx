import type { ReactNode } from "react"
import { Link } from "react-router"
import type { Page } from "../App"
import { homePageOf, useAuth } from "../context/AuthContext"
import { PlatformLogo } from "./AuthShell"
import { Button } from "./ui"
import { CONTACT } from "../lib/siteInfo"
import { protectOrphans } from "../lib/typography"
import LanguageSwitch from "./LanguageSwitch"
import { useTr } from "../i18n"

const linkCls = "rounded-full px-3.5 py-2 text-[14px] font-medium tracking-[-0.01em] text-espresso/80 transition-colors hover:bg-sand hover:text-espresso"

/** Top bar shared by the public site (landing, legal, contact). */
export function PublicHeader({ navigate }: { navigate: (p: Page) => void }) {
  const { user, role } = useAuth()
  const { tr } = useTr()
  function goStaffLogin() {
    const shopStaff = role === "brandAdmin" || role === "branchManager" || role === "barista" || role === "cashier"
    if (user && shopStaff) navigate(homePageOf(user))
    else navigate("staff-entry")
  }
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-bg-base/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-8">
        <Link to="/" aria-label={tr("Về trang chủ AICOS")} className="inline-flex shrink-0">
          <PlatformLogo layout="horizontal" />
        </Link>
        <nav aria-label={tr("Điều hướng chính")} className="flex min-w-0 items-center gap-0.5 sm:gap-1">
          <Link to="/#tinh-nang" className={`hidden md:inline-flex ${linkCls}`}>{tr("Tính năng")}</Link>
          <Link to="/#bang-gia" className={`hidden md:inline-flex ${linkCls}`}>{protectOrphans(tr("Bảng giá"))}</Link>
          <Link to="/#hoi-dap" className={`hidden lg:inline-flex ${linkCls}`}>{tr("Hỏi đáp")}</Link>
          <button type="button" onClick={() => navigate("order-start")} className={`hidden min-h-10 sm:inline-flex ${linkCls}`}>{protectOrphans(tr("Đặt món"))}</button>
          <div className="ml-1 flex shrink-0 items-center gap-2">
            <LanguageSwitch />
            <Button
              variant="secondary"
              className="min-h-10 px-3 py-2 text-[14px] font-semibold sm:px-4"
              onClick={goStaffLogin}
            >
              {protectOrphans(tr("Đăng nhập"))}
            </Button>
            <Button
              className="min-h-10 px-3 py-2 text-[14px] font-semibold sm:px-4"
              onClick={() => navigate("register-brand")}
            >
              {protectOrphans(tr("Nhận tư vấn"))}
            </Button>
          </div>
        </nav>
      </div>
    </header>
  )
}

function Col({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="type-eyebrow text-white/85">{title}</h3>
      <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-white/70">{children}</ul>
    </div>
  )
}

const fl = "hover:text-white hover:underline"

export function PublicFooter({ navigate }: { navigate: (p: Page) => void }) {
  const { user, role } = useAuth()
  const { tr } = useTr()
  const btn = (label: string, p: Page) => (
    <li><button type="button" onClick={() => navigate(p)} className={`text-left ${fl}`}>{protectOrphans(tr(label))}</button></li>
  )
  function goStaffLogin() {
    const shopStaff = role === "brandAdmin" || role === "branchManager" || role === "barista" || role === "cashier"
    if (user && shopStaff) navigate(homePageOf(user))
    else navigate("staff-entry")
  }
  return (
    <footer className="bg-espresso text-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-8 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <PlatformLogo tone="light" layout="horizontal" />
          <p className="type-body mt-4 max-w-xs text-white/70">
            {protectOrphans(tr("Nền tảng bán hàng, pha chế và quản lý chuỗi quán cà phê. Gọi món bằng QR, đặt mang đi, tích điểm và báo cáo trên một nơi."))}
          </p>
          <p className="mt-4 text-sm text-white/70">
            <a href={`mailto:${CONTACT.email}`} className={fl}>{CONTACT.email}</a><br />
            {tr(CONTACT.hours)}
          </p>
        </div>
        <Col title={tr("Sản phẩm")}>
          <li><Link to="/#tinh-nang" className={fl}>{tr("Tính năng")}</Link></li>
          <li><Link to="/#doi-tuong" className={fl}>{tr("Dành cho từng vai trò")}</Link></li>
          <li><Link to="/#bang-gia" className={fl}>{protectOrphans(tr("Bảng giá"))}</Link></li>
          <li><Link to="/#hoi-dap" className={fl}>{protectOrphans(tr("Câu hỏi thường gặp"))}</Link></li>
        </Col>
        <Col title={tr("Bắt đầu")}>
          {btn("Nhận tư vấn", "register-brand")}
          <li><button type="button" onClick={goStaffLogin} className={`text-left ${fl}`}>{protectOrphans(tr("Đăng nhập quản lý và nhân viên"))}</button></li>
          {btn("Cổng đặt món (khách)", "order-start")}
          {btn("Đăng nhập khách hàng", "auth-customer-login")}
          {btn("Đăng ký khách hàng", "auth-customer-register")}
          {btn("Liên hệ tư vấn", "contact")}
        </Col>
        <Col title={tr("Hỗ trợ và pháp lý")}>
          {btn("Liên hệ", "contact")}
          {btn("Điều khoản sử dụng", "terms")}
          {btn("Chính sách bảo mật", "privacy")}
        </Col>
      </div>
      <div className="border-t border-white/15">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-white/60 sm:flex-row sm:justify-between sm:px-8">
          <span>© {new Date().getFullYear()} AICOS. {tr("Bảo lưu mọi quyền.")}</span>
          <span>{tr("Đồ án tốt nghiệp")} · AI-Integrated Smart Coffee Shop Platform</span>
        </div>
      </div>
    </footer>
  )
}

/** Full page frame: header + content + footer. */
export function PublicPage({ navigate, children, uc }: { navigate: (p: Page) => void; children: ReactNode; uc?: string }) {
  return (
    <div data-uc={uc} className="min-h-screen bg-bg-base text-text-primary">
      <PublicHeader navigate={navigate} />
      <main>{children}</main>
      <PublicFooter navigate={navigate} />
    </div>
  )
}
