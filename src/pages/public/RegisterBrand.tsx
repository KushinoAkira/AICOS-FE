import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"
import { useMutation, useQuery } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PublicPage } from "../../components/PublicChrome"
import { Banner, Button, Field } from "../../components/ui"
import { ApiError } from "../../lib/api/http"
import { publicApi, type ContactInput } from "../../lib/api/platform"
import { formatVND } from "../../lib/format"
import { CONTACT } from "../../lib/siteInfo"
import RegisterBrandWizard from "./RegisterBrandWizard"

type Form = {
  brandName: string
  ownerFullName: string
  phone: string
  email: string
  note: string
  planId?: string
}

type Errors = Partial<Record<keyof Form, string>>

const EMPTY: Form = { brandName: "", ownerFullName: "", phone: "", email: "", note: "" }

function validate(f: Form): Errors {
  const e: Errors = {}
  if (!f.brandName.trim()) e.brandName = "Vui lòng nhập tên thương hiệu / quán"
  if (!f.ownerFullName.trim()) e.ownerFullName = "Vui lòng nhập họ tên người liên hệ"
  if (!/^0\d{9}$/.test(f.phone)) e.phone = "Số điện thoại gồm 10 số, bắt đầu bằng 0"
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Email chưa hợp lệ"
  return e
}

function buildMessage(f: Form, planName?: string): string {
  const lines = [
    "Yêu cầu tư vấn đăng ký quán trên AICOS.",
    `Tên quán / thương hiệu: ${f.brandName.trim()}`,
    `Người liên hệ: ${f.ownerFullName.trim()}`,
    `SĐT: ${f.phone}`,
  ]
  if (planName) lines.push(`Gói quan tâm: ${planName}`)
  if (f.note.trim()) lines.push(`Ghi chú: ${f.note.trim()}`)
  lines.push("Vui lòng gọi lại để tư vấn và hỗ trợ mở tài khoản.")
  return lines.join("\n")
}

/** Self-serve registration with payment by default; the consult form stays for owners who want a call first. */
export default function RegisterBrand({ navigate }: { navigate: (p: Page) => void }) {
  const [params] = useSearchParams()
  const [mode, setMode] = useState<"register" | "consult">(params.get("mode") === "consult" ? "consult" : "register")
  return mode === "register"
    ? <RegisterBrandWizard navigate={navigate} onConsult={() => setMode("consult")} initialPlanId={params.get("plan") || undefined} />
    : <ConsultForm navigate={navigate} onRegister={() => setMode("register")} />
}

