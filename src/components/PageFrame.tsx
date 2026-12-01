import type { ReactNode } from "react"
import InternalLayout from "./InternalLayout"
import { StaffAtmosphere, StaffHero } from "./staff/StaffChrome"
import { env } from "../config/env"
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
  subtitle,
  eyebrow,
  uc,
  action,
  children,
  bare = false,
  atmosphere = true,
}: Props) {
  const body = (
    <div data-uc={uc}>
      {!bare && title && (
        <StaffHero eyebrow={eyebrow} title={title} subtitle={subtitle} action={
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
      {atmosphere ? <StaffAtmosphere>{body}</StaffAtmosphere> : body}
    </InternalLayout>
  )
}
