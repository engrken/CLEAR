# CLEAR — transaction-scoped organization context and partial adoption

**Status:** partial source/CI migration tranche. Selected tenant-owned web actions, mobile APIs, shared finance operations and helper paths on this branch now install transaction-local organization context. The work is not complete tenant isolation, does not enable RLS, and has not changed Production database configuration.

## Core primitive

- `withOrganizationContextTransaction(organizationId, operation)` opens one Prisma interactive transaction and sets `app.current_organization_id` with PostgreSQL `set_config(..., true)`.
- The setting name is allowlisted, values are bound parameters, and PostgreSQL's returned and current setting are checked before the callback runs.
- All protected queries inside the callback must use the supplied transaction client. A root `prisma` query escapes the transaction-local context.
- The setting ends with the transaction, including commit and rollback, so pooled connections do not retain one request's tenant identity.

## Application migrations included in this branch

This PR is **not foundation-only**. Its current partial migration includes selected mobile APIs and web/server-action paths for payments, remittances, reports, clearance, collectibles, setup and period configuration, roster/user management, penalties, fund realignment, advances, liquidation, arrears, voids, receipt history and shared department finance reads. It also updates shared mobile, clearance, collaboration, receipt and tenant-context helpers.

The finance path retains important transaction semantics:
- `withFinancialTransaction` installs organization context inside the existing Serializable transaction, revalidates the tenant/global financial authority on that same transaction client, and retries only bounded serialization conflicts.
- `withFinancialContextTransaction` adds context to existing transaction boundaries without forcing Serializable isolation or retry behavior.
- Receipt locks, idempotency, ledger/period checks, audit writes, settlement atomicity and post-commit external dispatch must remain intact.

## Authority and enforcement boundary

There are distinct transaction capabilities, and they must not be interchanged:

- `withOrganizationContextTransaction` sets and verifies `app.current_organization_id`. It does not authenticate the caller.
- `withOrganizationPrincipalContextInTransaction` revalidates an active organization, tenant user and required tab inside an existing transaction.
- `withFinancialTransaction` and `withFinancialContextTransaction` preserve finance-specific authority, Serializable retry and existing transaction semantics.
- `withGlobalAdminContextTransaction` uses the separate `app.current_global_admin_id` setting. It requires explicit `globalAdminId`, email and positive `sessionVersion`; database-backed admins are read and locked with `FOR SHARE` and revalidated for email, active status and version before the callback. The bootstrap principal is accepted only when both the explicit bootstrap enable switch and configured super-admin email match.

The global-admin transaction is a control-plane scope, not a tenant identity and not a substitute for ordinary organization membership. Do not synthesize TenantUser records or allow an absent organization setting to imply global access.

The tenant User Management page uses the ordinary organization/financial context for its tenant-user directory and revalidates the current active admin role inside that transaction. A genuine Global Super Admin uses the separate global-admin context when inspecting a selected tenant's directory. The reserved-global-admin email collision check is centralized as a narrow identity-registry helper returning only matching email addresses; it is not permission to read arbitrary global-admin records.

### Global control-plane adoption in this branch

The global-admin context now wraps the administrator lifecycle and selected provisioning operations, mobile global tenant listing/create/manage operations, the read-only mobile overview, mobile maintenance reads/writes, and the web provisioning dashboard, administrator directory, security-audit page and maintenance console. The web entity portal's Super Admin directory read also uses this context. The maintenance status helper accepts the current transaction client so policy computation does not escape to root Prisma.

The entity-session bootstrap now reloads the tenant administrator and Organization through a financial organization-context transaction. Its Global Super Admin path returns the verified global ID/version, which is revalidated again by the entity portal's global transaction. The entity portal's primary-organization and default-school reads use tenant member context; non-default sibling-organization lists use the separate read-only group context. Child entity provisioning now revalidates the parent admin and keeps the maintenance guard, group/tier checks, parent group assignment, child organization creation, owner creation and system log inside one Serializable organization-context transaction.

Some narrow cross-scope identity checks remain deliberately separate: global session verification and reserved-global-admin email collision checks are authentication/identity-registry operations, not permission to query arbitrary tenant business data. The public active-organization directory is intentionally public. The Entity Portal's non-default school-group listing now uses withOrganizationGroupContextTransaction: it starts a PostgreSQL READ ONLY transaction, installs the authenticated organization context, reloads the active tenant administrator and derives the exact stored schoolGroup from the Organization row, then installs app.current_organization_group for the sibling list. It is neither ordinary tenant context nor Global Super Admin context. Table-by-table group RLS policies and least-privilege grants still require review.

Some migrated tenant paths still rely on an outer web/mobile guard before calling the generic organization-context wrapper. Before enabling RLS, each path must prove how the organization selector is authenticated and how active membership, role/tab, organization state and session revocation are revalidated in the transaction that reads/writes protected rows. A PostgreSQL GUC alone does not filter queries.

## Isolated CI proof

