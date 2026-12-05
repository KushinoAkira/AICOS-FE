import { env } from "../config/env"

export interface DemoAccount { label: string; login: string; password: string }

/**
 * One-tap sign-in for the local demo accounts. The passwords come from the git-ignored `.env.local` and never from the source,
 * so an account whose password is not set simply has no button. The staff mail domain follows the seeded database
 * (`VITE_DEMO_STAFF_DOMAIN`), so the buttons match whichever demo data is loaded.
 */
const staff = (): DemoAccount[] => {
  const domain = env.demoStaffDomain
  return [
    { label: "Quản trị thương hiệu", login: `owner@${domain}`, password: env.demoPassword },
    { label: "Quản lý chi nhánh", login: `manager@${domain}`, password: env.demoPassword },
    { label: "Pha chế", login: `barista@${domain}`, password: env.demoPassword },
    { label: "Thu ngân", login: `cashier@${domain}`, password: env.demoPassword },
  ]
}

const all = (): DemoAccount[] => [
  { label: "Quản trị nền tảng", login: "admin@aicos.local", password: env.demoAdminPassword },
  { label: "Quản trị thương hiệu", login: "owner@caphenha.local", password: env.demoPassword },
  { label: "Quản lý Quận 1", login: "manager@caphenha.local", password: env.demoPassword },
  { label: "Thu ngân Quận 1", login: "cashier@caphenha.local", password: env.demoPassword },
  { label: "Pha chế Quận 1", login: "barista@caphenha.local", password: env.demoPassword },
  { label: "Quản lý Thủ Đức", login: "manager.td@caphenha.local", password: env.demoPassword },
  { label: "Thu ngân Thủ Đức", login: "cashier.td@caphenha.local", password: env.demoPassword },
  { label: "Pha chế Thủ Đức", login: "barista.td@caphenha.local", password: env.demoPassword },
  { label: "Quản lý Quận 3", login: "manager.q3@caphenha.local", password: env.demoPassword },
  { label: "Thu ngân Quận 3", login: "cashier.q3@caphenha.local", password: env.demoPassword },
  { label: "Pha chế Quận 3", login: "barista.q3@caphenha.local", password: env.demoPassword },
  { label: "Khách hàng", login: "khach@demo.local", password: env.demoCustomerPassword || env.demoPassword },
]

export const demoAccounts = () => (env.demo ? all().filter((a) => a.password) : [])

/** The shop staff accounts shown on the staff sign-in. */
export const demoStaff = () => (env.demo ? staff().filter((a) => a.password) : [])

export const demoCustomer = () => demoAccounts().find((a) => a.login === env.demoCustomerLogin)
