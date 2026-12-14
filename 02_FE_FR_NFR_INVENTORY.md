# 02 — FR/NFR inventory

## Authority and scope
FR statements below are copied from the compact requirements source and retain IDs. Latest SRS reports UC-01–65; compact file maps to UC-01–51. Verify baseline before sign-off.

## Complete functional requirement source (69 IDs)
## A1. Super Admin (Platform Owner) Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-01 | Create, configure, activate, and suspend tenants (beverage brands), including tenant identifier / subdomain routing | UC-03 |
| FR-02 | Onboard a new tenant by creating its first Brand Admin account | UC-03 |
| FR-03 | Configure subscription plans (tier, fee, billing period) | UC-04 |
| FR-04 | Assign subscription plans to tenants and track subscription status, payment status, and renewal date | UC-05 |
| FR-05 | Notify brands of upcoming renewals or overdue subscription payments | UC-05 |
| FR-06 | Configure platform-supported payment providers (mock / sandbox provider for the MVP) | UC-06 |
| FR-07 | Monitor basic platform and service health status | UC-07 |
| FR-08 | Summarize SaaS subscription revenue, reported separately from brand sales revenue | UC-08 |

---

## A2. Brand Owner / Brand Admin Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-09 | Create, update, activate, and deactivate branches of the brand | UC-09 |
| FR-10 | Create, update, activate, lock, and deactivate management and staff accounts, and assign roles and branches | UC-10 |
| FR-11 | Manage menu categories and products | UC-11 |
| FR-12 | Configure sizes, sugar levels, ice levels, toppings, topping dependencies, and prices, including branch-specific / dynamic prices | UC-11 |
| FR-13 | Select applicable branches and publish the menu, synchronized with QR ordering, counter POS, and takeaway channels | UC-12 |
| FR-14 | Configure loyalty point rules | UC-13 |
| FR-15 | Issue vouchers and configure voucher conditions | UC-14 |
| FR-16 | Configure the brand's cancellation and refund policy | UC-15 |
| FR-17 | Configure pay rules: full-time day-based pay, part-time hour-based pay, and replacement-shift rates | UC-16 |
| FR-18 | Configure tenant / branch merchant payment settings where supported | UC-17 |
| FR-19 | View chain-wide reports by sales, order volume, payment method, branch, and peak period; compare branches and export | UC-18 |
| FR-20 | View the brand's subscription tier, billing period, fee, payment status, and renewal date | UC-19 |
| FR-21 | View AI-generated feedback insights (sentiment and recurring topics) across branches, with access to the original customer comments | UC-20 |

---

## A3. Branch Manager Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-22 | Update real-time product availability (Available / Sold Out) for the branch | UC-21 |
| FR-23 | Configure the branch floor plan and tables, and generate unique table QR codes / location tokens | UC-22 |
| FR-24 | Create staff records and set each staff member's employment type and pay basis | UC-23 |
| FR-25 | Schedule staff shifts for the branch | UC-24 |
| FR-26 | Compare scheduled shifts with attendance records, and record and review absence or missing attendance | UC-25 |
| FR-27 | Open and approve replacement shifts, and record the replacement staff member's actual working time | UC-26 |
| FR-28 | Calculate work records using the configured pay rules, prepare the payroll summary, and export work / pay records | UC-27 |
| FR-29 | Review and confirm cash discrepancies, and close the shift with an audit trail | UC-28 |
| FR-30 | Handle order exceptions: cancel orders and request full or partial refunds according to the brand policy, tracking refund status (RefundPending, Refunded, RefundFailed) | UC-29 |
| FR-31 | View branch reports on order volume, revenue, payment methods, peak periods, and staff attendance; export reports | UC-30 |
| FR-32 | View AI-generated feedback insights for the branch | UC-20 |

---

