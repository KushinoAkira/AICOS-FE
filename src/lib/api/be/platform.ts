import { http } from "../http"
import type { BrandCard, BrandPublic, ContactInput, Lead, PlanPayment, PlanPaymentState, PlanPaymentStatus, RegisterBrandInput, AttachBrandPaymentInput, HealthItem, PaymentProvider, Plan, PlatformAuditEntry, ProviderInput, RevenuePoint, RevenueReport, Subscription, SubscriptionPaymentInput, Tenant, TenantInput, TenantStatus } from "../platform"
import { bool, itemsOf, num, randomPassword, rec, recs, str, unsupported, type Raw } from "./util"

/** Real backend, SuperAdmin side (reference section 1 "Nền tảng", section 6 providers). Ids of subscriptions are tenant ids. */
const ID = "/identity"

const toTenant = (t: Raw): Tenant => ({
  id: str(t.id), name: str(t.name), slug: str(t.code), planId: str(t.planId), planName: str(t.planName) || undefined, status: str(t.status, "Active") as TenantStatus,
  branchCount: num(t.branchCount ?? t.activeBranches), createdAtUtc: str(t.createdAtUtc), logoUrl: str(t.logoUrl) || undefined,
  applicantName: str(t.ownerName) || undefined, applicantEmail: str(t.ownerEmail) || undefined, applicantPhone: str(t.ownerPhone) || undefined, rejectReason: str(t.reviewNote) || undefined,
  requestedPlanId: str(t.requestedPlanId) || undefined, paymentClaimReference: str(t.paymentClaimReference) || undefined,
  paymentPaidAtUtc: str(t.paymentPaidAtUtc) || undefined, paymentReceivedAmount: t.paymentReceivedAmount == null ? undefined : num(t.paymentReceivedAmount), paymentTransactionRef: str(t.paymentTransactionRef) || undefined,
})

const toLead = (m: Raw): Lead => ({
  id: str(m.id), name: str(m.fullName), email: str(m.email), phone: str(m.phone) || undefined, topic: str(m.subject) || undefined, message: str(m.message),
  status: str(m.status) === "Handled" ? "Handled" : "New", createdAtUtc: str(m.createdAtUtc), handledAtUtc: str(m.handledAtUtc) || undefined, note: str(m.note) || undefined,
})

/** First day of a YYYY-MM month (UTC), and the last moment of the last month. */
const monthStart = (ym: string) => `${ym}-01T00:00:00Z`
const monthEnd = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y!, m!, 1) - 1).toISOString() }

const toPlan = (p: Raw): Plan => ({
  id: str(p.id), name: str(p.name), monthlyFee: num(p.fee), billingCycle: str(p.billingPeriod, "Monthly") as Plan["billingCycle"],
  maxBranches: num(p.maxBranches), maxUsers: num(p.maxStaffAccounts), maxTablesPerBranch: num(p.maxTablesPerBranch), tier: str(p.tier) || undefined, description: str(p.description) || undefined,
  isActive: p.isActive === undefined ? undefined : bool(p.isActive), subscribers: num(p.subscribers),
})

const planBody = (b: Omit<Plan, "id">) => ({
  name: b.name, tier: b.tier || b.name, fee: b.monthlyFee, billingPeriod: b.billingCycle, maxBranches: b.maxBranches || null, maxStaffAccounts: b.maxUsers || null, maxTablesPerBranch: b.maxTablesPerBranch || null, description: b.description || null,
})

const toProvider = (p: Raw): PaymentProvider => ({
  id: str(p.id), code: str(p.code), name: str(p.displayName) || str(p.code), mode: str(p.mode).toLowerCase() === "sandbox" ? "sandbox" : "mock", enabled: bool(p.isEnabled),
  merchantId: str(p.merchantId) || undefined, callbackUrl: str(p.callbackUrl) || undefined, hasApiKey: bool(p.hasApiKey), apiKeyHint: str(p.apiKeyHint) || undefined, hasSecretKey: bool(p.hasSecretKey),
})

