# CLEAR — database access-path inventory (phase 1)

**Status:** source-derived execution-path inventory to guide tenant-context adoption. It is not an exhaustive per-query audit and does not enable RLS.

**Application baseline:** `main` at `7c4ff46c649bd8dafc3cbc56ea63a39b0c049a61` (2026-12-23). The source tree contains 73 API route handlers, 56 mobile API handlers, and 26 action-named modules. The companion schema ownership matrix is in the still-open [PR #211](https://github.com/engrken/CLEAR/pull/211): 38 Prisma models, 28 direct `organizationId` models and 10 root/global/auth/system models. The earlier composite tenant FK work is merged as PR #212.

## 1. Coverage and confidence

This first pass used the recursive Git tree, schema-derived ownership matrix, targeted code search, and inspection of mobile session, authentication, maintenance, finance transaction, backup/restore and receipt worker paths.

| Surface | Source-tree result | Current conclusion |
|---|---:|---|
| API Route Handlers | 73 | Enumerated by path and grouped below. |
| Mobile API handlers | 56 (14 global, 41 tenant-path, 1 org discovery) | The URL slug is a selector, not proof of session membership. |
| Action-named modules | 26 | Includes tenant financial, setup, user/admin, clearance, email preference and global provision actions. Each needs confirmation of its directive, auth guard and full database unit of work. |
| Prisma transaction helpers | Several | Financial code already preserves Serializable retry behavior; tenant context must be inserted into these existing transactions, not nested around them. |
| Cron/background handlers | 2 | Backup and digital receipt processing span multiple organizations. |
| Backup/restore and maintenance | Dedicated API/control-plane paths | Must remain explicit system/administrator scopes. |

This is a first-pass map, not a statement that every database call has been audited. Raw SQL, nested relation writes, mobile APIs, Server Actions, direct root-client operations and every scheduled task still need a line-by-line inventory before RLS is enabled.

## 2. API route inventory

| Route family | Count | Typical ownership / boundary |
|---|---:|---|
| `/api/mobile/orgs/**` | 41 | Department officer/student paths. Session organization, target organization and role/tab permission must agree. |
| `/api/mobile/global/**` | 14 | Global Super Admin operations. Some routes intentionally inspect a selected organization, including inactive/archived tenants; this requires an explicit audited global path. |
| `/api/mobile/orgs` discovery | 1 | Organization discovery/bootstrap; do not treat as tenant data access. |
| `/api/department/**` | 3 | Department OTP/onboarding/presence; identity and enrollment bootstrap paths. |
| Backup / restore | 2 | Tenant-admin or Global Super Admin export/import; target tenant must be authorized. |
| Cron workers | 2 | Scheduled encrypted backups and digital-receipt delivery across organizations. |
| Auth, AI, entity-admin, health, internal identity, maintenance, public registration | 10 | Mixed identity, platform, operations, onboarding and public scopes. |
| **Total** | **73** | |

## 3. Action-named module inventory

The source tree contains these 26 files. This is a path inventory, not a claim that every file has been reviewed for every exported action.

**Platform/global console**
- `app/dashboard/actions.ts`
- `app/dashboard/entity/actions.ts`
- `app/dashboard/provisions/actions.ts`
- `app/dashboard/provisions/maintenance/actions.ts`
- `app/dashboard/provisions/super-admin-actions.ts`

**Department operations, users, setup and financial workflows**
- `app/department/[department]/actions.ts`
- `app/department/[department]/auth-actions.ts`
- `app/department/[department]/clearance/actions.ts`
- `app/department/[department]/(protected)/advances/actions.ts`
- `app/department/[department]/(protected)/cashier-remittance/actions.ts`
- `app/department/[department]/(protected)/collectibles/actions.ts`
- `app/department/[department]/(protected)/collections/actions.ts`
- `app/department/[department]/(protected)/collections/arrears/actions.ts`
- `app/department/[department]/(protected)/collections/history/actions.ts`
- `app/department/[department]/(protected)/email-preferences/actions.ts`
- `app/department/[department]/(protected)/liquidations/actions.ts`
- `app/department/[department]/(protected)/penalties/actions.ts`
- `app/department/[department]/(protected)/realign/actions.ts`
- `app/department/[department]/(protected)/remittances/actions.ts`
- `app/department/[department]/(protected)/reports/arrears-reconciliation-actions.ts`
- `app/department/[department]/(protected)/setup/academic-period-actions.ts`
- `app/department/[department]/(protected)/setup/actions.ts`
- `app/department/[department]/(protected)/students/actions.ts`
- `app/department/[department]/(protected)/users/actions.ts`
- `app/department/[department]/(protected)/void/actions.ts`

**Other user-facing action**
- `app/email/preferences/actions.ts`

All finance-related actions must preserve the current amount precision, ledger/idempotency invariants, audit semantics, period locks, retries, and Serializable transactions while adding context.

## 4. Tenant identity and session establishment

### Department web session

`auth.ts` uses NextAuth JWT sessions. A department user's token includes role, organizationId, department slug, username and allowed tabs. A Global Super Admin has a distinct role, global admin ID/version and no tenant organizationId. The auth callback verifies department OTP or Global Super Admin OTP through separate functions and checks maintenance state.

The transaction context must be derived from a valid server-side session and revalidated database membership. Never trust a body/query/header `orgId` or department slug as the authority by itself. For a Global Super Admin, preserve the distinct global identity and session-version checks; do not synthesize a TenantUser membership.

### Mobile officer session

`lib/mobile/session.ts` hashes the bearer token, loads `MobileSession` with its TenantUser and Organization, checks the session/tenant/user ID relationships, account status, organization status, path slug, and role/tab permissions. It may also update `lastUsedAt` or revoke an invalid officer session.

This is a bootstrap path that currently uses the shared root Prisma client. A safe RLS transition needs a narrowly defined bootstrap read (token hash → stored organization ID), then a transaction-local organization context, followed by revalidation of the session and officer against that same transaction before any tenant data query. Do not derive authority from the URL slug alone.

### Global mobile and global web administration

`lib/mobile/global-session.ts` and `lib/mobile/global-tenant.ts` validate Global Super Admin identity/session state and permit an explicitly authorized operator to inspect a chosen organization, including inactive/archived tenants. This is deliberately cross-tenant. It must remain a separately reviewed and audited control-plane path and must not be granted to ordinary tenant sessions through an absent context or broad runtime role.

### Public onboarding and identity

Public organization registration, registration verification, department OTP, `VerificationToken`, and `AuthThrottle` operate before or outside a normal tenant session. These must have explicit rate-limit/identity policies and a controlled way to resolve an organization; they are not ordinary tenant-table requests.

## 5. Existing transaction and raw-SQL patterns

| Representative path | Current behavior | Tenant-context migration note |
|---|---|---|
| `lib/financial-transaction.ts` | Shared Serializable transaction helper retries only Prisma P2034 conflicts, with bounded attempts/timeouts. | Add `app.current_organization_id` as the first SQL statement inside its existing transaction callback. Preserve Serializable isolation/retry. Do not wrap it in another transaction. |
| `app/department/[department]/(protected)/realign/actions.ts` and `.../penalties/actions.ts` | Have local Serializable transaction helpers. | Consolidate or adapt carefully so tenant context is installed in the same transaction without changing financial retry semantics. |
| Collections, remittances, advances, liquidations, penalties, void, setup, arrears and cashier actions | Mix direct `prisma.$transaction` and shared helpers; queries often include `organizationId`. | Inventory every transaction entry and make the full read/lock/write set use one context-bearing transaction client. |
| `app/api/mobile/orgs/[org]/users/route.ts`, `.../users/manage/route.ts`, `.../academic-calendar/route.ts`, `.../report-signatories/route.ts` | Mobile request validates a session and performs mutation transactions. | Revalidate session/org/user inside the same context transaction; retain concurrency predicates and last-write protections. |
| `lib/ai/quota.ts` | Uses organization-keyed advisory lock and tenant-filtered quota counts in a transaction. | Set tenant context before the lock/read queries; ensure a lock key cannot become a cross-tenant side channel. |
| `lib/mobile/web-handoff-store.ts` | Consume-once ticket redemption transaction with optional `organizationId`, scalar principal and mobile session references. | Explicitly branch tenant handoff vs Global Super Admin handoff; never apply a blanket tenant policy to a nullable/mixed-scope ticket. |
| `app/api/restore/route.ts` | Authenticates a tenant admin or global admin, validates encrypted backup ownership, then upserts a bounded set of tenant rows in one transaction. | Tenant restore uses one organization context. A global-admin restore needs an explicit audited target-tenant operation. Preserve row allowlists, foreign-key checks, collision rejection and audit write. |
| `lib/tenant.ts` | Defines a Prisma query extension called `withTenant()`; no application call sites were found in repository search, and its 19-model allowlist omits 9 of the 28 direct-`organizationId` models. It also does not cover raw SQL or nested relation writes. | Do not count this helper as active isolation or expand it as a substitute for transaction context/RLS. |
| `lib/maintenance/service.ts` | Reads global and tenant `MaintenancePolicy`/`MaintenanceNotice` rows by `scopeKey`, and optionally accepts a transaction client for target-write checks. | Treat maintenance tables as control-plane/mixed-scope records with a trusted scope parser. Proxy/auth availability checks must not become an implicit all-tenant data bypass. |

Raw SQL appears in financial receipt sequencing, advisory locks, aggregate financial audits, backup/restore and tenant integrity checks. Parameterized SQL protects inputs, not row ownership. Dynamic table dispatch in restore must remain constrained by the fixed backup table/field allowlist.

## 6. Background, scheduled, backup and receipt paths

| Entry point | Current work | Required isolation model |
|---|---|---|
| `app/api/cron/backup/route.ts` | Cron secret authorizes a sweep across Organizations; each organization's rows are fetched and encrypted, then a tenant SystemLog entry is written. | Enumerate tenant IDs as a controlled system operation, then execute data export and per-tenant audit writes under that tenant context. Do not query all tenant tables under one tenant ID. |
| `app/api/cron/digital-receipts/route.ts` / `lib/digital-receipts.ts` | Cron claims pending delivery records across organizations when no organizationId filter is supplied; delivery rechecks recipient preference and payment status, sends SMTP, then updates delivery state. | Keep queue claim/system scope explicit. After claim, group/follow-up by authoritative organization ID and use per-tenant context for preference/payment/status/update queries. Send email only after database work commits. Preserve claim idempotency and retry semantics. |
| Deferred `after()` receipt dispatch | Financial transaction can schedule receipt dispatch for one organization/event after commit. | Carry only the trusted organization ID and event key produced by the committed transaction; validate again before dispatch. |
| `app/api/backup/route.ts` and `app/api/restore/route.ts` | Tenant admin or global admin can export/import the selected organization after authorization; target `orgId` is initially selected from request/query data then validated against session/role. | Convert target organization to a server-verified context. Keep global-superadmin and tenant-admin branches separate. |
| `app/api/health/**`, `app/api/internal/db-identity/route.ts` | Operational database readiness/identity checks. | Keep minimum, read-only, and non-row-scanning; avoid exposing tenant rows or relying on a tenant session. |

## 7. Control-plane, global, and mixed-scope models

The static schema inventory identifies 10 models requiring separate policy decisions:

- `Organization`: tenant registry/control plane.
- `GlobalSuperAdmin`, `GlobalAdminAudit`, `GlobalMobileSession`: privileged platform identity, audit and session.
- `MaintenancePolicy`, `MaintenanceNotice`, `MaintenanceAudit`: `scopeKey` can be GLOBAL or `tenant:<slug>`; establish a trusted scope registry and preserve global-over-tenant policy.
- `PublicOrganizationRegistration`: pre-tenant onboarding and verification contact/token state.
- `VerificationToken`, `AuthThrottle`: global or identity-keyed auth state.
- `MobileWebHandoff`: nullable `organizationId`, polymorphic `principalType/principalId`, and scalar `mobileSessionId`; tenant officer and Global Super Admin semantics must remain separate.

The 28 direct organization-key models are listed in the companion schema inventory. Nine of these are not covered by the unused `withTenant()` allowlist. Direct tenant keys also do not replace relationship integrity: composite foreign keys were added for eight key relationships by PR #212, but every other parent link and scalar identifier still needs review.

## 8. Transaction migration order

1. Finish the call-site inventory for all 73 API routes, 26 action-named modules, raw SQL, nested relation writes, mobile APIs and background jobs. Record the exact exported action names and database calls, not just file paths.
2. Define the bootstrap contract for web sessions, mobile officer sessions, and global admin sessions. Validate the identity/tenant relationship, then set and verify `app.current_organization_id` as the first SQL operation in the transaction that contains protected data access.
3. Adapt the shared `withFinancialTransaction` helper first and preserve Serializable isolation, bounded retry, audit, period-lock, exact money, and receipt sequencing behavior. Adapt local financial transaction helpers without nesting.
4. Migrate simpler tenant reads/writes and mobile endpoints; then finance, backup/restore, digital receipt delivery, mobile web handoff and other multi-model paths.
5. Keep Global Super Admin, platform provisioning, registration, maintenance, auth token storage, health and control-plane operations explicit and separately audited.
6. Add disposable PostgreSQL two-organization tests under the restricted runtime role: absent context, cross-organization reads/writes, nested relation mismatch, raw SQL, upsert/update/delete, backup/restore, OTP/bootstrap, handoff, Serializable retry, rollback, pool reuse, and allowed/denied global admin operations.
7. Only after all code paths are transaction-safe, prepare additive table-by-table RLS with both `USING` and `WITH CHECK`. Review view/routine/function privileges, default grants, schema privileges, role inheritance, ownership/SECURITY DEFINER, and `FORCE ROW LEVEL SECURITY` separately.

## Explicit boundary

This phase is static source inventory only. No CLEAR Neon endpoint, compute, branch, query, migration, Production data, RLS policy, role/grant, environment, merge, Preview, Production deployment, financial-row mutation, EAS build or release workflow was accessed or changed. The existing posture-audit PR #211 and transaction-context PR #213 remain Draft until reviewed.


## 9. Second-pass transaction, action, and relationship review (2026-12-25)

This pass inspected the mobile and web identity guards, selected Server Action modules, finance transaction wrappers, backup/restore and digital-receipt workers, maintenance, and Prisma relation definitions. It is a focused source review; it does not claim every statement in all 73 API routes and 26 action modules has received line-by-line review.

### Identity bootstrap and separate authorities

| Surface | Current source behavior | Required migration invariant |
|---|---|---|
| Web tenant guard | `lib/permissions.ts::loadAccess()` verifies NextAuth session and any Global Super Admin identity, resolves Organization by normalized department slug, then reloads active TenantUser membership via root Prisma. | Treat the slug as a selector only. Use a narrow identity/control-plane bootstrap, then revalidate Organization and active TenantUser plus current role/tabs in the transaction carrying tenant context. |
| Mobile officer | `lib/mobile/session.ts::requireMobileOfficer()` resolves a hashed bearer token through MobileSession → TenantUser → Organization, checks their ID relationship, account/org state, URL slug, and tabs; it may revoke/touch the session through root Prisma. | Bootstrap only enough to identify the candidate organization, then revalidate session, officer, organization, status, role, and tabs inside the same organization-context transaction as the protected read/write. Preserve revocation/touch semantics. |
| Global administrator | Web/mobile Global Super Admin paths validate a distinct global-admin record and session version; global mobile sessions live in GlobalMobileSession. | Keep global identity/session checks in a separate control-plane capability. Never synthesize a TenantUser or grant tenant-wide visibility because tenant context is absent. |
| Web handoff | MobileWebHandoff has nullable organizationId plus scalar principalType/principalId/mobileSessionId and is consumed once before separate officer/global session checks. | Preserve one-time burn, revocation and expiry semantics. Explicitly branch officer handoff and global handoff; validate target org, principal, and source session within the chosen trusted scope. |

### Finance and action migration units

The 26 action-named modules are not just UI wrappers: they contain independent database units of work. The second-pass scan identified these high-risk migration groups:

- **Core payment posting:** `lib/financial/authorized-payment.ts` calls `withFinancialTransaction` for receipt allocation, idempotency, student/fund/penalty validation, collections, settlement events, and audit/system-log writes. Install organization context inside this existing Serializable transaction. Preserve payment request idempotency, integer-centavo/peso precision, receipt allocation locks, ledger checks, penalty settlement atomicity, and post-commit receipt dispatch.
- **Other shared financial transactions:** remittances and void actions are the other application callers of `withFinancialTransaction`; adapt them without nesting or moving email/blob/network calls into the retryable transaction.
- **Local Serializable transactions:** penalties and fund realignment/academic-period carry-over have their own local transaction helpers. Preserve bounded retry/isolation, locks, period transitions, ledger invariants, and all audit rows while setting context first.
- **Other finance actions:** advances, cashier remittances, collectibles, arrears/historical payment, liquidations/audit, collection setup/history, and receipt retry paths each use direct Prisma operations or their own transactions. Migrate the whole action unit, not merely the final write.
- **Roster and users:** mobile roster writes and the web Students, Users, and auth/status actions revalidate records and conditionally update rows. Preserve expected-state/optimistic concurrency checks and verify all scalar student references belong to the same organization.
- **Setup/reporting:** academic-period configuration, signatories, report settings, logos/blob operations, and email preferences include mixed DB and external storage/email work. Keep external side effects outside retried DB transactions and retain actor/tenant audit data.
- **Platform actions:** entity and organization provisioning, Global Super Admin invitations/status, and maintenance policy actions are control-plane operations. Keep their global permission checks explicit and audit target organizations separately from ordinary tenant work.

### Existing helper coverage is not enforcement

The unused `lib/tenant.ts::withTenant()` allowlist covers 19 model delegates, while the current schema has 28 models with a direct `organizationId`. Its nine omitted direct-tenant models are:

`AcademicPeriodConfig`, `AcademicPeriodTransition`, `ArrearPaymentLink`, `DigitalReceiptDelivery`, `MobileWebHandoff`, `OfficerPagePresence`, `PaymentRequest`, `PenaltySettlementEvent`, and `TransactionEmailPreference`.

The extension also does not cover raw SQL or nested relation writes, and its presence does not activate isolation. Do not expand or rely on it as a substitute for transaction context and PostgreSQL RLS.

### Cross-parent and polymorphic relationships

- Composite tenant foreign keys already protect important Student/Enrollment, Student/Collection, Audit/ExpenseItem, Penalty/SettlementEvent, and Collection/SettlementEvent or ArrearPaymentLink relationships. Retain them and include cross-org negative tests.
- `Penalty.studentId` and `OnlineRemittance.studentId` are scalar references, not relational foreign keys in the current schema. Validate the student belongs to the same organization before posting or reconciling.
- `ArrearPaymentLink.obligationType/obligationId` is polymorphic. Validate the referenced obligation against the expected tenant-owned model and organization inside the same transaction.
- `MobileWebHandoff.principalId/mobileSessionId` are scalar references with tenant/global branches. Preserve branch-specific principal/session validation; a simple organizationId policy is insufficient.
- Receipt queues, system logs, payment idempotency keys, period transitions, and financial audit records must be scoped and tested together with their owning organization.

### Cross-organization workers and maintenance

- The backup cron enumerates all Organizations, exports tenant datasets, writes per-tenant SystemLog rows, encrypts the snapshot, and uploads it to Blob storage. Keep enumeration in a narrow system scope, then read/export each organization in its own context-bearing read transaction; write its audit record with the tenant transaction. Upload only after DB work completes.
- Digital receipt dispatch can scan all organizations when no organizationId is supplied, claims deliveries, rechecks preferences/receipt validity, sends email, and updates delivery status. Separate minimal queue claim authority from per-organization DB validation/update; send email outside the tenant transaction and preserve retry/at-least-once semantics.
- User-triggered backup/restore has both tenant-admin and Global Super Admin paths. Keep target-org selection server-validated, revalidate tenant admin membership inside the same transaction, and preserve a distinct audited target-org operation for global admin restore/export.
- MaintenancePolicy/Notice/Audit use GLOBAL and tenant scope keys and participate in authentication/proxy write gates. Treat them as a control-plane/mixed-scope domain with a trusted scope parser; do not fold them blindly into ordinary tenant-table policies.

### Remaining work before enforcement

1. Complete exact call-site inventory for all API routes, all action exports, inline actions, mobile helper functions, raw SQL, nested writes, and callbacks.
2. Implement the bootstrap contracts for web, mobile officer, and global identity without granting broader authority than the caller has.
3. Adapt every tenant finance and non-finance transaction in place; context must be the first database statement inside the existing transaction.
4. Make scalar/polymorphic parent links safe through composite constraints where possible and in-transaction validation otherwise.
5. Implement explicit least-privilege system-worker and platform-control-plane scopes for backups, receipts, maintenance, provisioning, and global administration.
6. Expand disposable PostgreSQL tests to cover all these cases under restricted runtime roles while preserving financial regression/concurrency guarantees.

**Status of this second-pass review:** this section records the risk inventory before the later partial Phase-2 application migrations documented below. The transaction-context, finance, mobile API and Server Action changes in §10 and the subsequent inline/identity tranche supersede the earlier no-callsite baseline only for the listed operations. Coverage remains partial; the inventory does not claim every action, route or query is migrated.


## 10. Phase-2 implementation status (2026-12-25; source/CI only)

The context foundation is now connected to a substantial set of tenant-owned application units on this PR branch. The new `withFinancialTransaction` path installs and verifies `app.current_organization_id` as the first database operation in the existing Serializable transaction, then revalidates the authorized tenant member/tab or verified Global Super Admin session. `withFinancialContextTransaction` supports existing transaction boundaries where the caller must retain a different isolation/retry policy.

### Implemented migration groups

| Group | Current branch coverage |
|---|---|
| Mobile tenant API | The listed mobile APIs for payments, remittances, reports, clearance, collectibles, setup review, portal, academic calendar, signatories, student/user changes, onboarding, reference search, realignment review and void audit use transaction-local organization context; common mobile data and roster-write paths were also moved to context transactions. |
| Core payment posting | `lib/financial/authorized-payment.ts` retains its Serializable retry, payment request idempotency, receipt allocation locks, ledger checks, penalty settlement atomicity, audit and outbox enqueue inside the context-bearing transaction. |
| Online remittances and void | Remittance verification/rejection/submission and full void operations use the financial transaction context while retaining receipt/ledger/idempotency/void invariants. |
| Penalties and period/fund operations | Penalty assessment, community-service settlement, legacy reconciliation, penalty void, fund realignment, rollover close/activate/reversal, cashier remittance and advances use context-bearing transactions with their previous isolation/retry semantics. |
| Collectibles, liquidation and arrears | Assessment and reversal, audit/liquidation, historical arrears payment and receipt/penalty linkage now execute through transaction-local context. |
| Receipt history | Resend and failed-delivery retry actions use transaction-client receipt/student/delivery lookups and context-bearing writes; email dispatch remains after commit. |
| Roster and tenant users | Web student roster writes, mobile roster writes, and tenant-user create/update/status/delete transactions now revalidate their tab/administrator authority inside the organization transaction. Last-active-admin protection remains within the same transaction. |
| Setup and reports | Academic calendar, opening funds, rollover reversal, report signatories, financial-summary reads and report-header metadata reads/writes are transaction-scoped. Image/blob upload and cleanup remain outside the database transaction. |
| Shared department actions | Legacy signatory, student upsert/delete, profile-email and report settings paths, plus the financial-summary data reads, were migrated to context-bearing transactions. |

The static regression suite now includes transaction-context source assertions for these migrated groups. These assertions complement (not replace) the full TypeScript/build tests, database integration tests, route-specific tests and eventual Production smoke test.

### Remaining CLEAR blockers at the first Phase-2 checkpoint (historical snapshot)

At this checkpoint, the following work had not yet been completed. Later sections below supersede the bootstrap, backup/restore and global control-plane items that have since been implemented; the remaining route/relation inventory and explicit authority exceptions still apply.

- The generic `withOrganizationContextTransaction` only sets/verifies the GUC. It does not itself authenticate the caller. Some ordinary mobile/web paths still rely on an outer authorization guard; review them one by one and move principal, membership, role/tab, lifecycle and session-revocation revalidation into the same transaction where feasible.
- Global Super Admin remains a separate authority, never a TenantUser. It requires its own global context and must not be inferred from a missing organization setting.
- The 73 API routes and 26 action files are not all migrated; inline/page-local actions, raw SQL, nested relations, auth/OTP/recovery and callbacks still need a complete call-site review.
- Scalar/polymorphic links such as Penalty/OnlineRemittance student IDs, arrear obligation references and MobileWebHandoff principal/session IDs still require explicit checks or appropriate composite constraints.
- The unused `withTenant()` extension is not database enforcement; nine direct-organization models remain outside its allowlist.

### Additional inline and identity transaction tranche

The following paths were migrated after the initial phase-2 table above:

- The page-local inline actions in `app/department/[department]/(protected)/setup/collections/page.tsx` now run add/delete fee operations and the fee/fund/ledger/usage read model under one verified setup-tab context. Existing Serializable transaction semantics and rollover/deletion checks are preserved.
- Department self-service email preferences use an active-member authority without requiring a broader module tab. Public email-preference links use a separately verified signed-token authority and an active-organization database transaction.
- `app/department/[department]/auth-actions.ts::updateUserAccountStatus` now limits its pre-context bootstrap to the target organization/email selector, checks reserved global-admin identity before entering tenant context, then reselects the target, validates unchanged identity, preserves last-active-admin protection, updates status, clears the target OTP throttle, and writes the action audit inside the context-bearing transaction.
- Static source regression assertions cover each of these boundaries.

These additions still do not complete all 73 API routes, all 26 action modules, every raw query, web/mobile bootstrap, global control-plane path or the two cross-organization cron workers.


### Bootstrap and worker findings refined (2026-12-25)

- **Web tenant membership:** `lib/permissions.ts::loadAccess()` retains Organization slug resolution as a minimal registry bootstrap, checks the signed session's organization claim, then reloads the active `TenantUser` by immutable session user ID + organization + email inside `withFinancialContextTransaction`. Global Super Admin verification and maintenance policy lookup remain separate control-plane/identity checks. Requested tab authorization uses DB-derived role/tabs.
- **Mobile officer session:** `lib/mobile/session.ts::requireMobileOfficer()` uses a narrow root token-hash bootstrap (session ID + candidate organization/user IDs only), then reloads the MobileSession, TenantUser and Organization, validates status, relation IDs, slug and allowed tabs, and applies last-used touch/revocation inside the same organization-context transaction.
- **Digital receipt worker:** `lib/digital-receipts.ts` separates cross-organization queue discovery from tenant content. The global dispatcher reads limited candidate metadata using `withDigitalReceiptQueueContextTransaction`, then loads message content, claims, rechecks preferences/receipt validity and changes status under each candidate's organization context. SMTP remains outside transactions. Never broaden queue metadata capability to arbitrary tenant rows.
- **Backup worker:** see the following section. Organization ID enumeration is retained as a narrow scheduler/system step; all tenant table snapshot and audit work occurs per organization in context transactions.
- **Authentication exceptions:** global admin OTP/session verification and reserved-global-admin email collision checks still need a narrowly defined identity-registry/bootstrap capability. A root lookup used to authenticate a principal is not a general-purpose global read grant.

### Backup worker and manual export/restore implementation (2026-12-25)

- The automated backup cron now enumerates only Organization IDs/subdomains in its authenticated scheduler control-plane step. For each selected organization it opens a context-bearing transaction, reloads the Organization and every exported tenant table, and commits the read snapshot before encryption/blob upload. The post-upload backup audit write is a separate context-bearing transaction. Root Prisma no longer reads tenant-owned backup tables.
- Manual backup export now resolves the target organization through a minimal registry bootstrap, requires `requireOrgAdmin` (tenant administrator or verified Global Super Admin), and reads the Organization + all backup tables and writes its audit through `withFinancialContextTransaction` using the target organization authority.
- Restore now uses the same target-admin/global-admin guard and executes the complete allowlisted merge, foreign-key checks, collision checks and import audit through one organization-context transaction with the existing extended timeout. The encrypted-file verification and request-size guard remain outside the database transaction.
- Regression assertions cover the registry-only cron bootstrap, context-bearing snapshot/export/restore queries, and the digital-receipt queue's metadata-only worker capability.

These changes remove the earlier root-Prisma backup/restore worker gap. Remaining global/control-plane work includes tenant provisioning, maintenance, Global Super Admin lifecycle/session operations, and the full route/raw-SQL/nested-write inventory.


## 12. Public registration provisioning context (2026-12-25; source/CI only)

The public organization registration verification route has its own one-use provisioning capability. After the email-code proof is checked and the registration row is marked verified, the route passes only the registration ID and the server-held `verifiedAt` timestamp to the provisioning core. The separate `withVerifiedPublicOrganizationRegistrationTransaction` sets `app.current_public_organization_registration_id`, locks the matching registration row with `FOR SHARE`, and checks the exact verifiedAt, expiry, attempt limit and feature gate before creating the tenant and its first owner. The core also compares submitted organization name, subdomain, entity type, admin name/email, academic year and calendar mode to the locked row, and restricts this authority to `PUBLIC_VERIFIED_REGISTRATION` / Freemium defaults.

This is not a Global Super Admin session, does not grant general platform reads, and cannot be used by ordinary authenticated tenant callers. A separate disposable PostgreSQL forced-RLS fixture verifies two-registration isolation, same-registration write success, cross-registration write denial, missing-context denial and pool cleanup. Future RLS must grant this context only the narrow registration-to-new-tenant/initial-owner operations, including a minimal reserved-global-admin email collision lookup; it must not become a general tenant or global bypass.

## 11. Global control-plane context adoption (2026-12-25; source/CI only)

The branch now has a separate transaction scope for Global Super Admin. `withGlobalAdminContextTransaction` installs/verifies `app.current_global_admin_id` with bound values and checks the principal on the same transaction client. Database-backed admin rows are reselected with `FOR SHARE`, then email, active status and `sessionVersion` are verified while the row lock is held through commit. The bootstrap principal is accepted only while the explicit bootstrap switch and configured super-admin email both remain valid. `globalAdminPrincipalFromSession` rejects missing global IDs or missing/invalid version claims; it does not fall back to a generic user ID or invented version.

### Global context call-site coverage

- Global administrator invite, invitation renewal and account-status changes use the verified global context.
- Web provisioning create/tier/status/group changes and unused-tenant deletion use the verified global context; Serializable isolation and provisioning maintenance guards remain in their transaction.
- Mobile Global Super Admin tenant directory/create/manage, global overview and maintenance GET/POST operations use the global context. These routes no longer query the global tenant directory or maintenance rows through root Prisma.
- Web provisioning dashboard, Global Administrator directory, security-audit page and maintenance console use the global context. The maintenance status helper accepts the page's transaction client rather than escaping through root Prisma.
- Entity-session tenant-user reload uses `withFinancialContextTransaction`; the Global Super Admin entity portal listing uses global context and carries the verified global ID/version into that page transaction.
- Tenant User Management now reads tenant users in organization context and revalidates the active admin role in that transaction. Global Super Admin access to a selected tenant's user list uses the global-admin context. A separate identity-registry helper returns only reserved global-admin email matches for collision prevention.
- The single-tenant entity portal primary-organization read uses the tenant member context. Non-default school-group sibling listing uses the separate read-only organization-group context derived from the current Organization row.
- `app/dashboard/entity/actions.ts::provisionSubEntityAction` now uses `withFinancialContextTransaction` for the complete Serializable child-provisioning unit: maintenance-write check, tenant-admin revalidation, parent group/tier checks, initial group assignment, child Organization creation, one owner TenantUser and SystemLog. No root Prisma query remains in the action.
- The mobile Global Super Admin maintenance API GET/create/cancel/end-early paths use the global-admin context; maintenance notice and audit writes share the same transaction.
- The synthetic PostgreSQL integration has distinct forced-RLS fixtures for organization, Global Super Admin and organization-group contexts. The group fixture checks sibling-organization visibility, cross-group denial, one-backend reuse, missing-context denial, transaction cleanup and READ ONLY write rejection. Source regression assertions cover the group principal revalidation and Entity Portal call site as well as global write/read pages, mobile overview/maintenance and the identity-registry boundary.

### Explicit remaining mixed/public scopes

- **Entity Portal group listing:** non-default `schoolGroup` admins intentionally see sibling organizations in their authorized group. It now uses `withOrganizationGroupContextTransaction`, which starts a PostgreSQL READ ONLY transaction, installs the organization context, revalidates the active tenant administrator, derives the exact stored group from the current Organization row, and sets `app.current_organization_group` for the sibling list. Do not replace it with Global Super Admin context. Real per-table group RLS policies and least-privilege grants still require review.
- **Reserved-admin identity checks:** tenant User Management now calls `findReservedGlobalAdminEmails`, which returns only matching email addresses for the provided tenant roster; Entity Portal authentication uses the single-email reserved check. Keep these as minimal identity-registry checks only; do not use them to fetch unrelated GlobalSuperAdmin fields or tenant business data.
- **Global sign-in/session verification:** `verifyGlobalAdminSession` reads the GlobalSuperAdmin registry to validate a signed session before an action/page can establish the global transaction. That is an identity-bootstrap query. The protected operation must still enter `withGlobalAdminContextTransaction` and revalidate/lock the row inside it.
- **Public directories:** `/dashboard` and `/api/mobile/orgs` deliberately list active organizations for public discovery. They are public directory scopes, not authenticated control-plane views.
- Full route/SQL/nested-write coverage is incomplete. No RLS policy or reduced Production grant is included.



### Shared organization-group provisioning boundary (2026-12-25)

- Entity Portal sibling listing is a read-only group scope: the parent organization administrator is revalidated first, `schoolGroup` is read from the database, and only then is the separate group GUC installed inside a `READ ONLY` transaction.
- `app/dashboard/entity/actions.ts::provisionSubEntityAction` starts from the parent organization member context, generates the child Organization UUID server-side before database writes, and installs a distinct `child-entity-provisioning` intent containing the verified parent ID, exact stored group value and pre-generated child ID. The intent is bound before same-group tier/quota/slug checks, the parent `schoolGroup` assignment, and child Organization/TenantUser/SystemLog writes. The parent/child claims are not accepted from form data.
- Core GUCs include `app.current_organization_group`, `app.current_organization_group_parent_id`, `app.current_organization_group_child_id`, and `app.current_organization_group_write_intent`. The parent ID is checked against the already-established `app.current_organization_id` before any group write context is installed.
- The disposable PostgreSQL fixtures distinguish read-only group access from purpose-bound child provisioning: plain group context cannot write; a pre-generated child UUID is required; the parent Organization fixture permits only the authenticated parent’s initial group assignment and the exact child Organization insert; the child-owned fixture permits only rows carrying that exact child ID; sibling updates, sibling inserts and arbitrary child IDs are rejected. The group read fixture uses `SET TRANSACTION READ ONLY` and a permanent disposable table.

**RLS design still required:** when Production policies are prepared, the group-scope SELECT policy must expose only the selected `schoolGroup`; parent Organization UPDATE must be constrained to the verified parent ID and the allowed `schoolGroup` transition; Organization INSERT must require the child-provisioning intent and target group; TenantUser/SystemLog INSERT must require the exact generated child ID. A group GUC by itself must never authorize arbitrary cross-tenant writes. These policies are not yet installed in any database.

## 13. Scalar and polymorphic relationship boundary review (2026-12-25; source/CI only)

- **Public OnlineRemittance.studentId:** the public proof submission now resolves the canonical Student row by organizationId + studentId inside the same Serializable tenant-context transaction that creates the remittance and audit row. The stored scalar student identifier and display name come from that transaction-scoped row, not from a pre-transaction root Prisma lookup. The transaction helper independently revalidates that the organization is still active before invoking the callback.
- **Remittance review:** approve/reject paths reselect the remittance by organization and re-resolve the student against that same organization inside the existing financial transaction before receipt creation or decision writes.
- **Penalty.studentId:** penalty assessment resolves the Student by organization and student identifier in the same financial transaction before persisting the scalar reference. Void/reconciliation paths likewise verify the referenced Student in the target organization before using student-linked receipt history.
- **ArrearPaymentLink.obligationType/obligationId:** historical arrears are derived from organization-scoped Penalty/Collectible rows, and the payment action reselects the exact underlying obligation with the same organization and expected student before writing the polymorphic link. Collectible reversal resolves links by organization, type and obligation ID, then verifies each linked receipt in the same organization.
- **MobileWebHandoff follow-up:** The issue identified here is being addressed on the separate development branch `security/clear-mobile-handoff-context-20261225`. Issuance and consume/revalidation now use organization context for officer sessions and Global Super Admin context for global sessions. Exact-ticket discovery is read-only and binds the opaque ticket hash; consume-once mutation, source-session status, principal state and destination checks occur inside the matching principal transaction. This work is still source-only and CI-pending; keep the rollout flag OFF.
- These are source-level controls and disposable CI checks only. They do not install Production RLS policies, change database grants or close the overall tenant-isolation inventory.


## 14. MobileWebHandoff transaction-context follow-up (2026-12-25; development branch; CI pending)

- Added `app.current_public_mobile_web_handoff_ticket_hash` as an exact, one-ticket bootstrap context. Candidate lookup starts with `SET TRANSACTION READ ONLY` and exposes only the matching handoff row plus the linked GlobalMobileSession when the candidate is a global handoff.
- Officer ticket issuance now revalidates the exact MobileSession, TenantUser and Organization inside `withOrganizationContextTransaction`, takes update locks on those source rows with `FOR UPDATE`, then revokes outstanding tickets and creates the new ticket in that same transaction. Redemption uses the same source-session-before-ticket lock order with shared locks, avoiding an issuer/redemption deadlock while serializing concurrent issuance.
- Global ticket issuance uses `withGlobalAdminContextTransaction`, revalidates and takes an update lock on the GlobalMobileSession, and relies on the context wrapper's GlobalSuperAdmin row lock plus explicit status/disabled/revoked/version checks before revoking and creating the ticket in the same transaction. Redemption follows the same GlobalSuperAdmin → GlobalMobileSession → handoff-ticket lock order.
- Redemption first reads a narrow candidate by exact ticket hash, then atomically consumes the ticket, locks the source mobile-session/membership rows with `FOR SHARE`, and revalidates the officer principal/Organization or GlobalMobileSession/GlobalSuperAdmin inside the corresponding principal transaction. Tenant maintenance is checked using the same transaction client. Failed principal checks burn the ticket when the transaction completes normally.
- The feature gate is unchanged: `MOBILE_WEB_HANDOFF_ENABLED=true`, Vercel Production environment and `main` branch are all still required. The new branch does not enable the feature.
- Branch: `security/clear-mobile-handoff-context-20261225`, based on CLEAR PR #213 head `030fa9c`. No PR opened and no workflow dispatched. The source and regression tests have not been executed; exact-head test/type-check/build validation is pending.
- Future RLS still needs a purpose-bound read-only policy for ticket-hash bootstrap (including the linked GlobalMobileSession lookup), organization-scoped policies for officer ticket/session rows, and Global Super Admin policies for global ticket/session rows. The officer redemption transaction also reads only the `GLOBAL` and matching `tenant:<subdomain>` maintenance-policy/notice scopes; future policy design must explicitly allow that bounded platform-maintenance read without exposing other tenant maintenance records. Do not enable RLS or the feature flag based only on this source tranche.

## 15. Global Super Admin mobile bearer-session bootstrap (2026-12-25; development branch; CI pending)

- Added `app.current_public_global_mobile_session_token_hash` as a one-token read-only bootstrap marker. `findPublicGlobalMobileSessionCandidate` hashes no raw credential itself; it accepts only a 64-hex SHA-256 digest, starts its transaction with `SET TRANSACTION READ ONLY`, and returns only the exact matching GlobalMobileSession metadata.
- `requireGlobalMobileAdmin` now uses that exact candidate lookup rather than a root Prisma query. The candidate is never treated as authorization: the request opens `withGlobalAdminContextTransaction`, which revalidates and locks the GlobalSuperAdmin principal (or revalidates the configured bootstrap identity), then locks the matching GlobalMobileSession with `FOR NO KEY UPDATE` before checking expiry/revocation and refreshing `lastUsedAt`.
- The GlobalSuperAdmin → GlobalMobileSession lock order matches session revocation and global handoff paths. `FOR NO KEY UPDATE` also avoids the lock-upgrade race that a shared session lock could create when concurrent requests both refresh `lastUsedAt`.
- Session creation and revocation remain inside `withGlobalAdminContextTransaction`; no Global Super Admin bearer-token/session data is looked up or mutated by the global-session module using the root Prisma client.
- Added a CI source regression for the exact token-hash GUC, first-statement read-only bootstrap, absence of root Prisma in `global-session.ts`, global principal revalidation and deterministic source-session lock.
- This is source and regression-test work only. The new development branch has not run its exact-head test suite, type-check or production build. No Production RLS, role/grant, database, feature-flag or deployment change was made.
- Branch: `security/clear-mobile-handoff-context-20261225`, based on CLEAR PR #213 head `030fa9c`. Keep the Global Super Admin auth model and all mobile write capabilities unchanged until exact-head validation and a restricted-role policy test pass.
- Future RLS must define a purpose-bound SELECT policy for exact `app.current_public_global_mobile_session_token_hash` lookup on GlobalMobileSession and a separate global-admin policy for all session reads/writes. The hash marker must never authorize broad GlobalMobileSession or GlobalSuperAdmin enumeration.
## 16. Global mobile cross-tenant tenant-data reads (2026-12-25; development branch; CI pending)

- Added `withGlobalAdminOrganizationContextTransaction`, which opens one interactive transaction, validates/locks the Global Super Admin principal first, then installs the exact target `app.current_organization_id` context before the callback. This is distinct from ordinary officer `withOrganizationContextTransaction`; it retains both the global principal and the selected tenant boundary for the full read.
- The read-only Global Mobile tenant dashboard, Students roster, legacy Ledger, paginated Ledger and pending Remittances routes now pass their actual transaction client into the corresponding read model. They no longer complete global authorization, open a second unbound tenant-data transaction, and rely only on a prior in-memory Organization object.
- `dashboardSummary`, `listStudents`, `listLedger` and `listLedgerPage` accept an optional transaction. Existing officer/read callers retain their organization-context fallback; Global Super Admin callers provide the combined global+organization transaction. The paginated ledger now also uses `withOrganizationContextTransaction` when called without a supplied transaction, replacing its prior direct root-Prisma reads.
- Every global tenant data query continues to filter by the exact `org.id`, academic year and term as appropriate. All corresponding mobile global tenant endpoints remain GET-only; no financial or tenant mutations were added.
- **Global Maintenance review correction:** `app/api/mobile/global/maintenance/route.ts` already uses `withGlobalAdminContextTransaction` for notice listing, creation, cancellation/end-early and audit writes. No duplicate implementation change was made to that route.
- Added source regression coverage that all five global tenant read routes use the combined transaction helper, read models accept the passed Prisma transaction, and paginated ledger no longer calls root Prisma delegates.
- The exact development branch has not run tests, type-check, lint or production build. No Production RLS policy, role/grant, database mutation, feature-flag change or deployment was performed. Future RLS must explicitly combine `app.current_global_admin_id` with the selected `app.current_organization_id`; the organization GUC alone must not grant global bypass.
- Branch: `security/clear-mobile-handoff-context-20261225`, based on CLEAR PR #213 head `030fa9c`; no PR opened and no workflow dispatched.
## 17. Officer mobile bearer-session bootstrap (2026-12-25; development branch; CI pending)

- Added `app.current_public_mobile_session_token_hash` and `findPublicMobileSessionCandidate`. This bootstrap accepts only a 64-hex SHA-256 digest, begins with `SET TRANSACTION READ ONLY`, binds the exact token hash and selects only the candidate MobileSession ID, organization ID, officer ID, expiry and revocation state.
- `requireMobileOfficer` no longer uses root Prisma to resolve the token. It revalidates the candidate in `withOrganizationContextTransaction` and serially locks Organization (`FOR SHARE`), TenantUser (`FOR SHARE`) and MobileSession (`FOR NO KEY UPDATE`) in that order. This aligns authentication with status/organization/session revocation changes and prevents a shared-to-write lock upgrade when refreshing `lastUsedAt`.
- The final transaction still checks session token hash, organization ID, officer ID, revocation/expiry, live officer status, active organization, exact requested department slug and current tab grants. Inactive officer sessions are still revoked before returning 401; missing/disabled organizations are still denied.
- Session creation and revocation remain inside organization-context transactions. No bearer token is stored or returned by the bootstrap helper, and no permission is derived from a client-supplied role.
- Added regression coverage in the existing mobile v1.5 security contract suite for the exact token-hash GUC, read-only candidate lookup, absence of root Prisma in `lib/mobile/session.ts`, deterministic row-lock ordering and retention of officer-status/tab/department checks.
- This is source and test work only. The exact development branch has not run CI, isolated PostgreSQL runtime tests, TypeScript, lint or production build. No Production RLS, grants, DB operations, Vercel deployment or mobile build was performed.
- Branch: `security/clear-mobile-handoff-context-20261225`, based on CLEAR PR #213 head `030fa9c`. No new PR was opened and no workflow was dispatched.
## 19. Public mobile organization metadata bootstrap (2026-12-25; development branch; CI pending)

- Added `app.current_public_mobile_organization_slug` as a bounded public bootstrap selector. The helper normalizes and validates a single department slug, starts with `SET TRANSACTION READ ONLY`, and resolves only an active Organization using an exact `subdomain` predicate.
- The public snapshot is intentionally limited to `id`, `subdomain`, `name`, `status`, `type`, `logo`, `activeAy` and `activeTerm`. Inactive/archived organizations continue to return the same generic 404 and no extra data.
- `GET /api/mobile/orgs/[org]` now returns the safe organization profile and derives `periodClosed` within that same slug-scoped transaction. `GET /api/mobile/orgs/[org]/fees` reads only current-term CollectionSetup rows within that same transaction.
- `getOrgOr404` now delegates to the read-only helper and returns the bounded public snapshot rather than a full root-Prisma Organization model. Existing OTP/clearance/email-rotation callers consume only these selected public fields. `createMobileSession` now requires only `{id}` from its organization input, the only property it uses.
- `listMobileFeeItems` and `isPeriodClosed` accept an optional existing transaction and retain a protected organization-context fallback for non-public callers. The public routes pass the exact slug transaction to avoid reopening a generic tenant transaction.
- No financial write, OTP behavior, Android API contract, feature flag or Production policy was changed. A regression was added to the existing mobile v1.5 source contract for exact slug lookup, read-only status, limited fields, and same-transaction profile/fees reads.
- This is source/test work only. The latest exact branch has not been built, type-checked, linted or tested. No Production RLS/grant/database mutation, Vercel deploy, APK build or GitHub Actions dispatch occurred.
## 20. Student clearance OTP, throttle and session storage (2026-12-25; development branch; CI pending)

- Added separate transaction-local selectors for the student-clearance purpose, organization, exact student identifier, HMAC identity fingerprint, opaque VerificationToken identifier and opaque AuthThrottle key: `app.current_public_student_clearance_purpose`, `..._organization_id`, `..._student_id`, `..._identity_hash`, `..._token_identifier` and `..._throttle_key`.
- `requestStudentClearanceCode` applies source and account budgets using the exact HMAC throttle-key context, checks the exact guess-lock key, then resolves the Student by organization + case-insensitive Student ID + registered email and upserts only its exact OTP identifier in a purpose-bound transaction. Email is sent after commit; delivery-failure cleanup deletes only `{identifier, token}` for that request, never a newer code.
- `verifyStudentClearanceCode` spends the exact source/guess budgets, consumes the exact OTP identifier/token/expiry inside the exact student identity transaction, rechecks the live Student row, creates the opaque 10-minute session token in the same transaction and clears only the matching guess-lock key. Failed guesses still increment/lock and remove only the exact OTP row.
- `requireStudentClearanceSession` performs a read-only exact-identifier session bootstrap, validates tenant and academic-period claims, then re-reads that same token row and the current Student/email hash in a second read-only transaction before returning student data. This closes stale-token/revocation and changed-email gaps between initial lookup and current student validation.
- `revokeStudentClearanceSession` first proves the token is still valid for the current organization and period, then deletes only the exact opaque session identifier under the exact organization/student scope. The raw bearer token is never stored in PostgreSQL or placed in a GUC.
- `lib/mobile/student-clearance-auth.ts` no longer imports or calls root Prisma. AuthThrottle keys and VerificationToken identifiers are validated against narrowly allowed opaque namespaces before entering their exact-key GUC helpers.
- Added source regressions in `tests/mobile-v1.5-web-handoff.test.mjs` and `scripts/ci/tenant-context-core.test.mjs`. The existing `tests/ci-student-clearance-runtime.test.mjs` remains the disposable PostgreSQL HTTP/SMTP test for issue/verify, wrong/expired codes, lockout, own-record access, cross-tenant denial, period invalidation and revocation. No workflow was dispatched; exact-head runtime results remain pending.
- This is context/source plumbing, not Production RLS enforcement. Future policies must combine purpose + organization + student/email identity for Student reads; exact opaque identifier for VerificationToken OTP/session rows; and exact HMAC AuthThrottle key for rate-limit updates. None of these markers alone may authorize arbitrary Student, VerificationToken or AuthThrottle enumeration.
- No Production RLS, database grant, secrets, environment, feature flag, Vercel deployment or mobile build changed.
## 21. Shared department OTP issue/verify and lockout state (2026-12-25; development branch; CI pending)

- Added purpose-bound settings for department OTP issue/verify/demo-reviewer/cleanup, exact organization ID, exact TenantUser ID, keyed email digest and exact AuthThrottle key. The public candidate read first uses the normalized active department slug and a keyed email selector, returning only the candidate TenantUser ID.
- `issueDepartmentOtp` revalidates Organization and active TenantUser in `withPublicDepartmentOtpContextTransaction`, applies the 60-second send cooldown and daily cap through an exact `dept-otp-send:<userId>` throttle context, then writes OTP hash/expiry/attempt state under the exact organization/user/email-digest context. Email delivery remains post-commit; failure cleanup updates only the same `otpCode` hash so a newer code is never wiped.
- `verifyDepartmentOtp` revalidates the active Organization and TenantUser inside the same scoped transaction, reads only the exact `dept-otp-lock:<userId>` lock row, atomically increments/compares/consumes the OTP, clears a matching expired/wrong code, and sets a 30-minute lock after five wrong attempts. The global-admin email reservation and separate `issueSuperAdminOtp` delegation remain unchanged.
- The mobile demo-reviewer OTP shortcut now selects the candidate inside the same department/email transaction and writes only that user under the added exact user selector; it no longer uses root Prisma. Tenant account reactivation clears the same exact `dept-otp-lock:<userId>` through the throttle-key context inside its existing financial/organization transaction.
- `lib/department-otp.ts` and `lib/mobile/otp.ts` no longer use root Prisma. Source tests cover the purpose/org/user/email/throttle GUCs and the exact lock cleanup.
- The configured Global Super Admin identity check/delegation remains a separate platform control-plane check. It must not be folded into ordinary organization visibility or used to enumerate tenant users.
- This source/test work is not Production RLS enforcement. Future policies must limit OTP reads/writes to one active organization + one candidate user/email digest + purpose; AuthThrottle operations must match the exact generated lock/send key. No global OTP or tenant user enumeration should be enabled.
- The existing web auth/mobile OTP regression suite and the tenant-context-core GUC tests have been updated but not executed on this exact development head. Type-check, lint and production build remain pending. No CI was dispatched, and no Production policy/grant/database mutation or deployment occurred.


## 22. Global Super Admin OTP issue/verification and lockout state (2026-12-25; development branch; CI pending)

- Replaced the Global Super Admin OTP service's root-Prisma access with purpose-bound transaction helpers. Exact candidate discovery for a database-backed Global Super Admin starts with SET TRANSACTION READ ONLY, binds the normalized submitted email in app.current_public_global_admin_identity_email, allowing a future RLS policy to compare the row email directly and returns only the matching administrator's ID, email, full name, status, invitation expiry and session version. The configured bootstrap email remains a distinct environment-authorized identity with no fabricated GlobalSuperAdmin row.
- Issue, verify and delivery-cleanup transactions bind app.current_public_global_admin_otp_purpose, the normalized email in app.current_public_global_admin_otp_email, its HMAC digest, and the exact administrator ID (or the explicit bootstrap marker). The configured bootstrap identity is rechecked against the explicit environment enable switch; database-backed identities are re-read by exact ID and email, and must still be Active or have a live Pending invitation.
- Global Admin OTP VerificationToken records now use the opaque clear-global-admin:otp:<HMAC> identifier rather than the raw email address. Read and mutation paths add app.current_public_global_admin_otp_token_identifier; candidate discovery is read-only; the final verify transaction first serializes on the exact guess-throttle row, then re-reads the same token before consume. If a concurrent successful sign-in already consumed or replaced it, the stale attempt rolls back only its own guess admission. Failed delivery deletes only the exact identifier + token hash issued by that request.
- Guess and send budgets use separate HMAC-derived clear-global-admin:guess:<digest> and clear-global-admin:send:<digest> keys, each selected through app.current_public_global_admin_otp_throttle_key. The 5-minute OTP lifetime, five-guess budget, 30-minute lock, 60-second send cooldown and five-sends-per-hour limit are retained. Successful verification consumes the token, activates a still-valid Pending account or records an Active sign-in, writes the audit event and resets the exact guess key in the same scoped transaction.
- lib/super-admin-otp.ts no longer imports or calls the root Prisma client or the broad findEligibleGlobalAdmin lookup. Added source regressions for the selector registry and no-root-client contract. The duplicate department OTP email-hash selector entry in the shared context registry was removed while normalizing the new selector registry.
- Existing email-keyed legacy VerificationToken and AuthThrottle rows are not read by the new flow; this implementation does not perform a broad legacy-row cleanup. Existing OTPs issued by the old identifier scheme are therefore not accepted by the new flow and expire naturally. Any legacy data cleanup must be a separate, reviewed exact-key operation.
- This is context plumbing and source regression coverage only. It does not install RLS or database grants and does not prove that the selectors enforce isolation. Future policy design must constrain the read-only candidate to lower(email) = app.current_public_global_admin_identity_email and constrain final operations with the exact normalized OTP email plus administrator-ID selectors, constrain the opaque token and throttle keys, and model the no-row bootstrap audit exception without granting general GlobalSuperAdmin, VerificationToken, AuthThrottle or GlobalAdminAudit enumeration.
- No Production database policy/grant, database data, Neon resource, secret, feature flag, deployment or mobile build was changed. Exact-head tests, type-check, lint, build and restricted-role PostgreSQL policy tests remain pending. No GitHub Actions workflow was dispatched.


## 23. Global Super Admin identity registry and session validation (2026-12-25; development branch; CI pending)

- Removed direct root-Prisma access from lib/super-admin.ts. Database-backed invitation eligibility, privileged session revalidation and reserved-admin email checks now use lib/super-admin-identity-context.ts.
- findPublicGlobalAdminIdentityCandidate starts with a read-only transaction and binds one normalized email to app.current_public_global_admin_identity_email; the result is limited to that exact GlobalSuperAdmin row. This selector is intentionally the normalized email (not only its HMAC), so a future RLS policy can compare lower(email) to the transaction-local value using the existing schema.
- findPublicGlobalAdminSessionCandidate binds the exact GlobalSuperAdmin ID, session version and email, then returns only an Active row matching all three values. All privileged paths that call verifyGlobalAdminSession now share this read-only candidate check; bootstrap-admin verification remains environment-gated and does not require a fabricated database row.
- findPublicReservedGlobalAdminEmails checks only submitted, normalized candidate email values. It reuses one read-only transaction and processes batches of three exact addresses through a JSON email-list selector, with one bounded IN query per batch; it does not enumerate the GlobalSuperAdmin directory.
- Added source regressions that the public helper paths begin read-only, use the exact email/ID/version selectors, and that lib/super-admin.ts no longer imports or calls the root Prisma client.
- These helpers are still application-level context plumbing, not Production RLS enforcement. Future policies must separate exact email candidate/registry reads from exact ID+email+session-version checks. The reserved-email batch policy must compare GlobalSuperAdmin.email only against jsonb_array_elements_text of the exact transaction-local app.current_public_global_admin_identity_email_list setting. Do not grant broad GlobalSuperAdmin listing to a public/bootstrap runtime role.
- No Production database policy/grant, data, Neon resource, secret, feature flag, deployment or mobile build changed. Exact-head tests, TypeScript, lint, production build and restricted-role PostgreSQL policy tests remain pending; no GitHub Actions workflow was dispatched.


## 24. Student/officer email rotation and session revocation (2026-12-25; development branch; CI pending)

- Replaced root-Prisma operations in lib/email-rotation.ts with lib/email-rotation-db-context.ts. Every service read/write now receives one transaction client with the exact organization, purpose, actor, account ID, current email, target email and originating session key installed transaction-locally.
- Student and officer identity checks, duplicate-email preflight and final uniqueness checks are organization-scoped. Current-email and target-email GUCs are explicit so future RLS policies can compare the selected row fields without attempting to reverse an HMAC.
- VerificationToken reads/writes/deletes are bound to one opaque email-rotation OTP or verified-marker identifier. Student clearance-session revocation uses the exact opaque clear-student:session identifier. AuthThrottle operations use only exact HMAC-derived source/account keys selected through the email-rotation throttle GUC.
- Email delivery remains after token-issue commit. Failed delivery cleanup targets only the exact identifier + token digest. The final student/officer email update remains Serializable and atomically revalidates the active Organization, exact source session (student clearance-session token or officer MobileSession), officer current-email verification marker, consumes the new-address OTP, rechecks uniqueness, updates the account, revokes the relevant student/officer session(s), removes the officer verified marker where applicable and creates the redacted SystemLog event.
- Existing five-minute OTP expiry, ten-minute current-email verification marker, send cooldown/window and five-guess limit are retained. No finance, receipt, permission, enrollment or role mutations were added.
- Added selector-registry and service-source regressions. This is context plumbing, not installed RLS or restricted-role proof. Future policies must constrain Student/TenantUser by organization + exact account/current email, VerificationToken by exact identifier, AuthThrottle by exact key, MobileSession by organization + account and SystemLog inserts by exact organization/purpose.
- No Production database policy/grant, data, Neon resource, secret, feature flag, deployment or mobile build changed. Exact-head tests, TypeScript, lint, build and restricted-role PostgreSQL integration remain pending; no GitHub Actions workflow was dispatched.


## 25. Public Entity Admin login identity discovery, OTP and throttling (2026-12-25; development branch; CI pending)

- Replaced root-Prisma operations in app/api/entity-admin/login/route.ts with lib/entity-admin-login-context.ts. Public candidate discovery starts with SET TRANSACTION READ ONLY and binds one normalized submitted email; it returns only the candidate TenantUser ID, organization ID, role and minimal active-organization display fields. The issue transaction revalidates the selected account and active Organization before writing an OTP.
- Entity Admin OTP VerificationToken identifiers now use clear-entity-admin:otp:<HMAC>; send/guess AuthThrottle keys use clear-entity-admin:send:<HMAC> and clear-entity-admin:guess:<HMAC>. The raw email is no longer embedded in token identifiers or throttle keys. OTP hashing is HMAC-based using the configured AUTH_SECRET/NEXTAUTH_SECRET.
- Request delivery is post-commit; failed delivery deletes only the exact token identifier + stored token value. Candidate discovery and token bootstrap use separate purpose scopes; issue/verify/cleanup scopes carry exact email and, when available, organization and TenantUser ID.
- Verification serializes attempts on the exact guess-throttle key, re-reads the exact token after admission, locks the matching TenantUser and Organization rows with FOR SHARE, and confirms active status, current email, organization and admin role before consuming the OTP. Success consumes the token and resets only the matching guess counter in the same Serializable transaction. A stale token snapshot rolls back only its own admission.
- The configured Global Super Admin branch continues using the separate protected Global Super Admin OTP and identity helpers; it does not need a TenantUser duplicate. The existing group-conflict behavior and stable organization selection remain.
- Added selector and source regressions. These changes are application-level context plumbing only, not active RLS enforcement. Future policy design must allow public read-only discovery by exact email, then restrict issue/verify account reads to exact email + organization + TenantUser ID, token access to one opaque identifier, and AuthThrottle access to one opaque key. Organization access for candidate discovery must remain limited to organizations related to the matching email's active eligible TenantUser rows.
- No Production database policy/grant, data, Neon resource, secret, feature flag, deployment or mobile build changed. Exact-head tests, type-check, lint, production build and restricted-role PostgreSQL integration remain pending; no GitHub Actions workflow was dispatched.


## 26. Shared web/API permission guard organization resolution (2026-12-25; development branch; CI pending)

- Removed the final direct root-Prisma Organization lookup from lib/permissions.ts::loadAccess. Normal tenant sessions now resolve the exact normalized slug through findPublicActiveOrganizationAccessCandidate, a read-only helper that returns only the matching Active Organization ID, slug, name and status.
- Global Super Admins are verified first, converted to the exact ID/email/session-version principal, and resolve the requested organization through withGlobalAdminContextTransaction. This retains the explicitly authorized ability to inspect inactive/archived organizations while keeping that exception unavailable to ordinary tenant sessions.
- The resulting organization candidate is not itself authorization. The existing tenant path still compares the signed session organization ID to the resolved organization and reloads the active TenantUser and current role/tab grants through the financial transaction context. Global Super Admin checks remain independent from TenantUser membership.
- Added a source regression that the shared permission guard no longer accesses root Prisma and that Global Admin target resolution occurs only after Global Super Admin session verification. Added the exact public organization-slug selector to the core GUC test.
- This remains context plumbing; no RLS or database grants are installed. Future policy must allow exact slug SELECT only for Active organizations under app.current_public_organization_access_slug, while inactive/archived lookup is available only under the verified global-admin GUC. The subsequent membership query and tenant finance/action query must remain within their existing verified contexts.
- No Production database policy/grant, data, Neon resource, secret, feature flag, deployment or mobile build changed. Exact-head tests, TypeScript, lint, production build and restricted-role PostgreSQL integration remain pending; no GitHub Actions workflow was dispatched.


## 27. Backup/restore target organization bootstrap (2026-12-25; development branch; CI pending)

- Removed direct root-Prisma Organization lookups from app/api/backup/route.ts and app/api/restore/route.ts. Both endpoints now call resolveSessionOrganizationTarget before authorizing or reading/writing backup data.
- For ordinary tenant sessions, the target must equal the signed-in session organization ID and department slug. The helper resolves only that Active organization through the read-only exact-slug bootstrap; caller-supplied orgId/department cannot redirect the request to another tenant.
- For Global Super Admin sessions, the helper first verifies the signed global ID/email/session-version principal, then resolves the explicitly selected organization by ID or slug inside withGlobalAdminContextTransaction. This retains the intended ability to export/restore inactive or archived organizations only for verified Global Super Admins.
- The selected target is still passed through requireOrgAdmin, which independently revalidates organization scope and the active TenantUser role/tab for ordinary tenant users. Export/import data operations remain inside withFinancialContextTransaction, which revalidates the authority again in the transaction that performs the data access.
- No backup wire-format, AES-256-GCM authenticated encryption, upload limit, restore table/field allowlist, cross-tenant collision checks, foreign-key ownership checks or import audit semantics were changed. Added source regression coverage for no-root-Prisma target lookup and preservation of the financial transaction boundary.
- This remains context plumbing, not installed RLS. Future policy must keep tenant target resolution limited to the active exact slug plus signed-session organization match, while the Global Super Admin lookup must require the verified global principal. Backup export/import tables still require their existing per-organization policies and restricted-role two-tenant tests.
- No Production database policy/grant, data, Neon resource, secret, feature flag, deployment, mobile build or GitHub Actions workflow was changed. Exact-head tests, TypeScript, lint, production build and restricted-role PostgreSQL integration remain pending.

## 28. Scheduled backup organization discovery (2026-12-25; development branch; validation pending)

- Replaced the scheduled backup route's direct root-Prisma `prisma.organization.findMany` with `listAutomatedBackupOrganizationCandidates`. The route authenticates the `CRON_SECRET` first using a constant-time comparison before invoking the inventory helper.
- Organization discovery now runs in a dedicated read-only transaction under the fixed `app.current_worker_scope = automated-backup-organization-inventory` capability. The helper selects only `Organization.id` and `Organization.subdomain`, with deterministic ID ordering; it does not load tenant records, organization display fields, users, or backup content.
- Every organization snapshot remains a separate `withOrganizationContextTransaction(orgId, ...)` transaction. Existing AES-256-GCM authenticated encryption, external Blob upload, per-organization audit write, and non-disclosure of backup URLs in the cron response remain unchanged.
- The worker-scope helper uses a fixed allowlist and verifies the transaction-local setting before running the query. The scope is not authentication, a database isolation boundary, or a substitute for an RLS policy.
- Future RLS/least-privilege work must give the scheduled backup worker only column-level SELECT on `Organization.id` and `Organization.subdomain` under this exact worker-scope policy. It must not receive broad Organization reads or tenant-data grants through the inventory capability. Backup payload reads/writes continue to require their own per-organization policies and restricted-role tests.
- Added source regressions for fixed scope installation, fail-closed scope verification, timing-safe cron authentication, read-only inventory and the minimal selected columns. Extended the guarded local-only `clear_ci` PostgreSQL fixture to prove column-level access, scope denial for the unrelated receipt worker, and read-only behavior. Neither the source tests nor the PostgreSQL fixture has been run on this exact branch head; TypeScript, lint and production build also remain pending. No GitHub Actions workflow, Production database policy/grant, data, Neon resource, deployment, Blob operation or secret was changed.

## 29. Native mobile finance-review read isolation (2026-12-25; development branch; validation pending)

- The authenticated `GET /api/mobile/orgs/:org/finance-review` route previously called the root Prisma client directly for Penalty, CashAdvance, Audit (liquidation) and Collection reads after checking the mobile officer's role. Those reads now execute through `withOrganizationContextTransaction(org.id, ...)` using the organization resolved from the verified officer session.
- Removed the root Prisma import from this route. Query filters, active academic period, sort order, cursor binding, 40-row cap, selected columns, amount conversion, API response shape and read-only behavior were preserved.
- Added source regressions to assert all four model reads are transaction-scoped and occur after officer authorization. The source regression, TypeScript, lint, production build and restricted-role PostgreSQL suite have not yet been run on this head.
- This closes one verified application access-path gap but is not proof of RLS enforcement. The future Penalty, CashAdvance, Audit and Collection policies must still apply organization isolation to these reads, and the route must be exercised under the restricted runtime role with two tenant fixtures.
- No Production database policy/grant, data, Neon resource, deployment, financial record, or GitHub Actions workflow was changed.

## 30. Public organization registration OTP and initial tenant provisioning scopes (2026-12-25; development branch; validation pending)

- Replaced direct root-Prisma access in the public registration request and verification routes with purpose-bound context transactions. OTP request now binds the normalized submitted administrator email and exact proposed subdomain in a Serializable transaction; Organization duplicate-slug lookup is exact and registration reads/mutations are limited to the matching email.
- Preserved the existing registration behavior: registration stays opt-in, the code expires after ten minutes, the five-attempt limit increments even for invalid guesses, resend cooldown and daily cap remain, and delivery stays after the issue transaction commits. Verification locks/claims one exact registration ID; failed provisioning releases only the exact verified claim.
- Verification and retry use distinct registration purposes (`verify` and `provision-reset`); successful provisioning uses `provision` plus the exact registration ID, administrator email, proposed subdomain and exact Global Super Admin email identity selector. No public registration path receives broad GlobalSuperAdmin or Organization directory access.
- After the new Organization ID is generated, the initial AcademicPeriodConfig, owner TenantUser and SystemLog rows are written with that exact new organization ID installed as `app.current_organization_id` in the same transaction. This applies to the initial tenant bootstrap writes; the organization creation itself remains under its separate verified Global Admin or public registration scope.
- Future RLS must constrain public registration rows by exact admin email / registration ID and purpose, constrain the duplicate Organization subdomain lookup to the exact proposed slug, and permit the public Global Super Admin registry check only against the exact submitted email. The provisioning path also uses a narrow `Organization.schoolGroup` count for the proposed group; that rule must not become general Organization enumeration. The maintenance policy/notice read inside provisioning also needs a separately reviewed bounded capability.
- Added source regressions for the new purpose/email/subdomain/ID selectors and absence of root Prisma in both public routes. Tests, type-check, lint, production build and restricted-role RLS tests remain pending. No Production policy/grant, data, secret, Neon resource, deployment or workflow was changed.

## 31. Tenant-bound Server Action entry points and arrears reporting (2026-12-25; development branch; validation pending)

- Removed post-authorization root Organization lookups from Cashier Remittance, Collectibles, Collections/Arrears, Liquidations, Students Roster, Void Center, and authenticated Remittance review actions. These paths now use the organization ID returned by `requireTabAccess` or reload only required fields inside `withOrganizationContextTransaction`.
- Academic Period Setup now derives organization ID from the verified officer and reads the active academic period within organization context. The setup/logo action no longer accepts a client-posted organization ID as authority: `EditLogoForm` sends the department route, `requireSetupOrganization` resolves the verified session tenant, and both prior-logo lookup and logo update occur inside the financial transaction context.
- Moved the complete arrears-reconciliation report into one `withFinancialContextTransaction` using `financialTenantContextForOfficer`. Organization display/active-period fields, academic calendar, historical debts, penalties, collectibles, student records, settlements, fee setups and the report audit row share the same RepeatableRead transaction.
- The general department-action membership helper now revalidates tenant membership through `withOrganizationContextTransaction` and resolves Global Super Admin access only through `withGlobalAdminOrganizationContextTransaction`. The self-service email action obtains its organization from `requireTenantMember`. Removed the obsolete duplicate account-status Server Action from `app/department/[department]/auth-actions.ts`; the current User Management action already has the tenant-scoped implementation.
- These are application context migrations, not active RLS enforcement. Each affected model still requires its table policy, and Global Admin paths must remain separate from TenantUser membership. The client-visible department or organization identifier is only a selector; authorization comes from the signed session and same-transaction revalidation.
- Added source regression coverage for the changed action modules, logo form, arrears report, public remittance and new selector helper. TypeScript, lint, production build and restricted-role PostgreSQL tests have not been run on this exact head. No Production policy/grant, database data, Neon resource, deployment or GitHub Actions workflow was changed.

## 32. Public online remittance rate-limit and submission scope (2026-12-25; development branch; validation pending)

- The public payment-proof flow no longer resolves Organization through root Prisma. It uses the read-only exact Active-slug candidate lookup and carries the resulting server-resolved organization ID forward.
- Added separate public-remittance purposes: `rate-limit` for the ten-minute IP-derived AuthThrottle upsert and `submit` for the actual financial submission. The rate-limit transaction binds one exact organization ID and one bounded `public_remit_<organization>_<IP-hash>` key; it preserves the atomic upsert, five-attempt ceiling and ten-minute window.
- The final student lookup, period/ledger checks, Fee Setup validation, duplicate channel/reference check, OnlineRemittance insert and SystemLog write execute inside the existing Serializable public financial transaction with both the normal organization selector and the exact public-remittance submit purpose/organization selectors installed.
- Authenticated remittance verification/rejection now uses the verified officer's organization ID instead of repeating an unscoped Organization lookup. Removed an unused root-client student resolver.
- Future RLS must permit the Active public slug lookup only under its exact slug selector, permit AuthThrottle rate-limit upsert only for the exact throttle key and rate-limit purpose, and permit the public submission to read its own organization's limited student/period/setup rows and insert only the expected remittance/system-log data under `submit`. It must not grant public access to remittance review or unrelated financial records.
- Source tests were added for fixed selector values, same-client context installation, absence of root Prisma in the remittance action, and preservation of the rate-limit window. These tests, TypeScript, lint, build and the restricted-role PostgreSQL suite remain pending; no Production policy/grant or other external resource was changed.

## 33. Public mobile organization directory read scope (2026-12-25; development branch; validation pending)

- Replaced the public `GET /api/mobile/orgs` route's root-client Organization `findMany` with `listPublicMobileOrganizationDirectory`. The helper opens a read-only transaction under the fixed `app.current_public_organization_directory_purpose = mobile-public-directory` capability.
- The query returns only Active organizations and selects only the six fields actually used by the mobile serializer: `subdomain`, `name`, `type`, `logo`, `activeAy` and `activeTerm`. It does not select organization IDs, status, school-group membership, reports, finance configuration, contact data or other private fields. Ordering remains by organization name.
- The Play demo-reviewer exclusion behavior is preserved: the demo slug is excluded while reviewer sign-in is disabled and may be listed only while the reviewer flag is enabled.
- Future RLS and column grants must pair this fixed purpose selector with a public directory policy that exposes only Active rows and only the six selected columns. Public directory access must not grant Organization mutation rights, tenant relations, admin membership or global control-plane data.
- Added source regression coverage and extended the guarded local-only `clear_ci` PostgreSQL fixture to prove that the directory purpose exposes only two synthetic Active organizations, hides an Inactive organization, denies private columns, and returns no rows without the purpose selector. These checks have not been run on this exact head. TypeScript, lint, production build and the complete restricted-role integration suite remain pending. No Production policy/grant, data, secret, Neon resource, deployment or GitHub Actions workflow was changed.

## 34. Global Mobile Session schema diagnostic boundary (2026-12-25; development branch; validation pending)

- Replaced direct root-Prisma `GlobalMobileSession` queries in the one-time `/api/internal/db-identity` endpoint and preview-only Android `/api/mobile/health` endpoint with `probeGlobalMobileSessionSchema`. Both routes retain their prior strict gates: the internal endpoint still requires Production environment, explicit enable flag, separately provisioned timing-safe verification token and expected endpoint ID; the mobile endpoint remains restricted to the exact preview environment and branch.
- The shared helper opens a read-only transaction and binds two fixed selectors: `app.current_schema_probe_purpose = global-mobile-session-schema-probe` and `app.current_schema_probe_global_mobile_session_id = __clear_diag_never_exists__`. It performs only an exact-ID `findFirst` selecting `id`, discards the result and returns no session data.
- Future RLS and column grants must restrict this capability to the exact purpose + sentinel and `GlobalMobileSession.id` only. The endpoint must never be used to enumerate or inspect bearer sessions. The ordinary mobile/global authorization flow remains separately bound to exact token-hash bootstrap and verified Global Super Admin transactions.
- Added source tests and extended the guarded local-only `clear_ci` PostgreSQL fixture to prove exact purpose/ID visibility, read-only access, private-column denial and zero visibility without the selectors. The source and PostgreSQL tests have not been run on this head; TypeScript, lint and production build remain pending. No Production policy/grant, session data, secret, Neon resource, deployment or GitHub Actions workflow was changed.

## 35. CLEAR AI aggregate reads and quota admission (2026-12-25; development branch; validation pending)

- Replaced root-client reads in `lib/ai/officer-assistant.ts` with `withFinancialReadOnlyContextTransaction`. Organization tier/status and the Collection, Audit and CashAdvance aggregates now run in one explicit PostgreSQL READ ONLY / RepeatableRead transaction with the active tenant membership and required officer identity revalidated in the same transaction.
- AI prompt context remains aggregate-only: no student names/IDs, individual balances, receipt references, or account details are loaded. Module visibility still follows the officer's authorized tabs and the paid-tier / server-side rollout checks; Global Super Admin is excluded.
- Quota admission in `lib/ai/quota.ts` now requires the verified officer ID and runs the tenant advisory lock, per-officer and per-tenant SystemLog counts, and the admission SystemLog insert in one `withFinancialTransaction` bound to the organization and exact officer ID/email. Failed provider calls still count as admitted attempts; the quota remains atomic under concurrent requests.
- The AI route passes `access.officer.id` to quota reservation. Added tests assert the read-only transaction, aggregate-only queries, scoped quota transaction and no-root-Prisma contract. No AI enablement flags, Gemini credentials, provider calls, user data or external service settings were changed.
- This is application context plumbing and source regression coverage, not active RLS. Future policies must keep Organization, Collection, Audit and CashAdvance reads tenant-scoped; SystemLog quota count/insert must require the exact organization and officer identity while preventing other SystemLog enumeration. TypeScript, lint, build, source tests and restricted-role PostgreSQL tests remain pending; no Production policy/grant or GitHub Actions workflow was changed.

## 36. Public maintenance status and tenant-targeted write-guard scope (2026-12-25; development branch; validation pending)

- Added fixed public maintenance selectors `app.current_public_maintenance_purpose` and `app.current_public_maintenance_tenant_slug`. The only accepted purpose is `public-maintenance-state`; the tenant selector is either one normalized slug or the non-slug sentinel `__global__`.
- `maintenanceForTenant` and `maintenancePublicState` no longer use a root Prisma fallback. Public reads open a read-only transaction, bind both selectors, and query only `GLOBAL` plus the exact requested `tenant:<slug>`. MaintenancePolicy and MaintenanceNotice queries use explicit minimal selects; public notices remain capped at 12 and only existing public display fields are returned.
- `assertMaintenanceWritesAllowed` now validates and deduplicates target slugs, always checks the GLOBAL policy, checks each requested tenant separately, and reads through the same purpose-bound context. When a caller supplies an existing transaction, the selector is installed on that same transaction/snapshot; otherwise the service opens a read-only transaction. It performs no maintenance writes.
- The Global Maintenance Manager page and its Server Actions retain their separate verified Global Super Admin control-plane transactions for policy, notice, audit and organization-directory operations. The public maintenance selectors must never be treated as a substitute for Global Admin authority.
- Added source regressions and a synthetic local-only PostgreSQL fixture: `school-alpha` sees GLOBAL + `tenant:school-alpha`, the global-only sentinel sees GLOBAL only, and missing either purpose or tenant/global selector sees no rows. The probe policies also require both selectors explicitly. These checks have not been run on this exact head; type-check, lint, build and full restricted-role PostgreSQL suite remain pending. No Production policy/grant, maintenance setting, data, Neon resource, deployment or GitHub Actions workflow changed.
- Future RLS must make this a SELECT-only public capability. Policy predicates must require both fixed purpose and a non-empty tenant/global selector, then expose GLOBAL plus one exact tenant key; they must not grant mutation, maintenance history or other tenants. Global Admin CRUD remains separately authorized by the exact verified global principal and its dedicated role/grants.

## 37. Shared SystemLog helper write scope (2026-12-25; development branch; validation pending)

- Removed the shared `lib/logger.ts` root Prisma SystemLog insert. Strict and non-blocking log helpers now use `withOrganizationContextTransaction` and write only with the exact supplied organization ID installed as transaction-local organization context.
- The current mobile sign-in call site supplies the organization resolved from the requested public mobile slug and invokes the logger only after `verifyMobileCode` succeeds and the mobile session has been issued. The helper's organization ID must continue to come from a server-verified tenant or worker path; the context helper itself is not authentication.
- Added source regression coverage for the transaction-scoped insert and verified mobile call ordering. Remaining callers of the shared helper, if added in future, must preserve the same server-side organization verification before invoking it.
- Future RLS must limit SystemLog INSERT to the exact organization context and an allowlisted action policy; it must not grant broad SystemLog reads or permit cross-tenant audit insertion. The source tests, TypeScript, lint, production build and restricted-role PostgreSQL tests remain pending. No Production audit rows, policy/grants, data, external resources or GitHub Actions workflows were changed.
