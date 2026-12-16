import { useEffect, useState, type ReactNode } from "react"
import type { Page } from "../../router/pages"
import { PlatformLogo } from "../../components/AuthShell"
import { Banner, Button, Field } from "../../components/ui"
import { env } from "../../config/env"
import { homePageOf, useAuth } from "../../context/AuthContext"
import { useCountdown, mmss } from "../../hooks/useCountdown"
import { ApiError } from "../../lib/api/http"
import { authApi, type MyBranchDto } from "../../lib/api/identity"
import { tokenStore } from "../../lib/api/tokenStore"
import { clearActiveBranchId, setActiveBranchId } from "../../lib/branch"
import { setBranchSelectionPending, isBranchSelectionPending } from "../../lib/branchSelection"
import { setActiveBrandSlug } from "../../lib/brand"
import { normalizeRole } from "../../router/roles"
import { protectOrphans } from "../../lib/typography"

interface Props {
  navigate: (p: Page, params?: Record<string, string>) => void
}

type Failure =
  | { kind: "network" }
  | { kind: "invalid" }
  | { kind: "locked"; seconds: number }
  | { kind: "disabled" }
  | { kind: "unknown"; message: string }

/** CapheNha seed accounts — passwords from `.env.local` (`VITE_DEMO_PASSWORD`). */
const DEMO_STAFF = () => {
  const password = env.demoPassword
  if (!password) return []
  return [
    { label: protectOrphans("Quản trị thương hiệu"), email: "owner@caphenha.local", password },
    { label: protectOrphans("Quản lý Quận 1"), email: "manager@caphenha.local", password },
    { label: protectOrphans("Pha chế Quận 1"), email: "barista@caphenha.local", password },
    { label: protectOrphans("Thu ngân Quận 1"), email: "cashier@caphenha.local", password },
    { label: protectOrphans("Quản lý Thủ Đức"), email: "manager.td@caphenha.local", password },
    { label: protectOrphans("Pha chế Thủ Đức"), email: "barista.td@caphenha.local", password },
    { label: protectOrphans("Thu ngân Thủ Đức"), email: "cashier.td@caphenha.local", password },
    { label: protectOrphans("Quản lý Quận 3"), email: "manager.q3@caphenha.local", password },
    { label: protectOrphans("Pha chế Quận 3"), email: "barista.q3@caphenha.local", password },
    { label: protectOrphans("Thu ngân Quận 3"), email: "cashier.q3@caphenha.local", password },
  ]
}

function classify(err: unknown): Failure {
  if (!(err instanceof ApiError)) return { kind: "unknown", message: "Đã có lỗi xảy ra" }
  if (err.isNetwork) return { kind: "network" }
  if (err.code === "account_locked" || err.code === "account.temporarily_locked" || err.status === 423) {
    return { kind: "locked", seconds: err.retryAfterSeconds ?? 900 }
  }
  if (err.code === "account_disabled") return { kind: "disabled" }
  if (err.status === 401) return { kind: "invalid" }
  if (err.status === 429) {
    return { kind: "unknown", message: "Quá nhiều lần đăng nhập. Đợi khoảng 1 phút rồi thử lại." }
  }
  return { kind: "unknown", message: err.message }
}

/** The password was right but the branch list could not be loaded: say so instead of a bare server message. */
function branchStepFailure(err: unknown): Failure {
  if (err instanceof ApiError && err.isNetwork) return { kind: "network" }
  return { kind: "unknown", message: "Không tải được danh sách chi nhánh. Vui lòng thử lại hoặc liên hệ quản trị viên." }
}

/** "06:00:00" → "06:00" */
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)
/** "2026-12-02" → "02/12" */
const ddmm = (d: string | null) => (d ? d.slice(8, 10) + "/" + d.slice(5, 7) : null)

/**
 * POS counter shell — visual parity with Windows `DesktopLoginScreen` (dark brand pane + form).
 * Auth order stays web-correct: credentials first; branch only after the account is known (BR-05 / BR-12).
 */