The PostgreSQL integration test is restricted to the GitHub Actions PostgreSQL 16 disposable service and refuses remote database hosts. It uses forced RLS and a restricted fixture role to test two-organization reads/writes, cross-organization denial, missing-context denial, one-connection pool reuse and cleanup after commit/rollback. A second forced-RLS fixture tests the distinct global-admin GUC for two-admin visibility, missing-context denial and pool cleanup. A third forced-RLS fixture tests the organization-group GUC for sibling-organization visibility, group isolation, missing-context denial, pool cleanup and READ ONLY write rejection. A fourth fixture distinguishes the public registration OTP challenge context from the one-use verified-provisioning context and tests exact-registration reads/writes plus pooled-connection cleanup. A fifth fixture tests the email-scoped issuance lookup/update boundary, including cross-address write denial and cleanup. These are synthetic policy proofs, not Production runtime-role certification or proof that every migrated application path is complete.

## Remaining work before enforcement

- Complete the exact call-site review of all 73 API routes, 26 action-named modules, inline/page-local actions, raw SQL, nested writes and integration callbacks.
- Finish table-by-table RLS policy and least-privilege grant design for the read-only Entity Portal group scope. Its sibling-organization semantics differ from ordinary single-organization context and require explicit USING rules and negative tests under a restricted runtime role.
- Keep identity bootstrap exceptions narrow: Global Super Admin OTP/session verification, reserved-global-admin email collision checks, login/registration/recovery/OTP and public active-organization directory lookups must be documented as their own identity/public capabilities, not broad application bypasses.
- Review the remaining web/mobile paths that still use generic organization context after an outer guard; convert them to same-transaction principal revalidation where feasible.
- Complete raw-SQL and polymorphic/scalar ownership review, including penalty/online-remittance student IDs, arrear obligation IDs, mobile handoff principal/session IDs and maintenance scope keys.
- Expand restricted-role tests for the remaining sensitive operations, group-scope semantics, all update/delete/upsert paths, nested relation mismatches, bootstrap/revocation, backup/restore, receipt workers, Serializable retry and allowed/denied Global Super Admin operations.

Backup export/restore now read and write tenant rows in per-organization context transactions. The automated backup worker retains a narrowly scoped Organization enumeration step; the digital-receipt worker uses metadata-only global queue discovery followed by per-organization content and status handling. Preserve those least-privilege boundaries and do not broaden them into arbitrary global tenant access.

## Deliberately excluded

No RLS policy, Production migration or row write, role/grant/ownership change, Neon compute/branch/SQL operation, environment or secret change, Preview deployment, Production deployment, EAS build or release submission was performed by this source tranche. The helper is not yet a Production tenant-isolation boundary. Keep the PR unmerged and do not enable RLS until the remaining access paths and authority boundaries are reviewed and validated.

## 2026-12-27 — Reconcile transaction-context tranche with current main

