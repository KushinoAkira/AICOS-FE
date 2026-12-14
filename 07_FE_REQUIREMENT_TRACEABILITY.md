# 07 — Requirement traceability

Status: Present = code surface exists; Partial = behavior represented but acceptance/API proof incomplete; Unverified = FE cannot prove server/provider/runtime property. FR titles are in 02.

| Requirement IDs | Page/route | Component/hook/function/source evidence | API family | Test evidence | Status |
|---|---|---|---|---|---|
| FR-01–08 | Platform tenants/plans/subscriptions/providers/health/revenue | pages/platform/*; lib/api/platform.ts; router/rbac.ts | platform | RBAC; API tests partial | Partial; notify/real persistence unverified |
| FR-09 | Brand branches | pages/brand/Branches.tsx | brand/identity | none specific | Partial |
| FR-10 | Brand accounts | pages/brand/Accounts.tsx | identity/staff | mock auth tests | Partial; lifecycle/audit unverified |
| FR-11–13 | Menu/categories/options/publish | pages/brand/{Menu,MenuEditor,Categories,Toppings}.tsx; be/brand.ts; option index | menu/brand | optionIndex tests | Partial; branch sync unverified |
| FR-14–18 | Loyalty/vouchers/policy/pay rules/merchant | pages/brand/*; loyalty.ts; promotionCode.ts | brand/customer/payments | promotionCode tests | Partial |
| FR-19,31,68 | Chain/branch reports, filters/export | pages/manager/Reports.tsx; brandSearch/cashierPeriod | reporting | brandSearch tests | Partial; export/API aggregation |
| FR-20 | Subscription view | pages/brand/Subscription.tsx; platform API | subscription | none specific | Partial |
| FR-21,32,63–64 | AI feedback insights/fallback | pages/manager/Feedback.tsx; feedbackRules/Insights/feedbackKb | AI/feedback | feedback suites | Partial; outage/PII scope |
| FR-22 | Availability | menu management pages; brand adapters | menu | no specific availability suite | Partial |
| FR-23 | Floor plan/tables/QR | pages/brand/BranchTables.tsx, FloorPlanEditor.tsx; FloorPlanCanvas; floorPlan libs | floors | schema/geometry/editor/public tests | Present logic; API/realtime unverified |
| FR-24–28 | Staff/schedule/attendance/replacement/payroll | pages/manager/{Employees,Schedule,Attendance,Payroll,PayrollDetail}.tsx; payrollPeriod/shiftSummary/workHistory | workforce | payroll/work suites | Partial; payroll parity/export |
| FR-29,43 | Cash close/reconciliation | pages/manager/CashClosings.tsx; closingShift/cashTender | cashier shifts/ops | closingShift/cashTender tests | Partial; persistence/audit |
| FR-30 | Cancel/refund | pages/manager/Refunds.tsx; RefundApprovals; refundDecision | orders/payments | refundDecision + E2E spec exists | Partial; gateway status |
| FR-33–36 | Kitchen queue/status/labels | pages/barista/Queue.tsx; OrderProgress/orderLabel | kitchen/realtime | orderProgress/orderLabel tests | Partial; SignalR/print/batching |
| FR-37,44 | Staff shifts/check-in | cashier/Shifts, manager/Attendance; workHistory | workforce | workHistory tests | Partial |
| FR-38–42 | POS/cash/digital/table bill/serve | cashier POS/Payments/Tables/TableDetail/SessionBill/SplitDraft/Serve; orderDraft/cashTender | orders/payments/sessionOps | order/cash/session tests | Partial; provider verification |
| FR-45 | Login/recovery/profile | pages/auth/*; customer/Profile; AuthContext/password | identity/customer | password/auth tests | Partial; contract mismatch |
| FR-46,56–58 | QR guest order and payment | pages/guest/{GuestMenu,GuestStatus}; GuestPay/GuestOrder*; guest routes | public floors/orders/payments | QR/order tests; no full QR E2E | Partial |
| FR-47–49 | Branch/pickup/prepay | customer/Takeaway, ShopPicker; PickupSlot/earliestPickup/takeawayBranch | public/orders/payments | pickup tests + E2E spec | Partial; geo/capacity/pay result |
| FR-50 | Order status/history/notifications | customer/Orders, NotificationBell, orderProgress, staffNotices | customer/orders | order/staff notice tests | Partial; push/realtime |
| FR-51,59,64 | Smart Barista chatbot | AiChat, quickAsk, aiChatStore, aiMenu | AI | quickAsk tests | Partial; authoritative data/fallback |
| FR-52 | Personalized recommendations | customer/ForYou; AI adapters | AI/customer | no direct suite identified | Partial |
| FR-53,66 | Loyalty/voucher lifecycle | customer/Loyalty, VoucherBox, loyalty.ts | customer/brand | promotion test only | Partial |
| FR-54 | Customer cancellation | customer/Orders; order APIs | orders/payments | order state/refund tests | Partial |
| FR-55 | Customer feedback | customer/Feedback; feedback APIs | orders/AI | feedback suites | Partial |
| FR-60 | Signup | auth/CustomerRegister.tsx | identity | auth tests partial | Partial; request shape mismatch |
| FR-61 | RBAC/tenant/branch protection | App.tsx; rbac.ts; roles.ts; AuthContext; mock/auth.ts | all protected APIs | rbac/pages/branch isolation tests | FE route gate present; server security unverified |
| FR-62,65,67,69 | Price validation/payment idempotency/audit/notifications | order/payment/loyalty/audit/realtime modules | orders/payments/customer/AI | related pure tests | Unverified in FE; backend/provider invariants |

## NFR test trace
NFR-03–05/16 authorization & isolation → unit plus API/security integration. NFR-09 session → unit + integration/security. NFR-19/20 provider failures → unit fallback plus fault-injection integration. NFR-22–25 realtime/cache/performance → integration/load/performance. NFR-30/31 responsive and guest mobile → visual/browser E2E. NFR-33 form/loading states → unit + component/UI. NFR-34 localization → unit + visual. NFR-35/36 CI/coverage → workflow and coverage artifacts. NFR-01/02/06/08/11–15/17–18/26–29/37–40 mostly require backend, infrastructure, security or documentation checks rather than unit tests.