function PosCounterShell({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <div className="flex min-h-screen bg-bg-base">
      <aside className="relative hidden w-[min(46%,28rem)] shrink-0 flex-col items-center justify-center overflow-hidden bg-[#4A2F1F] px-10 py-12 text-[#F6EBDF] lg:flex">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#B8805A]/25" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 left-8 h-56 w-56 rounded-full bg-white/[0.06]" />
        <div className="relative flex flex-col items-center text-center">
          <PlatformLogo tone="light" className="h-28 w-auto object-contain sm:h-36" />
          <p className="mt-6 font-serif text-[1.85rem] font-semibold tracking-[-0.02em] text-[#F6EBDF]">Đăng nhập nhân viên</p>
          <p className="mt-1.5 text-base text-[#CDB8A8]">Quản trị · Quản lý · Thu ngân · Pha chế</p>
          {env.demo && (
            <span className="mt-5 rounded-full bg-[#F0AA6E]/25 px-3.5 py-1.5 text-[12px] font-extrabold tracking-wide text-[#F6EBDF]">
              CHẾ ĐỘ DEMO
            </span>
          )}
        </div>
      </aside>

      <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[26rem]">
          <div className="mb-8 flex flex-col items-center lg:hidden">
            <PlatformLogo layout="horizontal" />
            <p className="mt-3 font-serif text-xl text-espresso">Đăng nhập nhân viên</p>
            <p className="text-sm text-text-secondary">Quản trị · Quản lý · Thu ngân · Pha chế</p>
            {env.demo && (
              <span className="mt-3 rounded-full bg-[#FBE3CF] px-3 py-1 text-[11px] font-extrabold tracking-wide text-[#8A5A2B]">
                CHẾ ĐỘ DEMO
              </span>
            )}
          </div>
          <h1 className="type-title text-[1.55rem] font-extrabold text-text-primary sm:text-[1.7rem]">{title}</h1>
          <p className="type-body mt-1.5 text-sm text-text-secondary">{subtitle}</p>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  )
}

/**
 * Staff portal: email/password, then the branch (sign-in step 2).
 * The account gives the brand and the home branch; every other branch is offered only while the person
 * is scheduled there (BR-05 / BR-12), so a sign-in cannot be pointed at a branch they do not work at.
 */