const providerBody = (b: ProviderInput) => ({
  displayName: b.displayName.trim(), mode: b.mode === "sandbox" ? "Sandbox" : "Mock", merchantId: b.merchantId.trim() || null, callbackUrl: b.callbackUrl.trim() || null,
  apiKey: b.apiKey.trim() || null, secretKey: b.secretKey.trim() || null,
})

function toSubscription(s: Raw): Subscription {
  const health = str(s.health)
  return {
    id: str(s.tenantId) || str(s.id), tenantId: str(s.tenantId), tenantName: str(s.tenantName), planId: str(s.planId),
    status: str(s.tenantStatus) === "Suspended" ? "Suspended" : health === "Overdue" || health === "GracePeriod" ? "PastDue" : "Active",
    tenantStatus: (str(s.tenantStatus) || undefined) as TenantStatus | undefined,
    paymentStatus: str(s.paymentStatus) === "Paid" ? "Paid" : "Unpaid", renewsAtUtc: str(s.periodEndUtc),
    overdueDays: Math.max(0, -num(s.daysUntilRenewal)), outstanding: num(s.outstanding),
  }
}

export const bePlatformApi = {
  tenants: async () => recs(itemsOf(await http.get<Raw[]>(`${ID}/tenants`, { query: { pageSize: 100 } }))).map(toTenant),
  createTenant: async (b: TenantInput) =>
    toTenant(rec(await http.post<Raw>(`${ID}/tenants`, {
      name: b.name, code: b.slug, planId: b.planId,
      firstAdmin: { fullName: b.adminName, email: b.adminEmail, phone: b.adminPhone ?? "", password: b.adminPassword || randomPassword() },
    }))),
  setTenantStatus: async (id: string, status: TenantStatus) => toTenant(rec(await http.patch<Raw>(`${ID}/tenants/${id}/status`, { status }))),
  approveTenant: async (id: string) => toTenant(rec(await http.post<Raw>(`${ID}/tenants/${id}/approve`, {}))),
  rejectTenant: async (id: string, reason: string) => toTenant(rec(await http.post<Raw>(`${ID}/tenants/${id}/reject`, { reason }))),
  reconcileTenantPayment: async (id: string, paymentReference: string) => toTenant(rec(await http.post<Raw>(`${ID}/tenants/${id}/payment/reconcile`, { paymentReference: paymentReference.trim() || null }))),
  plans: async () => recs(itemsOf(await http.get<Raw[]>(`${ID}/subscription-plans`))).map(toPlan),
  createPlan: async (b: Omit<Plan, "id">) => toPlan(rec(await http.post<Raw>(`${ID}/subscription-plans`, planBody(b)))),
  updatePlan: async (id: string, b: Omit<Plan, "id">) => toPlan(rec(await http.put<Raw>(`${ID}/subscription-plans/${id}`, planBody(b)))),
  setPlanActive: async (id: string, isActive: boolean) => toPlan(rec(await http.patch<Raw>(`${ID}/subscription-plans/${id}/status`, { isActive }))),
  subscriptions: async () => recs(itemsOf(await http.get<Raw[]>(`${ID}/subscriptions`, { query: { pageSize: 100 } }))).map(toSubscription),
  async changeSubscription(id: string, b: { planId?: string; suspend?: boolean }): Promise<Subscription> {
    if (b.planId) await http.post<Raw>(`${ID}/tenants/${id}/subscription`, { planId: b.planId, startDate: new Date().toISOString() })
    if (b.suspend) await http.patch<Raw>(`${ID}/tenants/${id}/status`, { status: "Suspended" })
    const found = (await bePlatformApi.subscriptions()).find((s) => s.id === id)
    return found ?? unsupported("đọc lại thuê bao sau khi đổi")
  },
  async recordPayment(id: string, b: SubscriptionPaymentInput): Promise<void> {
    await http.post<Raw>(`${ID}/tenants/${id}/subscription/payments`, { amount: b.amount, method: b.method, reference: b.reference.trim() || null })
  },
  providers: async (): Promise<PaymentProvider[]> => recs(itemsOf(await http.get<Raw[]>("/payments/providers"))).map(toProvider),
  createProvider: async (code: string, b: ProviderInput) => toProvider(rec(await http.post<Raw>("/payments/providers", { code, ...providerBody(b) }))),
  updateProvider: async (id: string, b: ProviderInput) => toProvider(rec(await http.put<Raw>(`/payments/providers/${id}`, providerBody(b)))),
  setProviderEnabled: async (id: string, enabled: boolean) => toProvider(rec(await http.patch<Raw>(`/payments/providers/${id}/status`, { isEnabled: enabled }))),
  async health(): Promise<HealthItem[]> {
    const raw = await http.get<Raw | Raw[]>("/platform/health")
    const list = Array.isArray(raw) ? raw : recs(rec(raw).services ?? rec(raw).items ?? rec(raw).checks)
    const now = (!Array.isArray(raw) && str(rec(raw).checkedAtUtc)) || new Date().toISOString()
    return recs(list).map((h) => ({
      name: str(h.name) || str(h.service), status: (["Up", "Degraded", "Down"].find((s) => s === str(h.status)) ?? (str(h.status).toLowerCase() === "healthy" ? "Up" : "Down")) as HealthItem["status"],
      latencyMs: Math.round(num(h.latencyMs ?? h.responseTimeMs)), checkedAtUtc: str(h.checkedAtUtc) || now,
    }))
  },
  async revenue(): Promise<RevenuePoint[]> {
    const raw = rec(await http.get<Raw>(`${ID}/platform/revenue`))
    return recs(raw.byMonth).map((r) => ({ month: str(r.month), revenue: num(r.amount) }))
  },
  async revenueReport(from: string, to: string): Promise<RevenueReport> {
    const raw = rec(await http.get<Raw>(`${ID}/platform/revenue`, { query: { from: monthStart(from), to: monthEnd(to) } }))
    return {
      total: num(raw.total),
      byMonth: recs(raw.byMonth).map((r) => ({ month: str(r.month), revenue: num(r.amount) })),
      byPlan: recs(raw.byPlan).map((p) => ({ planName: str(p.planName), amount: num(p.amount), payments: num(p.payments) })),
    }
  },
  deleteTenant: async (id: string, reason = "") => { await http.delete<void>(`${ID}/tenants/${id}`, { query: reason.trim() ? { reason: reason.trim() } : {} }) },
  deletePlan: async (id: string) => { await http.delete<void>(`${ID}/subscription-plans/${id}`) },
  leads: async () => recs(itemsOf(await http.get<Raw[]>(`${ID}/contact-messages`, { query: { pageSize: 100 } }))).map(toLead),
  handleLead: async (id: string, note: string) => toLead(rec(await http.post<Raw>(`${ID}/contact-messages/${id}/handled`, { note: note.trim() || null }))),
  async audit(): Promise<PlatformAuditEntry[]> {
    return recs(itemsOf(await http.get<Raw[]>(`${ID}/audit-logs`, { query: { pageSize: 100 } }))).map((a) => ({
      id: str(a.id), at: str(a.createdAtUtc) || str(a.occurredAtUtc) || str(a.at), actor: str(a.actorName) || str(a.actorEmail) || str(a.actor),
      action: str(a.action), target: str(a.target) || str(a.entityName) || str(a.entityType),
    }))
  },
}

