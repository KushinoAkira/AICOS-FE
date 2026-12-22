import type { PlanPayment } from "./api/platform"
import { isAcceptable } from "./password"

export type Form = {
  brandName: string
  code: string
  ownerFullName: string
  phone: string
  email: string
  password: string
  confirmPassword: string
  description: string
}

export type Errors = Partial<Record<keyof Form, string>>

export const EMPTY_FORM: Form = { brandName: "", code: "", ownerFullName: "", phone: "", email: "", password: "", confirmPassword: "", description: "" }

/** The payment link survives a page reload (the owner may switch to the banking app and come back). */
const STORAGE_KEY = "aicos.planPayment"

type Saved = { planId: string; payment: PlanPayment }

/** The saved payment link of this plan, if it has not expired. */
export function readSavedPayment(planId: string, now = Date.now()): PlanPayment | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as Saved
    if (saved.planId !== planId || !saved.payment?.reference) return null
    return Date.parse(saved.payment.expiresAtUtc) > now ? saved.payment : null
  } catch {
    return null
  }
}

export function savePayment(planId: string, payment: PlanPayment) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ planId, payment } satisfies Saved))
  } catch {
    // Storage may be blocked; the payment still works for this visit.
  }
}

export function forgetPayment() {
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to forget.
  }
}

/** "Quán Cà Phê Sài Gòn" becomes "quan-ca-phe-sai-gon": the brand code is the address of the brand. */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
}

export function validateInfo(f: Form): Errors {
  const e: Errors = {}
  if (!f.brandName.trim()) e.brandName = "Vui lòng nhập tên thương hiệu / quán"
  if (!/^[a-z][a-z0-9-]{2,49}$/.test(f.code)) e.code = "Mã gồm 3–50 ký tự: chữ thường, số hoặc dấu gạch ngang, bắt đầu bằng chữ"
  if (!f.ownerFullName.trim()) e.ownerFullName = "Vui lòng nhập họ tên chủ quán"
  if (!/^0\d{9}$/.test(f.phone)) e.phone = "Số điện thoại gồm 10 số, bắt đầu bằng 0"
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Email chưa hợp lệ"
  if (!isAcceptable(f.password)) e.password = "Mật khẩu cần ít nhất 8 ký tự, có chữ hoa và chữ số"
  if (f.confirmPassword !== f.password) e.confirmPassword = "Mật khẩu nhập lại chưa khớp"
  return e
}
