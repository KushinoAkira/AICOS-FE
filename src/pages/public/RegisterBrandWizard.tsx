import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { QRCodeSVG } from "qrcode.react"
import type { Page } from "../../App"
import { PublicPage } from "../../components/PublicChrome"
import { PasswordMeter } from "../../components/PasswordStrength"
import { Banner, Button, Field, PasswordField } from "../../components/ui"
import { ApiError } from "../../lib/api/http"
import { publicApi, type Plan, type PlanPayment } from "../../lib/api/platform"
import { formatVND } from "../../lib/format"
import { useTr } from "../../i18n"
import { EMPTY_FORM, forgetPayment, readSavedPayment, savePayment, slugify, validateInfo, type Errors, type Form } from "../../lib/registerBrand"

type Step = "plan" | "info" | "pay" | "done"

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

function StepBar({ step, paid }: { step: Step; paid: boolean }) {
  const { tr } = useTr()
  const steps: { id: Step; label: string }[] = [
    { id: "plan", label: "Chọn gói" },
    { id: "info", label: "Thông tin quán" },
    ...(paid ? [{ id: "pay" as const, label: "Thanh toán" }] : []),
  ]
  const at = steps.findIndex((s) => s.id === step)
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label={tr("Các bước đăng ký")}>
      {steps.map((s, i) => (
        <li
          key={s.id}
          aria-current={s.id === step ? "step" : undefined}
          className={`rounded-full px-3 py-1 ${i === at ? "bg-terracotta text-white" : i < at || step === "done" ? "bg-sand text-text-primary" : "bg-sand/60 text-text-secondary"}`}
        >
          {i + 1}. {tr(s.label)}
        </li>
      ))}
    </ol>
  )
}