- Reconciled this branch on top of current `main` after deployment-guard, bootstrap-session regression and remediation-document updates (#219, #222 and #223). Those current-main safeguards are retained; the bootstrap-admin policy tests were combined rather than overwritten.
- The public online-remittance path uses the explicit `authority: { kind: "public" }` financial transaction capability. Inside the same Serializable transaction it locks and revalidates the active Organization, resolves the canonical Student by `organizationId` plus case-insensitive Student ID, then inserts the Pending Verification remittance and audit row using the resolved student's stored ID/name.
- The public capability is deliberately not a tenant-user authentication claim. It is a route-specific public submission path; do not treat it as permission for arbitrary public reads/writes. Production RLS policies and restricted runtime-role grants must separately enforce table/action-specific access before any enforcement rollout.
- Added a source regression test to keep the canonical roster lookup, stored identity fields, public authority and organization revalidation inside that same transaction.
- This remains a draft source/CI migration tranche. No Production database, CLEAR Neon, RLS policy, runtime grant/role, environment/secret, Vercel deployment, restore or provider operation was performed.

## 2026-12-27 — Correct bootstrap regression expectations after session-context refactor

- Exact-head CLEAR builds showed the bootstrap-admin regression suite still asserted the older inline helper names and expected the global mobile bearer-session layer to call the web-session verifier directly.
- The current policy is implemented through the dedicated `matchesConfiguredBootstrapEmail` / `isBootstrapAdminEnabled` policy helpers. Web and Entity Portal privileged paths use `verifyGlobalAdminSession`; the global mobile bearer path verifies the exact persisted mobile-session and GlobalSuperAdmin rows inside `withGlobalAdminContextTransaction`, including session-version equality and bootstrap policy revalidation.
- Updated the bootstrap regression test to assert those actual enforcement points and preserve the reserved-email/no-tenant-fallback checks. This changes the test contract only; it does not turn off the bootstrap switch or provision a replacement Global Admin.

## 2026-12-27 — Align handoff redemption regression with global principal transaction

- The Mobile Web Handoff global-principal redemption path follows the same credential-bootstrap rule as global mobile session validation: read only the candidate session identifiers, then revalidate the active Global Admin, session generation, originating mobile session and exact one-time ticket inside `withGlobalAdminContextTransaction` before consuming the ticket.
- Updated the bootstrap kill-switch regression to assert the transaction-bound global principal and exact session-version checks, instead of expecting a direct call to the web `verifyGlobalAdminSession` helper. This avoids weakening or duplicating the actual authorization path.
- No feature activation, Production environment change, database operation, or deployment was performed.

## 2026-12-27 — Keep bootstrap handoff test valid across the stacked child refactor

- The parent transaction-context branch retains its existing Global Web Handoff path using `verifyGlobalAdminSession`. The stacked Mobile Web Handoff child replaces that with exact source-session and one-time-ticket validation inside `withGlobalAdminContextTransaction`.
- The shared bootstrap regression now checks the applicable secure path in each branch: canonical verifier on the parent; or locked Global Admin context, persisted session generation, and single-use ticket on the child. This allows the parent and child to be tested independently without weakening the child transaction assertions.

## 2026-12-27 — Correct escaped handoff assertions in stacked parent regression

- The first Mobile Web Handoff child run showed the shared parent/child bootstrap test had over-escaped two regular-expression literals. It searched for literal backslashes rather than the actual transaction-bound `tx.globalMobileSession` query and consumed-count check.
- Corrected the source-test patterns only. Authorization logic and handoff runtime code are unchanged.

## 2026-12-27 — Scope public organization registration OTP challenges

- Public registration verification now uses a separate transaction-local challenge setting, `app.current_public_organization_registration_challenge_id`, keyed to the exact registration UUID. It is intentionally distinct from `app.current_public_organization_registration_id`, which remains reserved for the post-verification provisioning capability.
- The challenge transaction locks only that registration row with `FOR UPDATE`. The attempt increment, verification-hash comparison, and one-use `verifiedAt` claim use the same transaction client and commit together. Invalid codes return a normal outcome rather than throwing, so the failed-attempt counter is not rolled back.
- A provisioning failure clears `verifiedAt` only when both registration ID and the original claim timestamp match, using the same exact-registration challenge context. It cannot clear a different registration or a later claim.
- The public verification request now uses the shared streamed 2 KiB JSON-body limit. This is source/CI hardening only; no database policy, schema, migration, Production environment, deployment or provider setting changed.
- The synthetic PostgreSQL RLS test adds a distinct challenge fixture for two-registration visibility, cross-registration write denial, missing-context denial and pooled-connection cleanup. This is not Production RLS certification.

## 2026-12-27 — Scope public organization registration code issuance

- The initial/reissue endpoint now uses a separate transaction-local setting, `app.current_public_organization_registration_email`, bound to the normalized administrator email. Its helper takes a transaction-scoped advisory lock for the email (including the no-existing-row case), then locks and reads only the registration metadata required for cooldown, daily-send and verified-state decisions.
- Existing registration updates and new registration inserts use that same transaction client. SMTP delivery runs only after the database transaction commits and releases the lock.
- The public request route now enforces the same streamed 2 KiB body limit as code verification. The only retained root-client lookup in that route is the narrow public Organization subdomain-availability check; reserved Global Admin email validation remains a separate identity-registry check.
- The email-issuance, email-challenge and verified-provisioning capabilities use different GUCs and must remain separate. These GUCs are context plumbing for future reviewed RLS policies, not standalone authentication or Production isolation.

## 2026-12-27 — Correct exact-head CI findings for public registration scope

- Exact-head web/release and isolated PostgreSQL jobs identified three test/type-contract issues: the low-level GUC unit fixture supplied a mixed-case expected value even though normalization belongs to the email-scope wrapper; the challenge-counter fixture updated both intentionally seeded and newly inserted rows; and the validated calendar mode needed its exported `CalendarMode` type carried through the provisioning outcome.
- Corrected the fixture to exercise a single seeded challenge row, normalized the low-level unit fixture input, and preserved the runtime calendar-mode guard while adding the corresponding static type.
- The initial failures were CI-only findings; no Production path, database, migration, provider or environment was changed. Await the full exact-head rerun before treating the follow-up as validated.


## 2026-12-28 — Integrate Global Admin OTP with public registration and Global Mobile contexts

The Global Admin OTP/session branch (PR #221) has been brought into a dedicated integration branch based on the public-registration and Global Mobile stack. The combined implementation keeps three separate context types:
- public organization registration email/challenge and verified-claim scopes;
- unauthenticated Global Admin OTP email and bounded identity-registry scopes;
- authenticated Global Admin principal and Global Mobile tenant-read scopes.

The Global Admin context helper now exposes an in-transaction principal verifier so OTP verification can consume a code, activate/refresh an account and append its audit event in one transaction. The Global Mobile helper reuses that same principal verifier while keeping the mobile-session lock and organization context active through the tenant read.

This is source-only integration pending combined CI. No Production RLS policy, grant, database, environment, feature flag or deployment was changed.
