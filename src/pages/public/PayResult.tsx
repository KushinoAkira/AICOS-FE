import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useNavigate, useSearchParams } from "react-router"
import type { Page } from "../../App"
import { PublicPage } from "../../components/PublicChrome"
import { Button } from "../../components/ui"
import { useAuth } from "../../context/AuthContext"
import { ordersApi } from "../../lib/api/orders"
import { getActiveBrandSlug } from "../../lib/brand"
import { pathFor } from "../../router/pages"

type State = "paid" | "pending" | "failed" | "invalid"
const STATE_OF: Record<string, State> = { Paid: "paid", Pending: "pending", Failed: "failed" }
const TEXT: Record<State, { title: string; body: string; tone: string; mark: string }> = {
  paid: { title: "Thanh toán thành công", body: "Quán đã nhận tiền và đang chuẩn bị đơn của bạn.", tone: "bg-success-bg text-state-success", mark: "✓" },
  pending: { title: "Đang chờ xác nhận thanh toán", body: "Cổng thanh toán chưa báo kết quả. Nếu bạn đã chuyển tiền, đơn sẽ tự cập nhật sau ít phút.", tone: "bg-pending-bg text-[#8A5A2B]", mark: "…" },
  failed: { title: "Chưa thanh toán được", body: "Giao dịch đã hủy hoặc không thành công. Bạn chưa bị trừ tiền — có thể quay lại trang đặt món để thanh toán lại.", tone: "bg-danger-bg text-state-danger", mark: "!" },
  invalid: { title: "Không tìm thấy giao dịch", body: "Đường dẫn trả về không hợp lệ hoặc đã hết hạn. Quay lại đơn của bạn để kiểm tra hoặc thanh toán lại.", tone: "bg-danger-bg text-state-danger", mark: "?" },
}

const PAY_RETURN_KEY = "aicos.payReturnTo"

/** Same-origin path saved before leaving for the gateway; null when missing or unsafe. */
function takePayReturnTo(): string | null {
  try {
    const raw = sessionStorage.getItem(PAY_RETURN_KEY)
    sessionStorage.removeItem(PAY_RETURN_KEY)
    if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("://")) return null
    return raw
  } catch {
    return null
  }
}

function ordersPath(): string {
  const slug = getActiveBrandSlug()
  return slug ? pathFor("customer-tracking", { tenantSlug: slug }) : pathFor("customer-shops")
}

/**
 * Where a gateway with its own payment page (payOS) sends the customer back.
 * The query string is only a hint: a signed-in customer's payment is asked again from the server.
 * Cancel / fail: prefer the page they left (e.g. /caphenha/menu), not marketing home and not a fake /thanh-toan tenant.
 */
export default function PayResult({ navigate }: { navigate: (p: Page) => void }) {
  const [params] = useSearchParams()
  const routerNavigate = useNavigate()
  const { isAuthenticated, user, role } = useAuth()
  const paymentId = params.get("paymentId") ?? ""
  const hinted: State = (["paid", "pending", "failed"] as const).find((s) => s === params.get("status")) ?? "invalid"
  const check = useQuery({
    queryKey: ["payment-state", paymentId],
    queryFn: () => ordersApi.paymentState(paymentId),
    enabled: isAuthenticated && !!paymentId && hinted !== "invalid",
    refetchInterval: (q) => (q.state.data === "Pending" ? 5000 : false),
    retry: false,
  })
  const state: State = check.data ? STATE_OF[check.data] ?? hinted : hinted
  const t = TEXT[state]
  const reason = state === "failed" ? params.get("reason") : null
  const retry = state === "failed" || state === "invalid"
  // Read once on mount: cancel returns to the page left for payOS (e.g. /caphenha/menu), not /thanh-toan/*.
  const [backTo] = useState(() => takePayReturnTo())
  const goBack = () => routerNavigate(backTo ?? ordersPath(), { replace: true })

  // After cancel/fail, bounce back to the page they paid from (menu/orders), keeping the real brand slug.
  useEffect(() => {
    if (!retry || !isAuthenticated || role !== "customer") return
    const id = window.setTimeout(goBack, 1200)
    return () => window.clearTimeout(id)
    // one-shot bounce after cancel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retry, isAuthenticated, role])

  return (
    <PublicPage navigate={navigate} uc="UC-PAY">
      <section className="mx-auto flex max-w-lg flex-col items-center px-4 py-16 text-center sm:py-24" aria-live="polite">
        <span aria-hidden className={`grid h-16 w-16 place-items-center rounded-full font-serif text-3xl ${t.tone}`}>{t.mark}</span>
        <h1 className="mt-6 font-serif text-3xl text-text-primary">{t.title}</h1>
        <p className="mt-3 text-text-secondary">{t.body}</p>
        {reason && <p className="mt-2 text-sm text-text-secondary">Lý do từ cổng thanh toán: {reason}</p>}
        {state === "paid" && role === "customer" && user?.email && (
          <p className="mt-2 text-sm text-text-secondary">
            Hóa đơn sẽ được gửi tới email <b className="text-text-primary">{user.email}</b>.
          </p>
        )}
        {check.isFetching && <p className="mt-2 text-sm text-text-secondary">Đang kiểm tra lại với cổng thanh toán…</p>}
        {retry && isAuthenticated && role === "customer" && (
          <p className="mt-2 text-sm text-text-secondary">Đang đưa bạn về trang trước…</p>
        )}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {retry ? (
            isAuthenticated ? (
              <Button onClick={goBack}>Quay lại trang trước</Button>
            ) : (
              <Button
                onClick={() => {
                  sessionStorage.setItem("aicos.returnTo", backTo ?? ordersPath())
                  navigate("auth-customer-login")
                }}
              >
                Đăng nhập để thanh toán lại
              </Button>
            )
          ) : isAuthenticated ? (
            <Button onClick={() => routerNavigate(ordersPath(), { replace: true })}>Đơn của bạn</Button>
          ) : (
            <Button onClick={() => navigate("auth-customer-login")}>Đăng nhập để xem đơn</Button>
          )}
          {state === "pending" && isAuthenticated && (
            <Button variant="secondary" loading={check.isFetching} onClick={() => void check.refetch()}>
              Kiểm tra lại
            </Button>
          )}
          {!retry && (
            <Button variant="secondary" onClick={() => navigate("landing")}>
              Về trang chủ
            </Button>
          )}
        </div>
      </section>
    </PublicPage>
  )
}
