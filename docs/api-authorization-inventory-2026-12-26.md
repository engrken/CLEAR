# CLEAR API and Server Action authorization inventory

**Baseline snapshot:** `main` at `7c4ff46c649bd8dafc3cbc56ea63a39b0c049a61`  
**Reviewed security branch:** `security/clear-rls-audit-ops-design-20261228` at `f66c767c6b4e99c2e45c3dfc1a6579a25aff8c8f`  
**Inventory date:** 2026-12-29  
**Scope:** source-tree inventory plus sampled guard review; not a live Production penetration test.

## Size and route families

The repository contains **73** API Route Handler files under `app/api` and **26** dedicated Server Action modules whose filenames contain `actions.ts` / `action.ts`.

| Route family | Handler files |
|---|---:|
| `/api/ai/` | 1 |
| `/api/auth/` | 2 |
| `/api/backup/` | 1 |
| `/api/cron/` | 2 |
| `/api/department/` | 3 |
| `/api/entity-admin/` | 1 |
| `/api/health/` | 1 |
| `/api/internal/` | 1 |
| `/api/maintenance/` | 2 |
| `/api/mobile/` | 56 |
| `/api/public/` | 2 |
| `/api/restore/` | 1 |
| **Total API routes** | **73** |

## Route Handler manifest

- `app/api/ai/[department]/route.ts`
- `app/api/auth/[...nextauth]/route.ts`
- `app/api/auth/send-otp/route.ts`
- `app/api/backup/route.ts`
- `app/api/cron/backup/route.ts`
- `app/api/cron/digital-receipts/route.ts`
- `app/api/department/[department]/auth/request-code/route.ts`
- `app/api/department/[department]/onboarding/route.ts`
- `app/api/department/[department]/presence/route.ts`
- `app/api/entity-admin/login/route.ts`
- `app/api/health/route.ts`
- `app/api/internal/db-identity/route.ts`
- `app/api/maintenance/notices/route.ts`
- `app/api/maintenance/status/route.ts`
- `app/api/mobile/global/auth/request-code/route.ts`
- `app/api/mobile/global/auth/session/route.ts`
- `app/api/mobile/global/auth/verify-code/route.ts`
- `app/api/mobile/global/auth/web-handoff/route.ts`
- `app/api/mobile/global/maintenance/route.ts`
- `app/api/mobile/global/orgs/[org]/dashboard/route.ts`
- `app/api/mobile/global/orgs/[org]/ledger/page/route.ts`
- `app/api/mobile/global/orgs/[org]/ledger/route.ts`
- `app/api/mobile/global/orgs/[org]/remittances/route.ts`
- `app/api/mobile/global/orgs/[org]/students/route.ts`
- `app/api/mobile/global/overview/route.ts`
- `app/api/mobile/global/provisions/manage/route.ts`
- `app/api/mobile/global/provisions/route.ts`
- `app/api/mobile/global/write-capabilities/route.ts`
- `app/api/mobile/health/route.ts`
- `app/api/mobile/orgs/[org]/academic-calendar/route.ts`
- `app/api/mobile/orgs/[org]/auth/request-code/route.ts`
- `app/api/mobile/orgs/[org]/auth/session/route.ts`
- `app/api/mobile/orgs/[org]/auth/verify-code/route.ts`
- `app/api/mobile/orgs/[org]/auth/web-handoff/route.ts`
- `app/api/mobile/orgs/[org]/clearance/auth/request-code/route.ts`
- `app/api/mobile/orgs/[org]/clearance/auth/session/route.ts`
- `app/api/mobile/orgs/[org]/clearance/auth/verify-code/route.ts`
- `app/api/mobile/orgs/[org]/clearance/email-change/confirm/route.ts`
- `app/api/mobile/orgs/[org]/clearance/email-change/request-new/route.ts`
- `app/api/mobile/orgs/[org]/clearance/route.ts`
- `app/api/mobile/orgs/[org]/collectibles/route.ts`
- `app/api/mobile/orgs/[org]/dashboard/route.ts`
- `app/api/mobile/orgs/[org]/fees/route.ts`
- `app/api/mobile/orgs/[org]/finance-review/route.ts`
- `app/api/mobile/orgs/[org]/ledger/page/route.ts`
- `app/api/mobile/orgs/[org]/ledger/route.ts`
- `app/api/mobile/orgs/[org]/onboarding/route.ts`
- `app/api/mobile/orgs/[org]/payments/route.ts`
- `app/api/mobile/orgs/[org]/portal/route.ts`
- `app/api/mobile/orgs/[org]/presence/route.ts`
- `app/api/mobile/orgs/[org]/profile/email/confirm/route.ts`
- `app/api/mobile/orgs/[org]/profile/email/request-current/route.ts`
- `app/api/mobile/orgs/[org]/profile/email/request-new/route.ts`
- `app/api/mobile/orgs/[org]/profile/email/verify-current/route.ts`
- `app/api/mobile/orgs/[org]/proofs/route.ts`
- `app/api/mobile/orgs/[org]/realign-review/route.ts`
- `app/api/mobile/orgs/[org]/reference-search/route.ts`
- `app/api/mobile/orgs/[org]/remittances/[id]/route.ts`
- `app/api/mobile/orgs/[org]/remittances/pending/route.ts`
- `app/api/mobile/orgs/[org]/report-signatories/route.ts`
- `app/api/mobile/orgs/[org]/reports/route.ts`
- `app/api/mobile/orgs/[org]/route.ts`
- `app/api/mobile/orgs/[org]/setup-review/route.ts`
- `app/api/mobile/orgs/[org]/students/manage/route.ts`
- `app/api/mobile/orgs/[org]/students/route.ts`
- `app/api/mobile/orgs/[org]/users/manage/route.ts`
- `app/api/mobile/orgs/[org]/users/route.ts`
- `app/api/mobile/orgs/[org]/void-audit/route.ts`
- `app/api/mobile/orgs/[org]/write-capabilities/route.ts`
- `app/api/mobile/orgs/route.ts`
- `app/api/public/organization-registration/route.ts`
- `app/api/public/organization-registration/verify/route.ts`
- `app/api/restore/route.ts`