## A4. Barista / Kitchen Staff Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-33 | Receive valid orders in real time (SignalR), sorted by priority and FIFO, showing items, customizations, order number, and table / pickup details | UC-31 |
| FR-34 | Group identical drinks into one preparation batch (optional enhancement) | UC-31 |
| FR-35 | Update preparation status from Pending to Brewing / Preparing to Ready for Pickup, with real-time updates to web and mobile interfaces | UC-32 |
| FR-36 | Generate a cup label with item name, customizations, and order / table identifier (printing may be simulated for the MVP) | UC-33 |
| FR-37 | View the assigned schedule and check in / check out using the standard attendance workflow (no facial recognition) | UC-40 |

---

## A5. Cashier / Server Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-38 | Create walk-in / counter orders through the POS using the same menu, customization, and payment rules | UC-34 |
| FR-39 | Record cash payment transactions | UC-35 |
| FR-40 | Verify QR / digital payment receipts | UC-36 |
| FR-41 | Present the bill, confirm payment, and close the table session | UC-37 |
| FR-42 | Receive notifications when dine-in orders are ready and confirm delivery to the table | UC-38 |
| FR-43 | Record cash received during the shift and reconcile it against recorded cash orders | UC-39 |
| FR-44 | View the schedule, check in / check out, and register for open replacement shifts | UC-40 |

---

## A6. Customer / Member Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-45 | Log in, recover the password, and manage the member profile and declared drink preferences | UC-01, UC-02 |
| FR-46 | Place dine-in orders through the table QR code (all Guest capabilities) | UC-41, UC-42, UC-43 |
| FR-47 | Select a branch manually, or find a nearby branch when location permission is granted | UC-46 |
| FR-48 | Choose an available pickup time slot, validated against slot capacity and the order cut-off time | UC-46 |
| FR-49 | Prepay the takeaway order; the booking is confirmed only after the payment result is verified, then scheduled into the preparation queue before pickup | UC-46 |
| FR-50 | Receive order status and pickup-readiness notifications, and review current order status and order history | UC-48 |
| FR-51 | Chat with the Smart Barista Chatbot, which answers menu questions using current menu and customization data | UC-44 |
| FR-52 | Receive personalized drink recommendations based on declared preferences and purchase history, with a fallback for customers without history | UC-47 |
| FR-53 | View the loyalty points history and vouchers, and apply eligible vouchers during ordering | UC-49 |
| FR-54 | Cancel an order according to the brand's cancellation policy | UC-50 |
| FR-55 | Submit a rating and written feedback after an order | UC-51 |

---

## A7. Guest Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-56 | Scan the table QR code and view the menu in the browser, without an account or app installation | UC-41 |
| FR-57 | Customize drinks, add them to the cart, confirm the dine-in order, and order more items into the same table bill / session | UC-42 |
| FR-58 | Pay the dine-in bill by cash or QR payment | UC-43 |
| FR-59 | Chat with the Smart Barista Chatbot using explicitly stated criteria | UC-44 |
| FR-60 | Sign up for a member account | UC-45 |

---

## A8. Supporting (Cross-flow) Functional Requirements

| FR ID | Functional Requirement | Related Use Case |
| ----- | ----- | ----- |
| FR-61 | Enforce role-based access control (RBAC) and tenant- / branch-level data isolation for all protected functions | All |
| FR-62 | Revalidate the authoritative price, customization options, and product availability before an order is placed; AI-generated text never overrides menu, price, availability, payment, or order records | UC-42, UC-46, UC-47 |
| FR-63 | Classify feedback sentiment, extract recurring topics (drink quality, price, service speed…), and summarize them, while preserving the original customer comments | UC-51, UC-20 |
| FR-64 | Handle AI-provider errors gracefully with a fallback, so ordering is never blocked | UC-44, UC-47, UC-51 |
| FR-65 | Verify payment results through the provider callback or a transaction-status query, and prevent duplicate processing of the same payment | UC-36, UC-43, UC-46 |
| FR-66 | Calculate loyalty points after the order / payment is confirmed, and reverse or adjust points and vouchers on cancellation or refund, recording every change in the history | UC-13, UC-49 |
| FR-67 | Preserve an audit history for account status changes, refunds, points / vouchers, attendance, shift replacements, and payroll adjustments | UC-10, UC-26, UC-27, UC-29, UC-49 |
| FR-68 | Search and filter records by date, branch, order / payment / refund status, and other report dimensions | UC-18, UC-30 |
| FR-69 | Notify relevant status changes (order / preparation / pickup, payment / refund, subscription) through the web and mobile interfaces; push notifications are optional for the MVP | UC-05, UC-38, UC-48 |



