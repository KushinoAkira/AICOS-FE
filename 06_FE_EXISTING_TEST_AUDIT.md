# 06 — Existing test audit

## Framework and execution
- Vitest 5.0.5; config includes src/**/*.test.ts and .tsx; package script pnpm test → vitest run.
- No Jest or Testing Library dependency/configuration identified. No coverage provider or threshold configured.
- Playwright dependency/config plus 5 specs: brand-menu, kiosk, refund-approval, takeaway-branch, voucher. Not executed.
- CI .github/workflows/ci.yml includes lint, typecheck, unit tests and build.
- Actual local run: 44/44 test files passed; 229/229 tests passed (~3.51s).
- Initial pnpm test attempt failed before execution because package-store symlink returned EPERM. The installed local Vitest runner succeeded.

## Existing test files (44)
- src/components/tables/FloorPlan.test.ts
- src/lib/api/be/optionIndex.test.ts
- src/lib/api/be/payTable.test.ts
- src/lib/api/be/sessionOps.test.ts
- src/lib/api/replacementOver.test.ts
- src/lib/branchQr.test.ts
- src/lib/brandSearch.test.ts
- src/lib/cashTender.test.ts
- src/lib/closingShift.test.ts
- src/lib/earliestPickup.test.ts
- src/lib/feedbackInsights.test.ts
- src/lib/feedbackKb/enrich.test.ts
- src/lib/feedbackKb/regression.test.ts
- src/lib/feedbackRules.test.ts
- src/lib/floorPlan/editorOps.test.ts
- src/lib/floorPlan/geometry.test.ts
- src/lib/floorPlan/history.test.ts
- src/lib/floorPlan/liveStatus.test.ts
- src/lib/floorPlan/publicLayout.test.ts
- src/lib/floorPlan/schema.test.ts
- src/lib/kiosk.test.ts
- src/lib/orderDraft.test.ts
- src/lib/orderLabel.test.ts
- src/lib/orderProgress.test.ts
- src/lib/orderStateMachine.test.ts
- src/lib/password.test.ts
- src/lib/payrollPeriod.test.ts
- src/lib/promotionCode.test.ts
- src/lib/quickAsk.test.ts
- src/lib/refundDecision.test.ts
- src/lib/seatingStore.test.ts
- src/lib/shiftSummary.test.ts
- src/lib/staffNotices.test.ts
- src/lib/tableBatch.test.ts
- src/lib/takeawayBranch.test.ts
- src/lib/tenantSlug.test.ts
- src/lib/typography.test.ts
- src/lib/workHistory.test.ts
- src/router/pages.test.ts
- src/router/rbac.test.ts
- src/services/mock/auth.test.ts
- src/services/mock/branchIsolation.test.ts
- src/services/mock/floorHandlers.test.ts
- src/services/mock/tenantAuth.test.ts

## Gaps
No coverage collection/threshold; no component/a11y suite; no real API integration coverage for auth refresh, ProblemDetails, payment callback/idempotency, AI timeout/privacy, SignalR reconnect or contract drift. E2E specs not run. Higher-risk direct gaps include role normalization, tenant storage, loyalty lifecycle, HTTP refresh/error handling, product/AI transforms and date/format edge cases.
