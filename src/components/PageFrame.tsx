import type { ReactNode } from "react"
import InternalLayout from "./InternalLayout"
import { StaffAtmosphere, StaffHero } from "./staff/StaffChrome"
import { env } from "../config/env"
import { useAuth } from "../context/AuthContext"
import { useTr } from "../i18n"
import type { Page } from "../App"

interface Props {
  page: Page
  navigate: (p: Page, params?: Record<string, string>) => void
  title?: string
  subtitle?: string
  eyebrow?: string
  uc: string
  action?: ReactNode
  children: ReactNode
  /** Skip default hero — page builds its own (e.g. Cashier Home). */
  bare?: boolean
  /** Soft roast background wash under the page. */
  atmosphere?: boolean
}

export function PageFrame({
  page,
  navigate,
  title,
  eyebrow,
  uc,
  action,
  children,
  bare = false,
  atmosphere = true,
}: Props) {
  const { role } = useAuth()
  const { tr } = useTr()
  // Owner and branch manager pages follow the Windows app: flat header, no blurred backdrop.
  const flat = role === "brandAdmin" || role === "branchManager"
  const body = (
    <div data-uc={uc}>
      {!bare && title && (
        <StaffHero flat={flat} eyebrow={eyebrow && tr(eyebrow)} title={tr(title)} action={
          <>
            {action}
            {env.showUcTags && <span className="rounded bg-sand px-2 py-0.5 text-xs text-clay">{uc}</span>}
          </>
        } />
      )}
      {bare && env.showUcTags && <span className="mb-3 inline-block rounded bg-sand px-2 py-0.5 text-xs text-clay">{uc}</span>}
      {children}
    </div>
  )

  return (
    <InternalLayout activePage={page} navigate={navigate}>
      {atmosphere && !flat ? <StaffAtmosphere>{body}</StaffAtmosphere> : body}
    </InternalLayout>
  )
}
