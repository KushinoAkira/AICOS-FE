import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import type { Page } from "../../App"
import { PublicPage } from "../../components/PublicChrome"
import PlanCards from "../../components/PlanCards"
import { PasswordMeter } from "../../components/PasswordStrength"
import { Banner, Button, Field, PasswordField } from "../../components/ui"
import { ApiError } from "../../lib/api/http"
import { publicApi, type Plan, type PlanPayment } from "../../lib/api/platform"
import { formatVND } from "../../lib/format"
import { EMPTY_FORM, forgetPayment, readSavedPayment, savePayment, slugify, validateInfo, type Errors, type Form } from "../../lib/registerBrand"

type Step = "plan" | "info" | "code" | "pay" | "done"

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

function StepBar({ step, paid }: { step: Step; paid: boolean }) {
  const steps: { id: Step; label: string }[] = [
    { id: "plan", label: "Chọn gói" },
    { id: "info", label: "Thông tin quán" },
    { id: "code", label: "Xác thực email" },
    ...(paid ? [{ id: "pay" as const, label: "Thanh toán" }] : []),
  ]
  const at = steps.findIndex((s) => s.id === step)
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Các bước đăng ký">
      {steps.map((s, i) => (
        <li
          key={s.id}
          aria-current={s.id === step ? "step" : undefined}
          className={`rounded-full px-3 py-1 ${i === at ? "bg-terracotta text-white" : i < at || step === "done" ? "bg-sand text-text-primary" : "bg-sand/60 text-text-secondary"}`}
        >
          {i + 1}. {s.label}
        </li>
      ))}
    </ol>
  )
}