const TOPIC_LABEL: Record<ContactInput["topic"], string> = { consult: "Tư vấn chọn gói", demo: "Xem demo", pricing: "Bảng giá", support: "Hỗ trợ", other: "Khác" }

/** Anonymous endpoints. */
export const bePublicApi = {
  plans: async () => recs(itemsOf(await http.get<Raw[]>(`${ID}/public/subscription-plans`, { anonymous: true }))).map(toPlan),
  async brand(slug: string): Promise<BrandPublic> {
    const b = rec(await http.get<Raw>(`${ID}/public/brands/${encodeURIComponent(slug)}`, { anonymous: true }))
    return { name: str(b.name), slug: str(b.code), status: "Active", logoUrl: str(b.logoUrl) || undefined, brandColor: str(b.primaryColor) || undefined }
  },
  async brands(): Promise<BrandCard[]> {
    return recs(itemsOf(await http.get<Raw[]>(`${ID}/public/brands`, { anonymous: true }))).map((b) => ({
      id: str(b.id), slug: str(b.code), name: str(b.name), description: str(b.description) || undefined,
      logoUrl: str(b.logoUrl) || undefined, brandColor: str(b.primaryColor) || undefined,
      coverUrl: str(b.coverUrl ?? b.coverImageUrl) || undefined, branchCount: num(b.branchCount),
    }))
  },
  async contact(b: ContactInput): Promise<{ received: true }> {
    await http.post<Raw>(`${ID}/public/contact`, { fullName: b.name, email: b.email, phone: b.phone || null, subject: TOPIC_LABEL[b.topic], message: b.message }, { anonymous: true })
    return { received: true }
  },
  async sendBrandRegistrationCode(b: { email: string; ownerFullName: string; brandCode: string }) {
    const r = rec(await http.post<Raw>(`${ID}/auth/register-brand/code`, b, { anonymous: true }))
    return { email: str(r.email), expiresInSeconds: num(r.expiresInSeconds), resendAfterSeconds: num(r.resendAfterSeconds) }
  },
  async registerBrand(b: RegisterBrandInput): Promise<{ id: string; code: string; message: string }> {
    const r = rec(await http.post<Raw>(`${ID}/auth/register-brand`, { ...b, phone: b.phone || null, description: b.description || null, planId: b.planId || null, paymentReference: b.paymentReference || null, payLater: b.payLater === true }, { anonymous: true }))
    return { id: str(r.tenantId), code: str(r.code), message: str(r.message) }
  },
  async attachBrandPayment(b: AttachBrandPaymentInput): Promise<void> {
    await http.post<Raw>(`${ID}/auth/register-brand/payment`, { tenantId: b.registrationId, email: b.email, paymentReference: b.paymentReference }, { anonymous: true })
  },
  /** Tells the server which payOS order was opened for the saved registration, so it can link the payment itself even if this tab is closed. */
  async notePaymentLink(b: AttachBrandPaymentInput): Promise<void> {
    await http.post<Raw>(`${ID}/auth/register-brand/payment-link`, { tenantId: b.registrationId, email: b.email, paymentReference: b.paymentReference }, { anonymous: true })
  },
  /** Creates the payOS link for the fee of a plan; the amount is decided by the server from the plan, never by the caller. */
  async createPlanPayment(planId: string): Promise<PlanPayment> {
    const r = rec(await http.post<Raw>("/payments/plan-payments", { planId }, { anonymous: true }))
    return { reference: str(r.reference), amount: num(r.amount), checkoutUrl: str(r.checkoutUrl), qrPayload: str(r.qrPayload) || undefined, expiresAtUtc: str(r.expiresAtUtc), demo: r.demo === true ? true : undefined }
  },
  /** Demo machines only: pretends the transfer arrived. */
  async simulatePlanPaid(reference: string): Promise<void> {
    await http.post<Raw>(`/payments/plan-payments/${encodeURIComponent(reference)}/simulate-paid`, {}, { anonymous: true })
  },
  /** Whether payOS holds the full fee for that link. */
  async planPaymentStatus(reference: string, planId: string): Promise<PlanPaymentStatus> {
    const r = rec(await http.get<Raw>(`/payments/plan-payments/${encodeURIComponent(reference)}`, { query: { planId }, anonymous: true }))
    const status = str(r.status)
    return { reference: str(r.reference) || reference, status: (status === "paid" || status === "failed" ? status : "pending") as PlanPaymentState, amount: num(r.amount) }
  },
  /** Resolve path-tenant slug for a table QR token (main). */
  qrBrand: async (token: string): Promise<{ token: string; tenantSlug: string; brandName: string; branchId: string }> => ({
    token, tenantSlug: "", brandName: "", branchId: "",
  }),
}
