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