export default function StaffEntry({ navigate }: Props) {
  const { user, login, logout, applySession } = useAuth()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const lockSeconds = useCountdown(failure?.kind === "locked" ? failure.seconds : 0)
  const locked = failure?.kind === "locked" && lockSeconds > 0

  // Step 2: the branches of this account, and the one that was picked.
  const [branches, setBranches] = useState<MyBranchDto[] | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [branchError, setBranchError] = useState<string | null>(null)

  // After a refresh the step-2 screen is gone but the sign-in is still open — bring it back.
  useEffect(() => {
    if (branches || !user || !isBranchSelectionPending()) return
    let cancelled = false
    void authApi
      .myBranches()
      .then((list) => {
        if (cancelled) return
        if (list.length > 1) {
          setBranches(list)
          setPicked(list.find((b) => b.isHomeBranch)?.id ?? list[0].id)
        } else {
          setBranchSelectionPending(false)
        }
      })
      .catch(() => setBranchSelectionPending(false))
    return () => {
      cancelled = true
    }
  }, [branches, user])

  /** Leaves the sign-in and enters the app at the chosen branch. */
  async function enter(branchId: string) {
    setSubmitting(true)
    setBranchError(null)
    try {
      const session = await authApi.activateBranch(branchId)
      setActiveBranchId(branchId)
      applySession(session.user)
      const slug = session.tenantSlug ?? session.activeBrandCode ?? null
      if (!slug) {
        await logout()
        setBranchSelectionPending(false)
        setFailure({ kind: "unknown", message: "Tài khoản không gắn thương hiệu. Liên hệ quản trị viên." })
        setBranches(null)
        return
      }
      setBranchSelectionPending(false)
      navigate(homePageOf(session.user), { tenantSlug: slug })
    } catch (err) {
      setBranchError(err instanceof ApiError ? err.message : "Không chuyển được chi nhánh. Thử lại.")
      setSubmitting(false)
    }
  }

  async function submit(loginName = email, pass = password) {
    setSubmitting(true)
    setFailure(null)
    // The guard would send a signed-in staff member straight home, so the branch step is announced upfront.
    setBranchSelectionPending(true)
    // Credentials accepted but a later step failed: the half-made session must not let a reload skip the branch step.
    let signedIn = false
    try {
      const user = await login(loginName, pass)
      signedIn = true
      if (normalizeRole(user) === "customer") {
        await logout()
        setBranchSelectionPending(false)
        setFailure({
          kind: "unknown",
          message: "Tài khoản khách hàng vui lòng đăng nhập tại trang khách (/customer-login).",
        })
        return
      }
      if (normalizeRole(user) === "superAdmin") {
        await logout()
        setBranchSelectionPending(false)
        setFailure({ kind: "unknown", message: "Tài khoản quản trị nền tảng vui lòng dùng /admin/login." })
        return
      }

      const session = tokenStore.get()
      const slug = session?.tenantSlug ?? session?.activeBrandCode ?? null
      if (!slug) {
        await logout()
        setFailure({ kind: "unknown", message: "Tài khoản không gắn thương hiệu. Liên hệ quản trị viên." })
        return
      }
      setActiveBrandSlug(slug)

      // Step 2: the branches the person may work at. The brand admin works chain-wide and skips the step.
      const role = normalizeRole(user)
      if (role === "brandAdmin") {
        clearActiveBranchId()
        setBranchSelectionPending(false)
        navigate(homePageOf(user), { tenantSlug: slug })
        return
      }

      const list = await authApi.myBranches()
      if (!list.length) {
        // No branch to work at: keep the branch of the account and enter.
        if (user.branchId) setActiveBranchId(user.branchId)
        else clearActiveBranchId()
        setBranchSelectionPending(false)
        navigate(homePageOf(user), { tenantSlug: slug })
        return
      }

      if (list.length === 1) {
        await enter(list[0].id)
        return
      }

      setBranches(list)
      setPicked(list.find((b) => b.isHomeBranch)?.id ?? list[0].id)
      setSubmitting(false)
    } catch (err) {
      if (signedIn) await logout().catch(() => undefined)
      setFailure(signedIn ? branchStepFailure(err) : classify(err))
      setBranchSelectionPending(false)
      setSubmitting(false)
    }
  }

  // ------------------------------------------------------------------ step 2: the branch (only after login)
  if (branches) {
    return (
      <PosCounterShell
        title={protectOrphans("Chọn chi nhánh làm việc")}
        subtitle={protectOrphans("Chỉ hiện chi nhánh bạn được phân ca — chọn sau khi đăng nhập, theo tài khoản của quán.")}
      >
        <div className="space-y-3">
          {branchError && <Banner>{branchError}</Banner>}
          {branches.map((b) => {
            const active = b.id === picked
            const when = [ddmm(b.nextWorkDate), hhmm(b.nextStartTime) && hhmm(b.nextEndTime) ? `${hhmm(b.nextStartTime)}-${hhmm(b.nextEndTime)}` : null]
              .filter(Boolean)
              .join(" ")
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={active}
                onClick={() => setPicked(b.id)}
                className={`flex w-full items-start gap-3 rounded-[14px] border px-4 py-3.5 text-left transition-colors ${
                  active ? "border-[#B8805A] bg-[#F8EEE2] shadow-[0_8px_20px_-16px_rgb(74_40_20/0.45)]" : "border-border bg-surface hover:border-[#B8805A]/50"
                }`}
              >
                <span
                  aria-hidden
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    active ? "border-[#4A2F1F] bg-[#4A2F1F] text-[#F6EBDF]" : "border-border bg-white"
                  }`}
                >
                  {active && (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5L19 7" />
                    </svg>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-text-primary">{b.name}</span>
                    {b.isHomeBranch && (
                      <span className="rounded-full bg-[#4A2F1F]/10 px-2 py-0.5 text-[11px] font-semibold text-[#4A2F1F]">
                        Chi nhánh của bạn
                      </span>
                    )}
                  </span>
                  {b.address && <span className="mt-0.5 block truncate text-xs text-text-secondary">{b.address}</span>}
                  {when && (
                    <span className="mt-1 block text-xs text-text-secondary">
                      {b.nextShiftName ? `${b.nextShiftName} · ` : ""}
                      Ca tiếp theo {when}
                    </span>
                  )}
                </span>
              </button>
            )
          })}
        </div>

        <Button
          type="button"
          loading={submitting}
          disabled={!picked}
          className="mt-5 w-full bg-[#4A2F1F] hover:bg-[#3a2518]"
          onClick={() => picked && void enter(picked)}
        >
          Vào hệ thống
        </Button>

        <div className="mt-5 text-center text-sm text-text-secondary">
          <button
            type="button"
            className="text-[#B8805A] hover:underline"
            onClick={() => {
              setBranches(null)
              setPicked(null)
              setBranchError(null)
              setBranchSelectionPending(false)
              void logout()
            }}
          >
            Đăng nhập tài khoản khác
          </button>
        </div>
      </PosCounterShell>
    )
  }

  // ------------------------------------------------------------------ step 1: credentials only (no branch picker)
  return (
    <PosCounterShell
      title={protectOrphans("Đăng nhập nhân viên")}
      subtitle={
        env.demo
          ? protectOrphans("Chế độ Demo: dữ liệu mẫu. Đăng nhập trước — chi nhánh chọn sau theo tài khoản.")
          : protectOrphans("Đăng nhập bằng tài khoản nhân viên. Chi nhánh chọn sau khi hệ thống biết quán của bạn.")
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        className="space-y-4"
        noValidate
      >
        {failure?.kind === "network" && (
          <Banner action={<button type="button" onClick={() => void submit()} className="font-medium underline">Thử lại</button>}>
            Không kết nối được máy chủ.
          </Banner>
        )}
        {locked && <Banner tone="warn">Tài khoản bị khóa tạm. Thử lại sau {mmss(lockSeconds)}.</Banner>}
        {failure?.kind === "disabled" && <Banner>Tài khoản đã bị vô hiệu hóa. Liên hệ quản trị viên.</Banner>}
        {failure?.kind === "unknown" && <Banner>{failure.message}</Banner>}

        <Field
          label="Email / tài khoản"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={failure?.kind === "invalid" ? "Email hoặc mật khẩu không đúng" : undefined}
        />
        <Field
          label="Mật khẩu"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <Button
          type="submit"
          loading={submitting}
          disabled={locked || !email || !password}
          className="mt-2 w-full bg-[#4A2F1F] hover:bg-[#3a2518]"
        >
          Đăng nhập
        </Button>
      </form>

      <div className="mt-5 text-center text-sm text-text-secondary">
        <button type="button" onClick={() => navigate("auth-forgot-password")} className="text-[#B8805A] hover:underline">
          Quên mật khẩu?
        </button>
        <p className="mt-3">
          <button type="button" onClick={() => navigate("landing")} className="text-xs text-text-secondary hover:text-espresso">
            ← Về trang chủ
          </button>
        </p>
      </div>

      {env.demo && DEMO_STAFF().length > 0 && (
        <div className="mt-8 border-t border-border pt-5">
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-text-secondary">Tài khoản demo</p>
          <p className="mb-3 text-xs text-text-secondary">
            Dùng chung tài khoản với ứng dụng Windows — mật khẩu {env.demoPassword || "Brand@12345"}. Cũng đăng nhập được bằng mã:{" "}
            <span className="font-medium text-text-primary">NV1024</span> thu ngân ·{" "}
            <span className="font-medium text-text-primary">PC3001</span> pha chế ·{" "}
            <span className="font-medium text-text-primary">QL0001</span> quản lý.
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO_STAFF().map((a) => (
              <Button
                key={a.email}
                type="button"
                variant="secondary"
                className="px-3 py-1.5 text-xs"
                disabled={submitting}
                onClick={() => void submit(a.email, a.password)}
              >
                {a.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </PosCounterShell>
  )
}