## Server Action manifest (26 modules)

- `app/dashboard/actions.ts`
- `app/dashboard/entity/actions.ts`
- `app/dashboard/provisions/actions.ts`
- `app/dashboard/provisions/maintenance/actions.ts`
- `app/dashboard/provisions/super-admin-actions.ts`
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
- `app/department/[department]/actions.ts`
- `app/department/[department]/auth-actions.ts`
- `app/department/[department]/clearance/actions.ts`
- `app/email/preferences/actions.ts`

## Authorization contracts verified in representative source files

| Surface | Current guard pattern observed | Security test / outstanding requirement |
|---|---|---|
| Department financial actions | `requireTabAccess(tab, department)`, server-resolved Organization id, tenant-filtered queries, financial transaction/academic-period guards. | Keep actor role, requested department, organization id, period, and row ownership in the same authoritative decision. Test each action with tenant A credentials requesting tenant B. |
| User management | `requireOrgAdmin(department)`; target queries constrained to the authenticated organization; protected master/global-admin email checks. | Preserve self-account and last-active-admin safeguards; test disabled/revoked global accounts and organization mismatch. |
| Global provisioning / maintenance | `requireSuperAdmin()` or `requireSuperAdmin(true)`; central provisioning core and audited maintenance operations. | Ensure every mutation has a database-verified global admin identity and session version; distinguish maintenance recovery privilege from ordinary global admin. |
| Department-wide convenience actions | `app/department/[department]/actions.ts` resolves organization and calls a custom `requireOrganizationAccess` that verifies global-admin identity/session version or tenant-session scope before membership lookup. | This is a high-value shared surface: test forged role claims, reserved email with invalid/revoked session, wrong organization id and global-admin expiry. |
| Student clearance history | `requireTabAccess('tab-clearance', slug)`, Organization lookup, Student query scoped by organization id. | Test cross-tenant student identifier reuse and no unauthorized disclosure. |
| Officer email preferences | `auth()`, exact session `organizationId`, active TenantUser by same organization/email; preference row keyed by organization/email. | Test wrong-tenant slug, inactive account, and email normalization collisions. |
| Email-link preferences | Signed preference token resolves organization/email; writes only that organization/email row. | Test tampered, expired, wrong-purpose and replayed links. |
| Backup / restore | Dedicated Global Admin or organization administrator checks; restore has same-origin guard and streamed size cap; restore writes run in organization-scoped transaction. | Continue to test tampered/foreign-tenant encrypted backups, failed restore atomicity, and no writes on denied access. |
| Mobile Global / officer endpoints | Separate global bearer sessions versus tenant officer sessions; capability gates and organization-bound data queries. | Synthetic two-organization runtime tests already exist for clearance/global tenant flows; complete the negative cases for every write-capable mobile route. |

## Existing regression controls

- `tests/tenant-session-scope.test.mjs` covers same-tenant, cross-tenant reuse, missing/malformed tenant identifiers, and case-sensitive immutable identifiers.
- `tests/ci-student-clearance-runtime.test.mjs` exercises real route handlers against disposable PostgreSQL and expects an officer bearer from tenant A to receive 403 when requesting tenant B.
- `tests/ci-tenant-composite-fks.test.mjs` checks organization-scoped composite foreign keys using synthetic records.
- `tests/mobile-global-tenant.test.mjs`, `tests/mobile-roster-write-contract.test.mjs`, and mobile role/security tests cover read-only/global/tenant behavior.
- CLEAR PR #211 is a read-only tenant database posture audit. PR #213 adds transaction-local organization context and synthetic forced-RLS integration tests. Neither is proof that RLS is enabled on every Production table.
- CLEAR PR #216 proposes append-only Global Admin audit triggers; database owner/superuser access can still bypass those triggers.

## Remaining route-by-route verification

The manifest is complete as a file-tree count, but the sampled guard review above is not a per-export adversarial test. Finish by recording every handler's method, authentication function, principal type, organization-resolution source, target-row ownership condition, Global Admin exception, capability flag, side effect, audit event, and corresponding positive/negative test. Pay special attention to:
- public/auth endpoints and account-enumeration behavior;
- the 56 mobile handlers, including all methods within a single route file;
- backup/restore and cron handlers;
- public organization registration and email-link preference flows;
- global admin tenant switching and all mobile write-capability gates.

Do not infer protection from the UI, route path, middleware alone, a JWT role string, or the fact that a helper exists. Each actual operation must revalidate the current identity and tenant in its own server execution path. No Production rows or credentials were used to produce this inventory.