/** Public lead form: shop owners request a consult; AICOS staff call them back. */
function ConsultForm({ navigate, onRegister }: { navigate: (p: Page) => void; onRegister: () => void }) {
  const [params] = useSearchParams()
  const [form, setForm] = useState<Form>(() => ({ ...EMPTY, planId: params.get("plan") || undefined }))
  const [errors, setErrors] = useState<Errors>({})
  const plans = useQuery({ queryKey: ["public", "plans"], queryFn: publicApi.plans, retry: 1 })
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))
  const chosen = plans.data?.find((p) => p.id === form.planId)

  useEffect(() => { window.scrollTo(0, 0) }, [])

  const send = useMutation({
    mutationFn: () => {
      const body: ContactInput = {
        name: form.ownerFullName.trim(),
        email: form.email.trim(),
        phone: form.phone,
        topic: "consult",
        message: buildMessage(form, chosen ? `${chosen.name} (${formatVND(chosen.monthlyFee)}/tháng)` : undefined),
      }
      return publicApi.contact(body)
    },
  })

  const submit = () => {
    const found = validate(form)
    setErrors(found)
    if (Object.keys(found).length === 0) send.mutate()
  }

  return (
    <PublicPage navigate={navigate} uc="UC-05">
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-8">
        <h1 className="type-title text-4xl text-text-primary">Đăng ký tư vấn mở quán</h1>
        <p className="type-lead mt-4 max-w-2xl text-text-secondary">
          Để lại số điện thoại — nhân viên AICOS sẽ gọi tư vấn gói phù hợp, rồi tạo tài khoản và cấu hình quán giúp bạn.
          {CONTACT.responseTime}{" "}
          <button type="button" className="underline underline-offset-2" onClick={onRegister}>Muốn tự đăng ký và thanh toán ngay?</button>
        </p>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_320px]">
          <section aria-label="Biểu mẫu đăng ký tư vấn" className="rounded-[16px] border border-border bg-surface p-6">
            {send.isSuccess ? (
              <div role="status" className="py-8 text-center">
                <h2 className="type-title text-2xl text-text-primary">Đã nhận yêu cầu tư vấn</h2>
                <p className="type-body mt-3 text-text-secondary">
                  Chúng tôi sẽ gọi <strong>{form.phone}</strong>
                  {chosen ? <> về gói <strong>{chosen.name}</strong></> : null}
                  . Bạn cũng có thể nhận email xác nhận tại <strong>{form.email.trim()}</strong>.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <Button variant="secondary" onClick={() => navigate("landing")}>Về trang chủ</Button>
                  <Button onClick={() => { send.reset(); setForm({ ...EMPTY, planId: form.planId }); setErrors({}) }}>Gửi yêu cầu khác</Button>
                </div>
              </div>
            ) : (
              <form noValidate onSubmit={(e) => { e.preventDefault(); submit() }} className="space-y-4">
                {chosen && (
                  <Banner tone="success">
                    Gói quan tâm: <b>{chosen.name}</b> ({formatVND(chosen.monthlyFee)}/tháng). Nhân viên sẽ tư vấn chi tiết khi gọi lại.
                  </Banner>
                )}
                {send.isError && (
                  <Banner>{send.error instanceof ApiError ? send.error.message : "Chưa gửi được yêu cầu. Hãy thử lại."}</Banner>
                )}
                <Field
                  label="Tên thương hiệu / quán"
                  value={form.brandName}
                  error={errors.brandName}
                  onChange={(e) => set("brandName", e.target.value)}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Họ tên người liên hệ"
                    autoComplete="name"
                    value={form.ownerFullName}
                    error={errors.ownerFullName}
                    onChange={(e) => set("ownerFullName", e.target.value)}
                  />
                  <Field
                    label="Số điện thoại"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    hint="Bắt buộc — AICOS gọi lại số này"
                    value={form.phone}
                    error={errors.phone}
                    onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))}
                  />
                </div>
                <Field
                  label="Email"
                  type="email"
                  autoComplete="email"
                  hint="Để gửi xác nhận / tài liệu tư vấn"
                  value={form.email}
                  error={errors.email}
                  onChange={(e) => set("email", e.target.value)}
                />
                <div>
                  <label htmlFor="consult-note" className="mb-1.5 block text-sm font-medium">
                    Ghi chú thêm <span className="font-normal text-text-secondary">(không bắt buộc)</span>
                  </label>
                  <textarea
                    id="consult-note"
                    rows={3}
                    maxLength={500}
                    value={form.note}
                    onChange={(e) => set("note", e.target.value)}
                    placeholder="Số chi nhánh dự kiến, khu vực, thời gian thuận tiện nghe máy…"
                    className="w-full resize-y rounded-[10px] border border-border bg-surface px-4 py-3 text-sm outline-none focus:border-terracotta"
                  />
                </div>
                <Button type="submit" loading={send.isPending} className="min-h-11 w-full">
                  Gửi yêu cầu tư vấn
                </Button>
                <p className="text-center text-xs text-text-secondary">
                  Đã có tài khoản quán?{" "}
                  <button type="button" className="underline underline-offset-2" onClick={() => navigate("login")}>
                    Đăng nhập
                  </button>
                </p>
              </form>
            )}
          </section>

          <aside aria-label="Các gói dịch vụ" className="rounded-[16px] bg-sand p-6">
            <h2 className="font-serif text-xl">Các gói dịch vụ</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Chọn gói bạn quan tâm (không bắt buộc). Thanh toán và mở tài khoản sau khi AICOS liên hệ và thống nhất.
            </p>
            <ul className="mt-4 space-y-3">
              {(plans.data ?? []).map((p) => {
                const on = form.planId === p.id
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => set("planId", on ? undefined : p.id)}
                      disabled={send.isSuccess}
                      className={`w-full rounded-[12px] border-2 bg-surface p-3 text-left transition-colors ${on ? "border-terracotta" : "border-transparent hover:border-border"}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium text-text-primary">{p.name}</span>
                        {on && <span className="text-xs font-medium text-terracotta">Quan tâm</span>}
                      </span>
                      <span className="block text-sm text-text-secondary">
                        {formatVND(p.monthlyFee)}/tháng · tối đa {p.maxBranches} chi nhánh
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </aside>
        </div>
      </div>
    </PublicPage>
  )
}