/** Self-serve registration: pick a plan, fill in the brand, pay the plan fee by bank transfer (payOS), and wait for AICOS to approve. */
export default function RegisterBrandWizard({ navigate, onConsult, initialPlanId }: { navigate: (p: Page) => void; onConsult: () => void; initialPlanId?: string }) {
  const { tr, lang } = useTr()
  const [step, setStep] = useState<Step>("plan")
  const [planId, setPlanId] = useState<string | undefined>(initialPlanId)
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [codeTouched, setCodeTouched] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [payment, setPayment] = useState<PlanPayment | null>(null)
  const plans = useQuery({ queryKey: ["public", "plans"], queryFn: publicApi.plans, retry: 1 })
  const plan: Plan | undefined = plans.data?.find((p) => p.id === planId)
  const needsPayment = (plan?.monthlyFee ?? 0) > 0

  useEffect(() => { window.scrollTo(0, 0) }, [step])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))
  const setBrandName = (name: string) => setForm((f) => ({ ...f, brandName: name, code: codeTouched ? f.code : slugify(name) }))

  const register = useMutation({
    mutationFn: (paymentReference?: string) =>
      publicApi.registerBrand({
        brandName: form.brandName.trim(), code: form.code, ownerFullName: form.ownerFullName.trim(), email: form.email.trim(), phone: form.phone,
        password: form.password, confirmPassword: form.confirmPassword, description: form.description.trim(), planId, paymentReference,
      }),
    onSuccess: () => { forgetPayment(); setStep("done") },
  })

  const createPayment = useMutation({
    mutationFn: (id: string) => publicApi.createPlanPayment(id),
    onSuccess: (p, id) => { savePayment(id, p); setPayment(p) },
  })

  const simulate = useMutation({ mutationFn: (reference: string) => publicApi.simulatePlanPaid(reference) })

  const status = useQuery({
    queryKey: ["public", "plan-payment", payment?.reference, planId],
    queryFn: () => publicApi.planPaymentStatus(payment!.reference, planId!),
    enabled: step === "pay" && !!payment && !!planId,
    refetchInterval: (q) => (q.state.data === undefined || q.state.data.status === "pending" ? 3000 : false),
    retry: 2,
  })
  const state = status.data?.status

  // Once the bank transfer arrived the registration is sent by itself, once.
  const sent = useRef(false)
  const { mutate: sendRegistration } = register
  useEffect(() => {
    if (step === "pay" && state === "paid" && payment && !sent.current) {
      sent.current = true
      sendRegistration(payment.reference)
    }
  }, [step, state, payment, sendRegistration])

  const submitInfo = () => {
    const found = validateInfo(form)
    setErrors(found)
    if (Object.keys(found).length > 0 || !planId) return
    if (!needsPayment) {
      register.mutate(undefined)
      return
    }
    sent.current = false
    register.reset()
    const saved = readSavedPayment(planId)
    if (saved) setPayment(saved)
    else { setPayment(null); createPayment.mutate(planId) }
    setStep("pay")
  }

  const newPaymentLink = () => {
    if (!planId) return
    forgetPayment()
    sent.current = false
    register.reset()
    setPayment(null)
    createPayment.mutate(planId)
  }

  return (
    <PublicPage navigate={navigate} uc="UC-05">
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-8">
        <h1 className="type-title text-4xl text-text-primary">{tr("Đăng ký quán trên AICOS")}</h1>

        <div className="mt-8"><StepBar step={step} paid={needsPayment || !plan} /></div>

        <section aria-label={tr("Đăng ký quán")} className="mt-6 rounded-[16px] border border-border bg-surface p-6">
          {step === "plan" && (
            <div>
              <h2 className="font-serif text-xl">{tr("Chọn gói dịch vụ")}</h2>
              {plans.isError && <Banner>{tr("Chưa tải được danh sách gói. Hãy tải lại trang.")}</Banner>}
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(plans.data ?? []).map((p) => {
                  const on = planId === p.id
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPlanId(p.id)}
                        className={`h-full w-full rounded-[12px] border-2 bg-surface p-4 text-left transition-colors ${on ? "border-terracotta" : "border-border hover:border-text-secondary"}`}
                      >
                        <span className="block font-medium text-text-primary">{p.name}</span>
                        <span className="mt-1 block text-lg font-semibold">{p.monthlyFee > 0 ? tr("{{fee}}/tháng", { fee: formatVND(p.monthlyFee) }) : tr("Miễn phí")}</span>
                        <span className="mt-1 block text-sm text-text-secondary">
                          {tr("Tối đa {{branches}} chi nhánh · {{users}} tài khoản nhân sự", { branches: p.maxBranches || tr("không giới hạn"), users: p.maxUsers || tr("không giới hạn") })}
                        </span>
                        {p.description && <span className="mt-1 block text-sm text-text-secondary">{p.description}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button onClick={() => setStep("info")} disabled={!plan} className="min-h-11">{tr("Tiếp tục")}</Button>
                <Button variant="secondary" onClick={onConsult} className="min-h-11">{tr("Cần tư vấn trước? Gửi yêu cầu để AICOS gọi lại")}</Button>
              </div>
            </div>
          )}

          {step === "info" && plan && (
            <form noValidate onSubmit={(e) => { e.preventDefault(); submitInfo() }} className="space-y-4">
              <Banner tone="success">
                {tr("Gói đã chọn:")} <b>{plan.name}</b> ({plan.monthlyFee > 0 ? tr("{{fee}}/tháng", { fee: formatVND(plan.monthlyFee) }) : tr("miễn phí")}).{" "}
                <button type="button" className="underline underline-offset-2" onClick={() => setStep("plan")}>{tr("Đổi gói")}</button>
              </Banner>
              {register.isError && <Banner>{errorText(register.error, tr("Chưa gửi được đăng ký. Hãy thử lại."))}</Banner>}
              <Field label={tr("Tên thương hiệu / quán")} value={form.brandName} error={errors.brandName && tr(errors.brandName)} onChange={(e) => setBrandName(e.target.value)} />
              <Field
                label={tr("Mã thương hiệu")}
                hint={tr("Dùng làm địa chỉ của quán, không đổi được sau này")}
                value={form.code}
                error={errors.code && tr(errors.code)}
                onChange={(e) => { setCodeTouched(true); set("code", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 50)) }}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tr("Họ tên chủ quán")} autoComplete="name" value={form.ownerFullName} error={errors.ownerFullName && tr(errors.ownerFullName)} onChange={(e) => set("ownerFullName", e.target.value)} />
                <Field
                  label={tr("Số điện thoại")}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  error={errors.phone && tr(errors.phone)}
                  onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))}
                />
              </div>
              <Field label={tr("Email đăng nhập")} type="email" autoComplete="email" value={form.email} error={errors.email && tr(errors.email)} onChange={(e) => set("email", e.target.value)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <PasswordField label={tr("Mật khẩu")} autoComplete="new-password" value={form.password} error={errors.password && tr(errors.password)} onChange={(e) => set("password", e.target.value)} />
                  <PasswordMeter password={form.password} />
                </div>
                <PasswordField label={tr("Nhập lại mật khẩu")} autoComplete="new-password" value={form.confirmPassword} error={errors.confirmPassword && tr(errors.confirmPassword)} onChange={(e) => set("confirmPassword", e.target.value)} />
              </div>
              <div>
                <label htmlFor="brand-description" className="mb-1.5 block text-sm font-medium">
                  {tr("Giới thiệu quán")} <span className="font-normal text-text-secondary">{tr("(không bắt buộc)")}</span>
                </label>
                <textarea
                  id="brand-description"
                  rows={3}
                  maxLength={500}
                  value={form.description}
                  onChange={(e) => set("description", e.target.value)}
                  className="w-full resize-y rounded-[10px] border border-border bg-surface px-4 py-3 text-sm outline-none focus:border-terracotta"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" onClick={() => setStep("plan")} className="min-h-11">{tr("Quay lại")}</Button>
                <Button type="submit" loading={register.isPending} className="min-h-11">
                  {needsPayment ? tr("Tiếp tục thanh toán") : tr("Gửi đăng ký")}
                </Button>
              </div>
            </form>
          )}

          {step === "pay" && plan && (
            <div>
              <h2 className="font-serif text-xl">{tr("Thanh toán phí gói {{plan}}", { plan: plan.name })}</h2>

              {createPayment.isPending && <p className="mt-4 text-sm text-text-secondary" role="status">{tr("Đang tạo mã thanh toán…")}</p>}
              {createPayment.isError && (
                <div className="mt-4 space-y-3">
                  <Banner>{errorText(createPayment.error, tr("Chưa tạo được mã thanh toán. Hãy thử lại."))}</Banner>
                  <div className="flex gap-3">
                    <Button variant="secondary" onClick={() => setStep("info")}>{tr("Quay lại")}</Button>
                    <Button onClick={newPaymentLink}>{tr("Thử lại")}</Button>
                  </div>
                </div>
              )}

              {payment && state !== "failed" && (
                <div className="mt-4 grid gap-6 sm:grid-cols-[240px_1fr]">
                  <div className="mx-auto rounded-[12px] border border-border bg-white p-3 shadow-sm" data-testid="plan-qr">
                    <QRCodeSVG
                      value={payment.qrPayload || payment.checkoutUrl}
                      size={216}
                      marginSize={2}
                      aria-label={tr("Mã QR chuyển khoản {{amount}}", { amount: formatVND(payment.amount) })}
                    />
                  </div>
                  <div className="space-y-3 text-sm">
                    <p>{tr("Quét mã bằng ứng dụng ngân hàng và chuyển đúng")} <b>{formatVND(payment.amount)}</b>. {tr("Nội dung chuyển khoản đã có sẵn trong mã.")}</p>
                    {state === "paid" ? (
                      <Banner tone="success">{register.isError ? tr("Đã nhận tiền.") : tr("Đã nhận tiền. Đang gửi đăng ký…")}</Banner>
                    ) : (
                      <p role="status" className="text-text-secondary">{tr("Đang chờ tiền về — trang tự cập nhật, không cần tải lại.")}</p>
                    )}
                    {payment.demo && state !== "paid" && (
                      <div className="rounded-[10px] bg-sand p-3">
                        <p>{tr("Máy này chưa cấu hình payOS nên đang ở chế độ demo.")}</p>
                        <Button variant="secondary" className="mt-2" loading={simulate.isPending} onClick={() => simulate.mutate(payment.reference)}>
                          {tr("Giả lập đã chuyển tiền")}
                        </Button>
                      </div>
                    )}
                    <p>
                      <a href={payment.checkoutUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{tr("Mở trang thanh toán payOS")}</a>
                      {" "}{tr("nếu không quét được mã.")}
                    </p>
                    <p className="text-text-secondary">
                      {tr("Giữ nguyên trang này cho đến khi đăng ký xong. Mã có hiệu lực đến {{time}}.", { time: new Date(payment.expiresAtUtc).toLocaleTimeString(lang === "en" ? "en-GB" : "vi-VN", { hour: "2-digit", minute: "2-digit" }) })}
                    </p>
                  </div>
                </div>
              )}

              {payment && state === "failed" && (
                <div className="mt-4 space-y-3">
                  <Banner>{tr("Mã thanh toán đã hủy hoặc hết hạn. Nếu bạn đã chuyển tiền, hãy liên hệ AICOS kèm mã")} <b>{payment.reference}</b>.</Banner>
                  <Button onClick={newPaymentLink}>{tr("Tạo mã mới")}</Button>
                </div>
              )}

              {register.isError && (
                <div className="mt-4 space-y-3">
                  <Banner>{errorText(register.error, tr("Đã nhận tiền nhưng chưa gửi được đăng ký."))} {tr("Khoản thanh toán được giữ lại, bạn không phải trả lại lần nữa.")}</Banner>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="secondary" onClick={() => setStep("info")}>{tr("Sửa thông tin")}</Button>
                    <Button onClick={() => payment && register.mutate(payment.reference)} loading={register.isPending}>{tr("Gửi lại đăng ký")}</Button>
                  </div>
                </div>
              )}

              {!register.isError && state !== "paid" && !createPayment.isError && (
                <div className="mt-6">
                  <Button variant="secondary" onClick={() => setStep("info")}>{tr("Quay lại sửa thông tin")}</Button>
                </div>
              )}
            </div>
          )}

          {step === "done" && (
            <div role="status" className="py-8 text-center">
              <h2 className="type-title text-2xl text-text-primary">{tr("Đã nhận đăng ký")}</h2>
              <p className="type-body mt-3 text-text-secondary">
                {needsPayment ? `${tr("AICOS đã nhận được phí gói.")} ` : ""}{tr("Chúng tôi sẽ duyệt đăng ký của")} <strong>{form.brandName.trim()}</strong> {tr("và gửi email tới")} <strong>{form.email.trim()}</strong>.{" "}
                {tr("Sau khi được duyệt, bạn đăng nhập bằng email và mật khẩu vừa tạo.")}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Button variant="secondary" onClick={() => navigate("landing")}>{tr("Về trang chủ")}</Button>
                <Button onClick={() => navigate("login")}>{tr("Đến trang đăng nhập")}</Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </PublicPage>
  )
}
