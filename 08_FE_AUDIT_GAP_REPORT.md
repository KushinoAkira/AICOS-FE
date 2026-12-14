# 08 — Frontend audit gap report

## Executive summary
AICOS FE has broad operational coverage across public, guest, customer, platform, brand, branch manager, cashier and barista domains. Inventory: 324 source files, 90 page files, 59 shared component files, 7 hooks, 3 contexts and 126 library files. Compact catalog contains 69 FRs; SRS contains 40 NFRs. Vitest: 44 files and 229 tests passed. Five Playwright specs exist but were not run.

Business-critical logic is strongest in route/RBAC, order state, cash, floor-plan geometry/editor and feedback rules. Tests do not establish full coverage. Production API authorization, tenant isolation, payment callback idempotency, AI privacy/fallback, realtime delivery, visual accessibility, browser compatibility and performance remain unverified. FE documents contain older/conflicting API and UC mappings.

## Counts and evidence
- FR-01–69 and NFR-01–40 inventoried in report 02.
- Vitest: 44/44 files, 229/229 tests passed using installed runner.
- Playwright: 5 specs inventoried, not run.
- No coverage provider/threshold found.
- CI workflow includes lint, typecheck, unit tests and build; not executed here.
- Source areas quantified in report 03; routes are centrally defined in router/pages.ts.

## Priority gaps
1. Critical — RBAC/tenant/branch: UI and MSW checks are not security boundaries. Verify every protected endpoint and data query with role/tenant/branch claims.
2. Critical — orders/payments: callback verification, duplicate processing, authoritative pricing/options/availability, transaction consistency and loyalty reversal require backend/provider integration tests.
3. High — auth contract: FE notes describe OTP/register/role mismatches; detailed SRS expects email OTP/silent refresh. Align API and test complete flows.
4. High — realtime/notifications: prove reconnect, duplicate/out-of-order events, multiple clients and cross-device notification delivery.
5. High — responsive/accessibility: no component/a11y harness or browser matrix evidence. Exercise guest QR, POS, kitchen and dashboards at mobile/tablet/desktop, keyboard and screen reader.
6. High — validation: inventory every form schema, compare constraints to API, test boundaries and ProblemDetails mapping.
7. Medium — coverage visibility: enable coverage reporting/thresholds as a follow-up; test high-risk uncovered helpers.
8. Medium — performance: lazy routes exist; no initial load, route chunk, large-list, or API performance measurements.
9. Medium — baseline conflict: SRS change log says UC-01–65; compact FR maps through UC-51; older API integration notes refer to missing guards/placeholders despite current route guard/adapters.
10. Review — sensitive client storage: inspect token and AI chat localStorage lifetime, logout cleanup, shared device exposure and PII sent to AI. No exploit testing performed.

## Unverified/limitations
Only unit tests were executed. No build/lint/typecheck, Playwright, backend/provider flow, production runtime, visual/a11y, performance, or browser compatibility run. SRS was inspected including NFR table; detailed UC and SRS FR appendix were not fully transcribed screen-by-screen. The 5,754-file vendored ExtentionProject tooling tree, dependencies and generated dist were not line-by-line behavior-audited; directory roles and exclusions are documented in report 03. The candidate list prioritizes high-risk logic and is not a declaration that all page-local callbacks were signature-enumerated. FR status is frontend evidence only. No source code changed; these reports are the only intended edits.
