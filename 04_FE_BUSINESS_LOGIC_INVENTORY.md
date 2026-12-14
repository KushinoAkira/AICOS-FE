# 04 — Business logic inventory

| Area | Implemented behavior and evidence | Status/risk |
|---|---|---|
| Auth/session | AuthContext, tokenStore, lib/api/http.ts, services/mock/auth.ts; login/refresh/logout and mock lock/deny | Refresh races, storage security and FE/BE parity need integration checks. |
| RBAC | router/roles.ts, router/rbac.ts, App guard, mock denyUnless | Role-normalized route gate exists; server must enforce permissions. |
| Tenant/branch | BrandContext, brand.ts, tenantSlug.ts, branch.ts, useActiveBranch | Host/path/storage precedence; real claims/scoping not proven by mocks. |
| Menu/options | brand API adapters, toppingCatalog, aiMenu, optionIndex | API mapping/customizations; authoritative price/availability must be backend validated. |
| Cart/orders | orderDraft, orderStateMachine, orderProgress, tableBatch, OrderComposer, CartPanel | Draft operations, status presentation/transitions. |
| Cash/payments/refunds | cashTender, closingShift, refundDecision, vietQr, PayGateway, DigitalPayment | Local calculations exist; gateway callbacks/idempotency are external. |
| Takeaway | earliestPickup, takeawayBranch, PickupSlot, Kiosk | Cutoff/slot/branch logic; capacity and timezone require API verification. |
| Workforce | payrollPeriod, shiftSummary, workHistory, attendance/schedule/payroll screens | Period and summary logic; compare canonical backend payroll. |
| Floor plan | floorPlan schema/geometry/history/editorOps/liveStatus/publicLayout; floors API | Geometry/editor/publish; persistence and realtime races unverified. |
| Feedback/AI | feedbackRules, feedbackInsights, feedbackKb, quickAsk, aiChatStore, AiChat | Classification/insights; fallback, PII and tenant boundaries need security/integration. |
| Loyalty/vouchers | loyalty.ts, promotionCode.ts, VoucherBox and customer APIs | Eligibility and points lifecycle need explicit lifecycle tests. |
| Reports/format | report screens/adapters, cashierPeriod, brandSearch, format/dates | Filtering/aggregation/export and timezone display require API/UI verification. |
| Error/loading | ApiError/http, QueryBoundary, ErrorBoundary, States, Skeleton | Shared patterns exist; retry/abort/malformed response tests limited. |
| Forms | Auth, menu, staff, branch, shift, refund, contact/settings pages; Zod dependency | Cannot confirm all forms share schemas; compare all limits with API. |

## Highest-risk state transitions
Sign-in → locked/disabled → refresh/logout; cart → authoritative validation → payment → kitchen; order → cancellation/refund; check-in/out → review/replacement → payroll; cash count → variance/note → close; floor draft → undo/redo → publish; voucher/loyalty earn → cancellation/refund reversal.