## 2026-12-28 follow-up — Global Mobile tenant read transaction scope

The Global Mobile cross-tenant read handlers now use a single transaction-bound helper for:
- `GET /api/mobile/global/orgs/[org]/dashboard`
- `GET /api/mobile/global/orgs/[org]/students`
- `GET /api/mobile/global/orgs/[org]/ledger`
- `GET /api/mobile/global/orgs/[org]/ledger/page`
- `GET /api/mobile/global/orgs/[org]/remittances`

The transaction:
1. Revalidates the Global Super Admin through the existing control-plane helper and holds the administrator row lock.
2. Rechecks and holds a `FOR SHARE` lock on the exact `GlobalMobileSession`, matching session ID, global admin ID, normalized email, session version, non-revoked status and database-side expiry.
3. Resolves and locks the selected Organization by its normalized subdomain.
4. Sets and verifies `app.current_organization_id` transaction-locally on that same Prisma transaction client.
5. Executes the tenant-owned data reads through that client before releasing the locks.

The shared dashboard, roster and legacy ledger readers now accept an optional, trusted `Prisma.TransactionClient`; ordinary tenant routes continue to open their own organization context. Paginated ledger reads were changed from root-Prisma queries to a transaction client as well, using an organization-context transaction for ordinary callers and the supplied context for Global Mobile.

Existing organization ID, academic year/term filters, cursor validation, read-only methods and response shapes are preserved. The pending-remittance endpoint now uses the same session-bound tenant transaction rather than opening a separate global-admin transaction after authorization.

This is an application transaction/authorization hardening step and RLS-context plumbing only. It does not install or activate Production RLS, restrict the Production role, prove two-tenant isolation under the restricted role, or complete the full 73-route/26-Server-Action adversarial inventory. The follow-up is tracked in Draft PR #225; automated validation is pending.


### Regression-test follow-up — shared dashboard wrapper shape (2026-12-28)

The source-contract suite initially failed because the dashboard read helper call spans multiple lines:

withMobileOrganizationReadTransaction(
  org, transaction,

The regression now asserts the shared helper invocation and the supplied org, transaction arguments independently, while also checking that the helper defaults ordinary mobile callers to withOrganizationContextTransaction(org.id, operation). This guards both the Global Mobile reuse path and the existing tenant mobile path without assuming source formatting.


### Regression coverage — Global Mobile route callback transaction (2026-12-28)

Expanded existing parity tests to track the changed Global Mobile route boundary, not only the newly added focused test:

- Android all-period activity pagination checks the global callback carries the validated transaction into `listLedgerPage`, and corrected the parallel officer route fixture to reference the officer route.
- Mobile web v1.3.0 read-only backend checks the same callback and paginated ledger transaction path.
- Global role parity checks that all four global tenant GET paths use the callback, the wrapper retains global-admin authentication, and there are no legacy helper calls in those routes.
- Overview privacy parity verifies dashboard financial summary reads receive the same tenant transaction.
- Ledger precision/read parity verifies the legacy array endpoint passes the same transaction into the existing read model.

All write endpoints remain outside this cross-tenant read helper; Global Mobile continues to be GET-only for dashboard/roster/activity/remittance inspection. The previous compatibility resolver that returned an organization after its authorization transaction closed has been removed. All five tenant data routes must use the callback helper so future callers cannot silently split identity validation from the read. This is a source-contract update; it does not replace adversarial two-organization tests under the restricted production role.


### Removal of the unscoped compatibility resolver (2026-12-28)

After the five Global Mobile tenant-data routes were migrated, the legacy requireGlobalMobileTenant resolver had no remaining application callers. That resolver returned an Organization object after its admin/session transaction had closed, allowing a future caller to perform an out-of-transaction tenant read. The unused export has been removed. The transaction-bound withGlobalMobileTenantContext callback is now the only supported tenant-data boundary, and regression tests explicitly reject reintroducing the old resolver.


## Integrated Global Mobile transaction-bound reads: validation result (2026-12-28)

The composed stack `#213 → #224 → #225` was validated through draft-only main-targeted PR #226 at `03312f539767737037872ee30e76cc91dba3639f`. All required jobs completed successfully:

- GitHub release checks: web/Android release guards, web lint, full Next.js production build against disposable PostgreSQL, source regressions, request-body byte limits, quota concurrency, RLS transaction-context synthetic tests, append-only audit triggers and main-ruleset/time contracts.
- Dedicated migration rehearsal, synthetic receipt-sequence integrity, authenticated financial concurrency, Student Clearance runtime security, Android v1.5 security contracts, Manila-time checks and Dependency Security.

All five global tenant-data routes use the transaction callback; the old resolver that returned a tenant outside that transaction is removed. The global admin row, exact mobile session and organization remain revalidated/locked while the selected tenant query runs. Dashboard, roster, both ledger readers and pending remittances consume the same transaction client. Global Mobile remains GET-only for those cross-tenant tenant-data surfaces.

The preview API smoke job was skipped by the workflow. This test evidence is from isolated CI PostgreSQL and synthetic records, not the live Production database. The separate Global Admin OTP PR #221 has its own green required checks, but remains a sibling to #224 and was not included in PR #226's composed head; compose/rebase and retest the #221 + #224 + #225 stack before merge. This work does not activate Production RLS or prove restricted-role isolation across two live tenants.


## 2026-12-28 — Global Admin OTP and Global Mobile contexts combined

PR #221's Global Admin OTP/session context changes are being integrated with the #224 public-registration and #225 Global Mobile contexts on `integration/clear-global-admin-mobile-otp-20261228`. The merge preserves all three separate unauthenticated/public/authenticated context types and exposes an in-transaction Global Admin principal validator for OTP token consumption, account activation and audit logging. It also retains the exact mobile-session and organization locks used by Global Mobile reads.

The legacy Global Mobile resolver remains removed. This combined code has not yet passed its own CI; the validation runs for #221 and #226 are not substitutes. Keep the integration branch feature-only and revalidate the combined source before merging to any upstream branch.


## Global Mobile and RLS follow-up — integrated OTP stack (2026-12-28)

The combined #221/#224/#225 integration branch adds a main-targeted validation surface for the OTP email context, candidate-email identity registry, public registration email/challenge scopes, authenticated Global Admin principal and transaction-bound Global Mobile tenant reads. The old unscoped Global Mobile tenant resolver remains removed.

The disposable PostgreSQL context test now exercises OTP email isolation and a bounded identity-registry candidate list under a synthetic no-login, non-owner, `NOSUPERUSER`, `NOBYPASSRLS`, `NOINHERIT`, no-membership role. The registry role has SELECT only. The exact same physical backend is reused across transactions and missing context must expose no rows; this remains synthetic CI evidence, not proof of production grants.

The original 38-model main ownership inventory and API authorization manifest remain a starting point. The complete route-by-route Server Action, page-local action, raw SQL and worker review remains open. No production RLS policy, runtime role grant, or Neon Production query was changed.


## Global Admin/Global Mobile combined RLS probe coverage (2026-12-28)

The final integrated source head 15f3dcdfa3987ad3570d340b19834da5244ef0ff passed Draft main-targeted validation PR #228. The scripts/ci/tenant-context-postgres.integration.test.mjs synthetic test now exercises Global Admin OTP and bounded identity-registry context under FORCE ROW LEVEL SECURITY in addition to organization, public-registration ID/email/challenge, global-principal, Global Mobile, group and worker probes.

The temporary runtime test role is created or found in the isolated CI database, then forced to NOLOGIN, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOINHERIT and zero memberships. It is not an actual Vercel/Production role. The identity registry is granted SELECT only; email candidates are normalized, de-duplicated, bounded (1–100) and missing context sees no rows. The OTP context permits only the selected normalized email. The test also verifies both new GUCs clear after commit on a reused pool backend.

The complete route/Server Action/page-local action/raw-SQL/callback/worker authorization inventory remains open. The original main-baseline inventory counted 73 API Route Handler files and 26 action-named modules; the current draft schema adds GlobalAdminBootstrapRevocation to the prior 38-model ownership map, for 39 models. These are bounded source inventories and do not prove every nested relationship or all database privileges.


## 2026-12-28 — bootstrap revocation privileged operation

The Global Admin provisions area now has a dedicated one-way bootstrap revocation action. Its server action refuses the bootstrap principal, requires a separate active database-backed Global Super Admin, validates the exact configured email and typed confirmation phrase, bounds the operator reason, checks that an active database-backed administrator remains, and writes the permanent marker and audit row in one authenticated global transaction.

All bootstrap OTP, signed-in session and transaction-bound privilege paths consult the same per-email advisory-locked marker helper. The old bootstrap address remains reserved by the bounded identity registry. The UI displays marker status, actor, timestamp and reason. It does not change the environment switch and no live revocation was performed.

The full feature-branch forced-RLS and source suite passed at 2b7918766faf5aa76fd24fce125c7afabf6d4e59. Production role/grant/RLS policy and deployment gates remain open.


### Global Mobile overview revocation race — 2026-12-28

The global overview previously performed a valid Global Mobile bearer-session check and then opened a separate Global Admin data transaction. A session revoked between those operations could still reach the overview query after the initial check. The overview now uses `withGlobalMobileAdminReadContext`, which revalidates and holds the exact GlobalMobileSession row with `FOR SHARE` for the full duration of the organization/admin-count reads. The same reusable session transaction helper is used by the selected-organization tenant wrapper, avoiding a second implementation of the session predicate.

The source regression requires the overview's organization, Global Admin and TenantUser queries to use the supplied transaction client. Production RLS and runtime-role restrictions remain separate rollout gates.


## 2026-12-29 — Global Mobile cross-tenant regression and RLS rollout status

- Draft PR #230 adds a source regression matrix for the five selected-organization Global Mobile GET routes: dashboard, students, ledger, paginated ledger and pending remittances. Each route is required to use `withGlobalMobileTenantContext`, query through the supplied transaction client, expose no mutation methods and avoid root-Prisma tenant-data reads.
- PR #230 adds a disposable-PostgreSQL A/B tenant test under FORCE RLS, including negative cases for foreign, revoked, expired and stale-generation Global Mobile sessions and missing organizations. These tests are source-only in this development pass; no workflows or test commands were run.
- PR #230 closes the overview revocation race by revalidating and holding the exact GlobalMobileSession row with `FOR SHARE` for the duration of the overview query.
- Draft PR #231 documents the 39-model RLS policy classes, purpose-bound identity/global/worker exceptions, runtime/migration/audit role separation, FORCE RLS rollout gates and the limitation that transaction-local custom GUCs are not unforgeable against arbitrary SQL under stolen runtime credentials.
- PR #231 also removes the legacy security-remediation workflow's `contents: write` exception in favor of a typed-confirmation manual workflow with read-only contents permission, disabled checkout credential persistence and fail-closed committed-lockfile checks.
- The baseline inventory still contains 73 Route Handler files and 26 dedicated Server Action modules. Those counts and the existing manifest do not establish that every route, Server Action, page-local action, raw SQL statement, nested write, callback, worker or backup/restore path has received a line-by-line authorization review. That broader review remains open.
- The bootstrap revocation action is implemented in the #213 → #224 → #225 feature stack, but it is not released. Do not change the Production bootstrap switch or revoke the live bootstrap identity until the additive migration is separately applied and a replacement database-backed Global Super Admin is verified.
- Production RLS remains disabled; synthetic FORCE RLS tests do not prove the actual Vercel Production database role is non-owner and lacks BYPASSRLS. No Production database, grants, migration, secret, environment, or deployment was changed.
- Keep #230 and #231 Draft and preserve their dependency order. Run consolidated tests only after all development updates are complete; do not use CircleCI.


## 2026-12-29 — Public online-remittance student match transaction review

A source review of `submitOnlineRemittance` confirms that the public student-roster match is inside the same organization-context financial transaction as the pending proof write:

- The route resolves the exact department slug to an organization ID before entering the financial transaction; this is a single registry lookup, not a cross-tenant student lookup.
- `withFinancialTransaction` then installs and verifies the organization context, locks/revalidates the active Organization under the public authority, and passes the contextual transaction client to the callback.
- The target Student is selected using `tx.student.findFirst` constrained by `organizationId` and the normalized student number. That lookup precedes and shares the transaction with academic-period validation, fee setup resolution, duplicate channel/reference checking, OnlineRemittance creation and SystemLog creation.
- The same callback uses no root-Prisma Student or OnlineRemittance read/write. The unused `resolveStudentDbId` helper—which performed a root-Prisma Student lookup and had no callers in the source search—was removed to prevent accidental reuse.
- A source-contract regression now checks that the student match and proof create remain within the same public organization transaction. It has not been run in this development pass.

This closes the identified submission-path transaction gap in the current feature branch. It does not authorize public verification or rejection: those remain separate officer-only actions that revalidate the officer and organization inside their own transaction. No Production database, role, grant, migration, secret, test, build or deployment was used or changed.


## 2026-12-29 — CLEAR Server Action and Global Admin roster review

Reviewed high-impact Server Action paths on the active security branch:

- Cashier remittance actions first require the relevant tab permission, derive the tenant from the normalized department, and pass an officer-bound financial context into `withFinancialTransaction`. The remittance, balance calculations and system log use the callback transaction client. Digital receipt dispatch is scheduled after the transaction commits.
- Student roster mutations require the students tab and verify that the actor's organization matches the resolved department (unless Super Admin). The write paths use the officer-bound financial transaction context and the callback `tx` for roster, enrollment and audit writes. Bulk promotion is disabled; selected promotion is bounded and uses serializable isolation.
- Collection-credit preview uses `requireTabAccess` and an organization-context transaction for the exact tenant student and receipt lookup. Payment posting delegates to the shared authorized-payment core with the officer and tenant identity; that shared core remains a separate item in the full financial-action review.
- Department lookups that occur before these financial transactions are tenant selection/authorization inputs, not the final mutation boundary; the shared financial transaction helper must still revalidate actor and organization within the write transaction.

A concrete Global Super Admin continuity gap was fixed. `updateGlobalAdminStatus` could previously disable/revoke different active accounts in concurrent transactions without serializing the active-admin count, risking removal of the final database-backed administrator. Added a transaction-scoped advisory roster lock (`clear:global-admin-roster`), acquired by both bootstrap revocation and status transitions. The status action now counts active database-backed admins while holding that lock and refuses to disable/revoke the last active one. Invitation/OTP activation only adds an active admin and does not reduce this count.

Added a source regression contract to the existing `scripts/ci/bootstrap-admin-policy.test.mjs` suite (already part of `npm run test:security`). It has not been executed. This does not resolve the remaining full 73-route / 26-Server-Action inventory, page-local actions, raw SQL, worker paths, or Production RLS/runtime-role requirements. No database access, migration, grant, workflow, build, or deployment was performed.


## 2026-12-29 — Collection credit-preview principal revalidation

The payment-credit preview action previously performed its exact-tenant student and receipt reads with `withOrganizationContextTransaction` after an initial `requireTabAccess("tab-payment")`. That supplied organization scoping but did not hold/revalidate the officer's tab authority during the read. It now uses `withFinancialTransaction` with `financialTenantContextForOfficer(organizationId, officer, "tab-payment")`; both the student lookup and receipt query use the callback transaction client after the helper locks/revalidates the active organization and tenant/global officer. The actual payment write already delegates to `postAuthorizedPayment`, which uses the same financial authority model and recomputes payment constraints inside its transaction.

Added a source-contract regression in `scripts/ci/tenant-database-audit.test.mjs`, which is already covered by `npm run test:security`. It has not been run. This closes the identified permission-revocation race for this specific preview; the broader collections and finance authorization review remains open.


## 2026-12-29 branch tree reconciliation

A recursive source-tree count at the PR #231 review head `f66c767c6b4e99c2e45c3dfc1a6579a25aff8c8f` confirms that the documented manifest still matches **73 API Route Handler files** and **26 dedicated Server Action modules**. No new route or dedicated Server Action module was introduced by the #228–#231 security stack beyond the manifest existing paths.

The count is a file-tree reconciliation, not a completed action-by-action audit. PR #230 new tenant regression source directly covers the selected-organization Global Mobile dashboard, students, ledger, paginated ledger and pending-remittance read paths plus the overview session-lock race. The remaining route methods and action exports still require method-by-method recording of principal acquisition, organization source, object/parent ownership, capability/role gates, transaction client, raw SQL and provider side effects, audit event and corresponding positive/negative tests. The 73/26 counts must not be used as evidence that this broader review has passed.

The relevant code and disposable-PostgreSQL test source are in the dependent Draft stack (#213 → #224 → #225 → #230 → #231). No tests, lint, type-check, build or workflow was run for this reconciliation.


## 2026-12-29 — Mobile officer management and payment preflight

The mobile API review covered the `/users`, `/users/manage` and `/payments` endpoints:

- Officer listing now executes cursor ownership validation and the paginated TenantUser read inside a single `withOrganizationPrincipalContextTransaction` requiring `tab-users`. A revoked session or removed tab permission cannot continue using a point-in-time `requireMobileOfficer` result for the list query.
- Status changes now load the current target row and check the protected Global Admin identity registry inside the same tenant-principal write transaction before applying the status, OTP reset, mobile-session revocation and system log.
- Full create/edit now checks both the requested email and the current target email against the Global Admin identity registry in the same transaction that performs the tenant-user create/update, session revocation and system log. The existing unique-email/username, last-active-admin, self-edit and stale-version protections remain.
- Added `findReservedGlobalAdminEmailsInTransaction` to `lib/super-admin.ts`. It installs the narrowly scoped identity-registry capability on the already active transaction and returns only matching reserved email strings; it does not expose Global Admin account state or credentials.
- The mobile payment preflight now uses `withFinancialTransaction` and `financialTenantContextForOfficer(..., "tab-payment")` so student, fee/package and idempotency-date lookups revalidate the current officer permission before reading. The payment posting still goes through `postAuthorizedPayment`, which independently revalidates authority and recomputes accounting constraints in its own serializable write transaction.
- Added/updated source-contract assertions in `tests/mobile-v15-noncash-officer-management.test.mjs`. Not run.

Mobile JSON parsing already uses the shared bounded 64 KiB reader, so no duplicate route-specific cap was added. No Production DB, RLS, migration, grant, workflow, test, build, deployment or paid service was used.

## 2026-12-29 — Backup and background receipt worker review

- GET /api/cron/backup: bearer authentication now uses timingSafeEqual; Node runtime and dynamic behavior are explicit. The worker enumerates organization IDs after verifying its cron credential, then reads each tenant backup dataset and writes the tenant audit marker inside withOrganizationContextTransaction. Public Blob objects contain AES-256-GCM ciphertext, not plaintext backup content.
- GET /api/cron/digital-receipts: existing timing-safe cron authentication and bounded dispatcher remain. Queue metadata is read through the minimal digital-receipt queue context; each candidate is reloaded/claimed and processed through an exact organization transaction.
- GET /api/backup: organization-admin/Global Admin permission is obtained before export; all tenant rows and export audit marker use the financial transaction context.
- POST /api/restore: same-origin and bounded multipart stream checks precede parse; AES-GCM authentication and organization binding are checked before merge; row IDs, tenant IDs and student/audit parents are validated inside the authorized financial transaction.
- Added source-level worker/backup assertions to the existing scripts/ci/tenant-database-audit.test.mjs security suite. Not run.

This is application-level authorization and worker-scope evidence only. The cron secret and transaction-local organization GUC are not a dedicated restricted database role or an unforgeable tenant identity under arbitrary SQL. Production RLS, trusted worker/maintenance contexts, least-privilege role separation, external immutable backup archive and restore drill remain open. No Production database, role, grant, backup object, secret, workflow or deployment was accessed.


## Public remittance roster lookup now shares the tenant transaction (2026-12-29)

The public online-remittance submission path now resolves the submitted student identifier through the supplied Prisma transaction client, selecting only the internal ID, student number and full name. That lookup, term/fee checks, duplicate-reference check, pending-remittance insert and audit write execute inside the same serializable \`withFinancialTransaction\` operation. The helper installs the transaction-local organization context first and revalidates the active Organization on that same transaction under the narrow \`public\` authority. A roster mismatch is rejected before a remittance row is created.

This closes the earlier pre-transaction roster-read gap and removes the time-of-check/time-of-use window between student existence validation and proof insertion. The source-contract regression asserts transaction ordering, the absence of a root Prisma Student lookup, and the public tenant-context marker. The code and regression are on the draft cross-tenant branch; no test has been run and no Production database change has been made.


## 2026-12-30 — database posture audit and RLS trust boundary

The read-only posture collector has been expanded to inventory effective role membership, views/materialized views and relation options, schema/database privileges, routine ownership/SECURITY DEFINER/configured settings/EXECUTE privileges, and default ACL entries. The collector remains source-only until an explicitly authorized read-only run is performed with the exact restricted runtime credential.

The RLS design now explicitly treats `app.current_organization_id` and related custom GUCs as transaction-local context plumbing, not authenticated database identity. A shared runtime principal with arbitrary SQL can set custom GUC values; therefore, GUC-only RLS can prevent accidental omitted predicates but cannot contain a compromised runtime credential. Do not enable or describe blanket RLS as a strong tenant isolation boundary until the threat model, trusted context issuer, role separation, policy matrix and restricted-role two-organization tests are complete.

## 2026-12-30 — mobile cashier preflight and posting transaction parity

Reviewed `POST /api/mobile/orgs/[org]/payments` against the shared financial posting core:

- The mobile guard requires `tab-payment` before accepting the request; the JSON reader and centavo validator reject malformed/unsafe payment amounts.
- Student ownership, fee configuration, package components and the prior idempotency receipt/date are read through the supplied transaction client inside a financial transaction bound to the same officer and organization.
- The final `postAuthorizedPayment` call does not trust that preflight snapshot as final authorization. Its own Serializable posting transaction revalidates the current officer/Global Admin authority and the selected Organization, rechecks the Student and current fee setup, checks period/fund/penalty rules, locks the request/receipt key, writes receipt rows, audit/system logs and the durable PaymentRequest idempotency record atomically.
- Receipt dispatch is scheduled after commit. No payment, email, Blob or other provider mutation is performed inside the retriable database callback.
- Added a source-contract regression requiring both preflight and final posting to use the transaction client, exact `tab-payment` authority and no root-Prisma escape.

The preflight and posting transactions are intentionally separate: the former resolves server-side UI/accounting details, while the latter independently reloads and validates the authoritative student, fee, balance, funds and officer state before committing. This is not a live database proof; the test has not been run. RLS/restricted runtime-role enforcement, a trusted context issuer and two-organization negative testing remain release gates. No Production database, role/grant, migration, payment, workflow, build, deployment or paid service was used or changed.

## 2026-12-30 — receipt resend/retry versus concurrent void serialization

A follow-up review of the Collections History email actions found a time-of-check/time-of-use gap:

- Receipt resend loaded the receipt rows and student in one transaction, then validated and composed the email from that snapshot outside the transaction. A second transaction only rechecked header/status before queuing; it did not rebuild the payload from the exact rows/student it was validating.
- Failed-delivery retry validated receipt status in a separate transaction, then reset delivery rows in a later transaction without rechecking that the receipt remained valid. A receipt could be voided between those steps and still have its old delivery requeued.

The fix uses the existing organization-scoped receipt advisory lock in both resend and retry. Each action now acquires the same base-OR lock used by receipt voiding, reloads and validates the exact receipt inside the lock-bearing transaction, and enqueues or resets delivery records before that transaction commits. The void action also acquires the base/requested suffix locks in deterministic sorted order before reading receipt state. Provider dispatch remains after commit.

Added a source-contract regression that checks lock-before-read and validation/write ordering for resend, retry and void. This is still source-only: the regression has not been executed. The full finance authorization inventory and Production restricted-role tests remain open. No payment, receipt, email, database, migration, role/grant, workflow, build, or deployment was run or changed.

### 2026-12-30 follow-up — coordinate queued receipt delivery with voiding

The durable receipt dispatcher now participates in the same organization-scoped base-OR advisory lock as manual resend/retry and receipt voiding. It reloads the delivery row after obtaining the lock, then checks that the underlying receipt remains active before changing the delivery state to `Sending`. If voiding has already committed, the worker cancels the delivery before SMTP.

The void action checks for an in-flight `Sending` delivery while it holds the receipt lock and refuses to reverse the receipt until that SMTP attempt has completed. This avoids holding a PostgreSQL transaction open across external email I/O while preventing a void from racing past an active delivery claim. The outbox/SMTP boundary remains at-least-once; a crash after provider acceptance but before marking `Sent` can still cause a duplicate on recovery and remains an operational limitation, not an exactly-once guarantee.

A source regression now covers dispatcher lock/re-read order and the void in-flight gate. No test was executed, no email was sent, and no Production resource or workflow was touched.

The manual retry path also fences live worker leases: a `Sending` delivery is eligible for manual reset only after its three-minute `nextAttemptAt` lease has expired. The conditional update includes the exact observed `nextAttemptAt`, status and attempt count so a concurrent claim cannot be reset from a stale snapshot. The void path remains fail-closed for any unresolved `Sending` row, including an expired lease, until an operator resolves it through the manual retry/dispatch path. This intentionally favors financial/receipt consistency over allowing a void to proceed while email-delivery state is ambiguous.

### Receipt serialization source-contract extension

The regression now also requires:
- manual resend and retry schedule provider dispatch only after their context-bearing outbox/state transaction returns;
- the background worker invokes SMTP only after its short tenant claim transaction commits; and
- receipt void obtains base and requested suffix advisory locks in deterministic sorted order.

These assertions guard the intended no-network-I/O-inside-retried/locked-transaction boundary as well as the shared receipt lock protocol. They remain source contracts until the later consolidated validation is run.


## 2026-12-30 follow-up — encrypted backup worker enumeration

- `GET /api/cron/backup` no longer enumerates Organizations through root Prisma. After CRON_SECRET and backup encryption-key checks, it calls a fixed helper that installs `app.current_backup_worker=encrypted-backup-cron-v1` and reads only Organization IDs/subdomains.
- The helper accepts neither a caller-controlled worker marker nor an arbitrary query callback. Tenant-owned rows and SystemLog writes remain in separate per-organization `withOrganizationContextTransaction` calls.
- Added a source regression to the existing security test suite. No test/build/workflow or backup job was run.
- The CRON_SECRET remains an invocation credential, not a database principal. The marker is only future RLS context plumbing; trusted context issuance, purpose-specific runtime-role grants/policies and isolated backup/restore rehearsal remain open.


## 2026-12-31 follow-up — manual backup export audit integrity

The authenticated manual `GET /api/backup` path no longer suppresses an `EXPORT_DATABASE_BACKUP` SystemLog persistence error. The audit insert now remains inside the authorized `withFinancialContextTransaction` snapshot transaction; a failure aborts the transaction and prevents the encrypted backup response from being constructed. The actor is the verified session email, without a generic system-admin fallback. A source-contract regression was added to `tests/financial-integrity-source.test.mjs`; it has not been run. This improves application audit fail-closed behavior but does not provide an independent immutable archive or Production RLS/role enforcement.

## 2026-12-31 — MobileWebHandoff principal and session transaction boundary

The Draft follow-up stacked on PR #232 now replaces the prior unqualified handoff issue/redeem flow:

- Officer issuance maps each fixed destination to its exact `tab-*` permission, revalidates the source `MobileSession`, `TenantUser` and `Organization` under the same organization transaction, and serializes concurrent ticket issue for one session.
- Global issuance and redemption keep the current Global Super Admin principal/session version and exact `GlobalMobileSession` inside one locked global-principal transaction.
- Redemption performs its minimal ticket-hash bootstrap lookup first, then re-reads and consumes the exact ticket using a conditional one-row update in the matching officer or global transaction. A ticket cannot be consumed twice; expired, revoked, wrong-tenant, wrong-destination and stale-session cases fail closed.
- Officer permission is checked again at redemption time, so a previously issued ticket cannot bypass a later tab-permission change.
- The only root-Prisma reads retained by the handoff service are documented credential-bootstrap lookups. RLS rollout must explicitly restrict them to exact token-hash/session identity rows; they are not a general session/ticket read surface.
- Static source contracts and a release-check step are added but remain unexecuted. These changes do not enable Production RLS, change database roles/grants, or certify the browser cookie exchange or Android device flow. The feature remains held pending consolidated CI and manual acceptance.

### Handoff abuse and audit controls — 2026-12-31

- Each officer/global issue path takes its source-session advisory lock, counts only that principal and session's ticket rows created within the prior 60 seconds, and rejects the sixth issue with HTTP 429. Count and ticket create run within the same principal transaction. No separate throttle table or migration is introduced.
- Successful issue and redemption are recorded in tenant `SystemLog` or `GlobalAdminAudit`, respectively, in the same transaction as ticket creation/consumption. Any audit-write failure rolls back the ticket operation.
- Audit data is deliberately limited to opaque ticket-row ID, source-session ID and fixed destination; it excludes raw ticket, bearer, OTP and signing-key material.
- These controls are source-implemented but still require the later isolated-PostgreSQL concurrency and audit regression run. They do not eliminate the need for purpose-specific bootstrap SELECT policies/grants before Production RLS is enabled.

### Handoff issue timestamp and lock ordering — 2026-12-31

Both officer and Global Admin issue paths now capture their operation timestamp only after taking the exact source-session advisory lock. This keeps the expiry predicate and ticket revocation/create timestamps aligned with the serialized issue operation. The underlying session checks remain authoritative and use transaction-scoped row locks/database time. Source regression is added; it remains unexecuted pending consolidated validation.

### Handoff bootstrap read contract — 2026-12-31

The two root Prisma reads in the handoff service remain explicitly narrow bootstrap operations: ticket hash to candidate ticket/principal metadata, and GlobalMobileSession ID to candidate global identity/session-version metadata. Neither lookup consumes a ticket or authorizes a principal. The matching officer/global transaction must re-read and lock current authority and ticket state before the conditional one-row consume. A source regression now protects these minimal projections and rejects secret/bearer fields. RLS is not enabled by this change; purpose-specific SELECT policies/grants remain a prerequisite.


## Public remittance roster lookup now shares the tenant transaction (2026-12-29)

The public online-remittance submission path now resolves the submitted student identifier through the supplied Prisma transaction client, selecting only the internal ID, student number and full name. That lookup, term/fee checks, duplicate-reference check, pending-remittance insert and audit write execute inside the same serializable \`withFinancialTransaction\` operation. The helper installs the transaction-local organization context first and revalidates the active Organization on that same transaction under the narrow \`public\` authority. A roster mismatch is rejected before a remittance row is created.

This closes the earlier pre-transaction roster-read gap and removes the time-of-check/time-of-use window between student existence validation and proof insertion. The source-contract regression asserts transaction ordering, the absence of a root Prisma Student lookup, and the public tenant-context marker. The code and regression are on the draft cross-tenant branch; no test has been run and no Production database change has been made.
