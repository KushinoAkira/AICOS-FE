# 05 — Unit test candidates

Existing Vitest suite: 44 files, 229 tests passed. Existing means related tests exist, not exhaustive coverage.

| ID | Module, exact signature/source | FR/NFR | Rule, preconditions and partitions | Dependencies, current status, recommended scenarios |
|---|---|---|---|---|
| UTC-01 | matchPage(pathname: string): PageMatchResult (or undefined) — src/router/pages.ts:169 | FR-61 | Normalize trailing slash; static routes beat params; invalid tenant slug rejected. | Router matcher; pages.test.ts. Test reserved /admin/login, encoded values, unknown path. |
| UTC-02 | pathFor(page: Page, params?: Record<string,string>): string — pages.ts:194 | FR-61 | Inject active slug; missing params fallback; URL encode params. | brand storage; pages.test.ts. Test absent/invalid slug and special characters. |
| UTC-03 | canAccess(page: Page, role: Role|null): boolean — src/router/rbac.ts:138 | FR-61 | Public allowed; protected requires exact role membership. | None; rbac.test.ts. Exhaust route × role matrix and null. |
| UTC-04 | normalizeRole(user: UserDto|null): Role|null — src/router/roles.ts:46 | FR-61 | Legacy mapping; unknown/null denied; DEV overrides ignored in prod. | env; no direct test found. Test all aliases, malformed override and production. |
| UTC-05 | effectiveBranchId(request: Request): string|null; denyUnless(request, gate: MockRoleGate) — src/services/mock/auth.ts:80,114 | FR-61/NFR-04/05 | Branch locked roles stay within assigned branch; missing/mismatched claims denied. | Request/session; branchIsolation.test.ts/auth.test.ts. Test other tenant, absent branch, forged header. |
| UTC-06 | issueSession(user: UserDto): StoredSession; userFromRequest(request: Request): UserDto|null — mock/auth.ts:24,47 | FR-45/NFR-09 | Valid token resolves; revoked/expired/unknown token rejected. | Storage/session; auth tests partial. Test expiry, logout, refresh race, one retry. |
| UTC-07 | Password helpers in src/lib/password.ts | FR-45/NFR-09 | Empty, short/long boundaries, mixed classes, unicode, confirmation mismatch. | None; password.test.ts. Compare rules with API. |
| UTC-08 | setActiveBrandSlug(slug: string), currentBrandSlug() — src/lib/brand.ts | FR-61 | Tenant source precedence; switch emits event; invalid slug does not scope calls. | location/storage/events; direct test not found. Test cleanup and cross-tab. |
| UTC-09 | toProduct(p: Raw, categories: Map<string,string>, publishedBranchIds?: string[], branchPrices?: Record<string,number>): Product — src/lib/api/be/brand.ts:21 | FR-11–13/62 | Map option/category/price; missing/invalid values safe. | API fixtures; optionIndex tests only. Test bad numeric price, duplicate groups, unavailable item. |
| UTC-10 | toAiMenuItems(...) — src/lib/aiMenu.ts:4 | FR-51/59/62/64 | Match current product IDs; AI text cannot set authoritative prices. | Menu fixtures; no direct test. Test stale/unknown IDs and empty menu. |
| UTC-11 | orderDraft exported functions — src/lib/orderDraft.ts | FR-38/46/57/62 | Add/update/remove; valid quantities/options; empty and malformed cart. | Product fixture; orderDraft.test.ts. Test 0, negative, max qty and required option. |
| UTC-12 | order state transition exports — src/lib/orderStateMachine.ts | FR-33/35/50 | Allowed edges only; terminal states do not regress. | None; orderStateMachine.test.ts. Test duplicate/out-of-order realtime events. |
| UTC-13 | cash tender exports — src/lib/cashTender.ts | FR-39/43 | VND integer totals/change; exact, short, excess tender. | None; cashTender.test.ts. Test NaN, negative and large amounts. |
| UTC-14 | closing shift exports — src/lib/closingShift.ts | FR-29/43 | Difference requires note; unresolved exceptions acknowledged. | None; closingShift.test.ts. Exact, shortage, surplus, absent note. |
| UTC-15 | refund decision exports — src/lib/refundDecision.ts | FR-30/NFR-20/21 | Full/partial policy percent and status; invalid/terminal state rejected. | Policy fixture; refundDecision.test.ts. Match rounding, duplicate submit. |
| UTC-16 | earliestPickup exports — src/lib/earliestPickup.ts | FR-47–49 | Cutoff, capacity, slot boundary and no availability. | Clock/settings; tests exist. Test exact cutoff, timezone, date rollover. |
| UTC-17 | parsePromotionCode(...) — src/lib/promotionCode.ts | FR-15/53/66 | Normalize code; expiry/minimum/branch/usage partitions. | Clock/voucher fixture; test exists. Eligibility/points reverse not directly established. |
| UTC-18 | Loyalty calculations — src/lib/loyalty.ts | FR-14/53/66 | Accrue/redeem/reverse; threshold, rounding, nonnegative balance. | Rules/order fixtures; no direct test found. Partial refund and history. |
| UTC-19 | Payroll period exports — src/lib/payrollPeriod.ts | FR-17/28 | Month and locked-period edges, leap year and invalid date. | Clock; tests exist. |
| UTC-20 | rangeDays(fromKey,toKey), rangeFits(fromKey,toKey) — src/lib/cashierPeriod.ts:36,43 | FR-31/68 | Inclusive limit 93 days; reversed/invalid range. | None; direct test not found. |
| UTC-21 | Shift summary/work history exports — shiftSummary.ts/workHistory.ts | FR-26–28/37/44 | Aggregate time/pay; invalid/overlapping timestamps. | Fixtures; tests exist. |
| UTC-22 | Floor geometry/editor functions — src/lib/floorPlan/{schema,geometry,history,editorOps,liveStatus,publicLayout}.ts | FR-23/NFR-10 | Validate bounds, hit test, undo/redo, publish/live status, token rotation. | Fixtures; suites exist. Test degenerate shapes and concurrent edits. |
| UTC-23 | Feedback classification/enrichment — feedbackRules.ts, feedbackInsights.ts, feedbackKb/enrich.ts | FR-21/32/55/63/64, NFR-14/16/19 | Preserve original text, classify topics, mask PII, tenant scope. | Taxonomy; suites exist. Add PII and mixed-language fixtures. |
| UTC-24 | ApiError/http request and refresh — src/lib/api/http.ts | NFR-09/19/20/33 | ProblemDetails/network/timeout/invalid JSON; refresh at most once. | fetch/storage/MSW; no broad HTTP unit suite. Test 401/403/422/5xx. |
| UTC-25 | filterBrands<T extends {name:string; description?:string}>(brands:T[], query:string):T[] — src/lib/brandSearch.ts:9 | FR-19/68 | Empty/case/diacritic matching and stable results. | None; test exists. Add diacritic edge. |

Preconditions: deterministic fixtures and fixed clock for date, policy, order and session tests. Mock fetch/storage/event/timers only where used; pure functions need no mocks. Visual layouts and browser compatibility belong in UI/browser suites, not unit tests.