/** Self-serve registration: pick a plan, fill in the brand, pay the plan fee by bank transfer (payOS), and wait for AICOS to approve. */
export default function RegisterBrandWizard({ navigate, onConsult, initialPlanId }: { navigate: (p: Page) => void; onConsult: () => void; initialPlanId?: string }) {
  const [step, setStep] = useState<Step>("plan")
  const [planId, setPlanId] = useState<string | undefined>(initialPlanId)
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [codeTouched, setCodeTouched] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [payment, setPayment] = useState<PlanPayment | null>(null)
  const [registrationId, setRegistrationId] = useState<string | null>(null)
  const [otp, setOtp] = useState("")
  const [otpError, setOtpError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const sent = useRef(false)
  const plans = useQuery({ queryKey: ["public", "plans"], queryFn: publicApi.plans, retry: 1 })
  const plan: Plan | undefined = plans.data?.find((p) => p.id === planId)
  const needsPayment = (plan?.monthlyFee ?? 0) > 0
  // payOS sends the payer back here after paying; the registration is already saved, so this tab only says so.
  const returnedFromPayOs = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("planPayment")

  useEffect(() => { window.scrollTo(0, 0) }, [step])
  useEffect(() => {
    if (cooldown <= 0) return
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => window.clearTimeout(t)
  }, [cooldown])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))
  const setBrandName = (name: string) => setForm((f) => ({ ...f, brandName: name, code: codeTouched ? f.code : slugify(name) }))

  // The owner's email is verified with a code before anything is saved.
  const sendCode = useMutation({
    mutationFn: () => publicApi.sendBrandRegistrationCode({ email: form.email.trim(), ownerFullName: form.ownerFullName.trim(), brandCode: form.code }),
    onSuccess: (r) => { setOtp(""); setOtpError(null); setCooldown(r.resendAfterSeconds || 60); setStep("code") },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "tenant.duplicate_code") setErrors((f) => ({ ...f, code: e.message }))
      else if (e instanceof ApiError && e.code === "user.duplicate_email") setErrors((f) => ({ ...f, email: e.message }))
    },
  })

  // The registration is saved first (a paid plan is marked "pay later"); the plan fee is paid after that and attached to it.
  const register = useMutation({
    mutationFn: () =>
      publicApi.registerBrand({
        brandName: form.brandName.trim(), code: form.code, ownerFullName: form.ownerFullName.trim(), email: form.email.trim(), phone: form.phone,
        password: form.password, confirmPassword: form.confirmPassword, verificationCode: otp,
        description: form.description.trim(), planId, payLater: needsPayment,
      }),
    onSuccess: (r) => {
      if (!needsPayment || !planId) { setStep("done"); return }
      setRegistrationId(r.id)
      sent.current = false
      attach.reset()
      const saved = readSavedPayment(planId)
      if (saved) { setPayment(saved); sendPayTab(saved) }
      else { setPayment(null); createPayment.mutate(planId) }
      setStep("pay")
    },
    onError: (e) => {
      sendPayTab(null)
      if (e instanceof ApiError && e.status === 400) setOtpError(e.message)
    },
  })

  const attach = useMutation({
    mutationFn: (paymentReference: string) => publicApi.attachBrandPayment({ registrationId: registrationId!, email: form.email.trim(), paymentReference }),
    onSuccess: () => { forgetPayment(); setStep("done") },
  })

  // The payOS page opens in a second tab: this tab waits for the money. The blank tab is opened
  // inside the click, so the browser does not block it, and sent to the payOS link once that exists.
  const payTab = useRef<Window | null>(null)
  const openPayTab = () => {
    try { payTab.current = window.open("", "_blank") } catch { payTab.current = null }
  }
  const sendPayTab = (p: PlanPayment | null) => {
    const tab = payTab.current
    payTab.current = null
    if (!tab || tab.closed) return
    if (p && !p.demo) tab.location.href = p.checkoutUrl
    else tab.close()
  }

  const createPayment = useMutation({
    mutationFn: (id: string) => publicApi.createPlanPayment(id),
    onSuccess: (p, id) => { savePayment(id, p); setPayment(p); sendPayTab(p) },
    onError: () => sendPayTab(null),
  })

  const simulate = useMutation({ mutationFn: (reference: string) => publicApi.simulatePlanPaid(reference) })

  const status = useQuery({
    queryKey: ["public", "plan-payment", payment?.reference, planId],
    queryFn: () => publicApi.planPaymentStatus(payment!.reference, planId!),
    enabled: step === "pay" && !!payment && !!planId,
    refetchInterval: (q) => (q.state.data === undefined || q.state.data.status === "pending" ? 3000 : false),
    refetchIntervalInBackground: true,
    retry: 2,
  })
  const state = status.data?.status

  // Once the bank transfer arrived it is attached to the saved registration, once.
  const { mutate: sendPayment } = attach
  useEffect(() => {
    if (step === "pay" && state === "paid" && payment && registrationId && !sent.current) {
      sent.current = true
      sendPayment(payment.reference)
    }
  }, [step, state, payment, registrationId, sendPayment])

  // The server is told which payOS order belongs to the saved registration, so it links the payment even if this tab is closed or in the background.
  const noted = useRef("")
  useEffect(() => {
    if (step !== "pay" || !payment || !registrationId) return
    const key = `${registrationId}:${payment.reference}`
    if (noted.current === key) return
    noted.current = key
    publicApi.notePaymentLink({ registrationId, email: form.email.trim(), paymentReference: payment.reference }).catch(() => { noted.current = "" })
  }, [step, payment, registrationId, form.email])

  const submitInfo = () => {
    const found = validateInfo(form)
    setErrors(found)
    if (Object.keys(found).length > 0 || !planId) return
    sendCode.mutate()
  }

  const submitCode = () => {
    if (!/^\d{6}$/.test(otp)) { setOtpError("Nhập mã gồm 6 chữ số"); return }
    setOtpError(null)
    if (needsPayment) openPayTab()
    register.mutate()
  }

  const newPaymentLink = () => {
    if (!planId) return
    forgetPayment()
    sent.current = false
    attach.reset()
    setPayment(null)
    openPayTab()
    createPayment.mutate(planId)
  }

  return (
    <PublicPage navigate={navigate} uc="UC-05">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
        <h1 className="type-title text-4xl text-text-primary">Đăng ký quán trên AICOS</h1>

        <div className="mt-8"><StepBar step={step} paid={needsPayment || !plan} /></div>

        <section aria-label="Đăng ký quán" className="mt-6 rounded-[16px] border border-border bg-surface p-6">
          {step === "plan" && (
            <div>
              <h2 className="font-serif text-2xl">Chọn gói dịch vụ</h2>
              <p className="mt-1 text-sm text-text-secondary">Bắt đầu bằng gói phù hợp với quy mô quán. Bạn có thể nâng cấp bất cứ lúc nào.</p>
              {returnedFromPayOs && (
                <Banner tone="success">Đã ghi nhận bước thanh toán. Hãy quay lại tab đăng ký trước đó để hoàn tất. Tab này có thể đóng.</Banner>
              )}
              {plans.isError && <Banner>Chưa tải được danh sách gói. Hãy tải lại trang.</Banner>}
              <PlanCards plans={plans.data ?? []} onPick={(id) => { setPlanId(id); setStep("info") }} />
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button variant="secondary" onClick={onConsult} className="min-h-11">Cần tư vấn trước? Gửi yêu cầu để AICOS gọi lại</Button>
              </div>
            </div>
          )}

          {step === "info" && plan && (
            <form noValidate onSubmit={(e) => { e.preventDefault(); submitInfo() }} className="space-y-4">
              <Banner tone="success">
                Gói đã chọn: <b>{plan.name}</b> ({plan.monthlyFee > 0 ? `${formatVND(plan.monthlyFee)}/tháng` : "miễn phí"}).{" "}
                <button type="button" className="underline underline-offset-2" onClick={() => setStep("plan")}>Đổi gói</button>
              </Banner>
              {sendCode.isError && !(sendCode.error instanceof ApiError && (sendCode.error.code === "tenant.duplicate_code" || sendCode.error.code === "user.duplicate_email")) && <Banner>{errorText(sendCode.error, "Chưa gửi được mã xác thực. Hãy thử lại.")}</Banner>}
              <Field label="Tên thương hiệu / quán" value={form.brandName} error={errors.brandName} onChange={(e) => setBrandName(e.target.value)} />
              <Field
                label="Mã thương hiệu"
                hint="Dùng làm địa chỉ của quán, không đổi được sau này"
                value={form.code}
                error={errors.code}
                onChange={(e) => { setCodeTouched(true); set("code", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 50)) }}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Họ tên chủ quán" autoComplete="name" value={form.ownerFullName} error={errors.ownerFullName} onChange={(e) => set("ownerFullName", e.target.value)} />
                <Field
                  label="Số điện thoại"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  error={errors.phone}
                  onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))}
                />
              </div>
              <Field label="Email đăng nhập" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={(e) => set("email", e.target.value)} />
              <div>
                <PasswordField label="Mật khẩu" autoComplete="new-password" value={form.password} error={errors.password} onChange={(e) => set("password", e.target.value)} />
                <PasswordMeter password={form.password} />
              </div>
              <PasswordField label="Nhập lại mật khẩu" autoComplete="new-password" value={form.confirmPassword} error={errors.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} />
              <div>
                <label htmlFor="brand-description" className="mb-1.5 block text-sm font-medium">
                  Giới thiệu quán <span className="font-normal text-text-secondary">(không bắt buộc)</span>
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
                <Button type="button" variant="secondary" onClick={() => setStep("plan")} className="min-h-11">Quay lại</Button>
                <Button type="submit" loading={sendCode.isPending} className="min-h-11">Gửi mã xác thực</Button>
              </div>
            </form>
          )}

          {step === "code" && plan && (
            <form noValidate onSubmit={(e) => { e.preventDefault(); submitCode() }} className="space-y-4">
              <h2 className="font-serif text-xl">Xác thực email</h2>
              <p className="text-sm text-text-secondary">Mã gồm 6 chữ số đã được gửi tới <b>{form.email.trim()}</b>. Mã có hiệu lực trong 10 phút.</p>
              {register.isError && !otpError && <Banner>{errorText(register.error, "Chưa gửi được đăng ký. Hãy thử lại.")}</Banner>}
              <Field
                label="Mã xác thực"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                error={otpError ?? undefined}
                onChange={(e) => { setOtp(e.target.value.replace(/\D/g, "").slice(0, 6)); setOtpError(null) }}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" onClick={() => setStep("info")} className="min-h-11">Quay lại</Button>
                <Button type="submit" loading={register.isPending} className="min-h-11">{needsPayment ? "Xác nhận và thanh toán" : "Xác nhận và gửi đăng ký"}</Button>
                <Button type="button" variant="secondary" disabled={cooldown > 0 || sendCode.isPending} onClick={() => sendCode.mutate()} className="min-h-11">
                  {cooldown > 0 ? `Gửi lại mã (${cooldown}s)` : "Gửi lại mã"}
                </Button>
              </div>
              {sendCode.isError && <Banner>{errorText(sendCode.error, "Chưa gửi lại được mã. Hãy thử lại.")}</Banner>}
            </form>
          )}

          {step === "pay" && plan && (
            <div>
              <h2 className="font-serif text-xl">Thanh toán phí gói {plan.name}</h2>

              {createPayment.isPending && <p className="mt-4 text-sm text-text-secondary" role="status">Đang tạo mã thanh toán…</p>}
              {createPayment.isError && (
                <div className="mt-4 space-y-3">
                  <Banner>{errorText(createPayment.error, "Chưa tạo được mã thanh toán. Hãy thử lại.")}</Banner>
                  <div className="flex gap-3">
                    <Button variant="secondary" onClick={() => setStep("info")}>Quay lại</Button>
                    <Button onClick={newPaymentLink}>Thử lại</Button>
                  </div>
                </div>
              )}

              {payment && state !== "failed" && (
                <div className="mt-4 space-y-4 text-sm" data-testid="plan-pay">
                  <p>
                    Phí gói là <b>{formatVND(payment.amount)}</b>. Đăng ký của bạn đã được lưu. Trang thanh toán payOS đã mở ở tab mới, hãy chuyển khoản tại đó. Tab này tự cập nhật khi tiền về.
                  </p>
                  <a
                    href={payment.checkoutUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center justify-center rounded-full bg-terracotta px-6 text-sm font-semibold text-white hover:opacity-90"
                  >
                    Mở trang thanh toán payOS
                  </a>
                  {state === "paid" ? (
                    <Banner tone="success">{attach.isError ? "Đã nhận tiền." : "Đã nhận tiền. Đang ghi nhận vào đăng ký…"}</Banner>
                  ) : (
                    <p role="status" className="text-text-secondary">Đang chờ tiền về — trang tự cập nhật, không cần tải lại.</p>
                  )}
                  {payment.demo && state !== "paid" && (
                    <div className="rounded-[10px] bg-sand p-3">
                      <p>Máy này chưa cấu hình payOS nên đang ở chế độ dùng thử.</p>
                      <Button variant="secondary" className="mt-2" loading={simulate.isPending} onClick={() => simulate.mutate(payment.reference)}>
                        Giả lập đã chuyển tiền
                      </Button>
                    </div>
                  )}
                  <p className="text-text-secondary">
                    Mã có hiệu lực đến {new Date(payment.expiresAtUtc).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}.
                  </p>
                </div>
              )}

              {payment && state === "failed" && (
                <div className="mt-4 space-y-3">
                  <Banner>Mã thanh toán đã hủy hoặc hết hạn. Nếu bạn đã chuyển tiền, hãy liên hệ AICOS kèm mã <b>{payment.reference}</b>.</Banner>
                  <Button onClick={newPaymentLink}>Tạo mã mới</Button>
                </div>
              )}

              {attach.isError && (
                <div className="mt-4 space-y-3">
                  <Banner>{errorText(attach.error, "Đã nhận tiền nhưng chưa ghi nhận được vào đăng ký.")} Khoản thanh toán được giữ lại, bạn không phải trả lại lần nữa.</Banner>
                  <div className="flex flex-wrap gap-3">
                    <Button onClick={() => payment && attach.mutate(payment.reference)} loading={attach.isPending}>Ghi nhận lại</Button>
                  </div>
                </div>
              )}

              {!attach.isError && state !== "paid" && !createPayment.isError && (
                <div className="mt-6">
                  <Button variant="secondary" onClick={() => setStep("info")}>Quay lại sửa thông tin</Button>
                </div>
              )}
            </div>
          )}

          {step === "done" && (
            <div role="status" className="py-8 text-center">
              <h2 className="type-title text-2xl text-text-primary">Đã nhận đăng ký</h2>
              <p className="type-body mt-3 text-text-secondary">
                {needsPayment ? "Phí gói đã được thu qua payOS. " : ""}Chúng tôi sẽ duyệt đăng ký của <strong>{form.brandName.trim()}</strong> và gửi email tới <strong>{form.email.trim()}</strong>.
                {needsPayment ? "Sau khi AICOS duyệt và ghi nhận khoản thanh toán, bạn đăng nhập được bằng email và mật khẩu vừa tạo." : "Sau khi được duyệt, bạn đăng nhập bằng email và mật khẩu vừa tạo."}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Button variant="secondary" onClick={() => navigate("landing")}>Về trang chủ</Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </PublicPage>
  )
}