## Non-functional requirements (SRS)

| ID | Requirement | Frontend evidence and test level |
|---|---|---|
| NFR-01 | HTTPS/TLS in transit | Deployment/API; integration/security, not unit. |
| NFR-02 | Salted adaptive password hashes; never plaintext/logged | Backend; security integration. |
| NFR-03 | Server-side RBAC | FE rbac.ts; unit + API authorization. |
| NFR-04 | Data-layer tenant isolation | Mock only; API/security. |
| NFR-05 | Branch isolation | Mock auth; unit + API/security. |
| NFR-06 | No committed secrets | env/config/workflows; secret scan. |
| NFR-07 | Validate boundaries; injection/XSS/CSRF/CORS | Unit + security integration. |
| NFR-08 | Signed/idempotent payment callbacks; no card storage | Provider integration/security. |
| NFR-09 | Short-lived access, secure sessions, lockout, expiring reset | Unit + session integration/security. |
| NFR-10 | Unique unguessable QR token; rotation revokes old | Unit + API integration. |
| NFR-11 | Rate limits login/reset/chat/QR | Backend security/load. |
| NFR-12 | Append-only audit with actor/time/action/diff | Integration/security. |
| NFR-13 | Personal-data consent/access/deletion | Privacy + integration. |
| NFR-14 | Mask PII before external AI | Security/privacy integration. |
| NFR-15 | Deletion anonymization and retention | Backend privacy integration. |
| NFR-16 | AI tenant data isolation | API/security. |
| NFR-17 | Container health checks/restarts | Ops/container tests. |
| NFR-18 | Automated backup and tested restore | Ops restore test. |
| NFR-19 | AI failure never blocks ordering/feedback; timeout/fallback | Unit + fault injection. |
| NFR-20 | Payment failures leave consistent orders | Provider fault integration. |
| NFR-21 | Transactional order/payment/refund/loyalty | Backend integration. |
| NFR-22 | Realtime order pushes | Integration/performance. |
| NFR-23 | Core API demo-load target | Performance test. |
| NFR-24 | Rush-hour concurrency | Load test. |
| NFR-25 | Cache invalidation on publish/availability | Backend integration/performance. |
| NFR-26 | Separated backend services | Architecture review. |
| NFR-27 | Redis caching/short-lived state | Backend integration. |
| NFR-28 | Reproducible Docker Compose | Ops test. |
| NFR-29 | Stateless scalable API | Scale test. |
| NFR-30 | Responsive desktop/tablet/mobile React | Visual/browser matrix. |
| NFR-31 | Guest QR mobile browser without app/account | Mobile browser E2E. |
| NFR-32 | Flutter Android/iOS app | Outside web FE; mobile platform test. |
| NFR-33 | Loading/empty/error and form validation | Component + unit tests. |
| NFR-34 | Localization, VND integer display, UTC/local time | Unit + visual/browser. |
| NFR-35 | GitHub Actions build/tests on PR | CI verification. |
| NFR-36 | Unit/integration/API/RBAC/payment tests | Coverage + integration suite. |
| NFR-37 | Safe structured logs and health status | Security review + API integration. |
| NFR-38 | Install/env/migration/backup docs | Documentation audit. |
| NFR-39 | Swappable payment/AI adapters | Unit + integration. |
| NFR-40 | REST API OpenAPI/Swagger | Contract validation. |

Frontend presence does not establish backend enforcement, production behavior, user acceptance, runtime availability, or cross-device consistency. See traceability and gap report.
