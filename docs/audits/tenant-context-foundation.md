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

There are multiple context entry points with different guarantees:
- `withOrganizationContextTransaction` sets and verifies the tenant setting, but does not by itself revalidate the caller's principal or permission.
- `withOrganizationPrincipalContextInTransaction` can set context and revalidate the active organization, tenant user and required tab on an already-open transaction.
- Financial wrappers perform their own same-transaction authority revalidation.

Some migrated paths still depend on an outer web/mobile authorization guard before calling the generic context wrapper. That is useful transition plumbing, but it is **not sufficient evidence for RLS readiness**. Before enabling policies, each path must prove how the organization selector is authenticated and how the active principal, membership, role/tab, organization state and any session revocation are revalidated in the transaction that reads or writes protected rows. Do not assume that setting a PostgreSQL GUC alone filters queries.

## Isolated CI proof

The PostgreSQL integration test is restricted to the GitHub Actions PostgreSQL 16 disposable service and refuses remote database hosts. Its synthetic table uses forced RLS and a restricted fixture role to test two-organization read isolation, allowed same-organization writes, cross-organization write denial, missing-context denial, single-connection pool reuse and context cleanup after commit/rollback.

This synthetic test validates the context primitive, not every migrated application route or the Production runtime role.

## Remaining work before enforcement

- Complete an exact call-site review of all 73 API routes, 26 action-named modules, inline/page-local actions, raw SQL, nested writes and callbacks.
- Define a narrowly scoped web/mobile identity bootstrap followed by same-transaction revalidation. Do not solve bootstrap by granting ordinary tenant traffic broad access to identity or global tables.
- Keep Global Super Admin, provisioning, maintenance, auth/OTP, backup/restore, health and other control-plane operations on explicit separately audited capabilities.
- The backup cron still enumerates organizations and exports multiple tenants. The digital-receipt worker still has cross-organization queue claim/scan/follow-up work. Give these workers bounded, least-privilege system capabilities, then process tenant-owned follow-up under each tenant context while preserving retry and idempotency.
- Review scalar and polymorphic ownership links, including penalty/online-remittance student references, arrear obligation references and mobile handoff principal/session IDs.
- Expand isolated two-organization tests to all sensitive operations, including upsert/update/delete, raw SQL, relation mismatches, bootstrap, backup/restore, receipt workers, Serializable retry, rollback and allowed/denied global-admin operations.

## Deliberately excluded

No RLS policy, Production migration or row write, role/grant/ownership change, Neon compute/branch/SQL operation, environment or secret change, Preview deployment, Production deployment, EAS build or release submission was performed by this source tranche. The helper is not yet a Production tenant-isolation boundary. Keep the PR unmerged and do not enable RLS until the remaining access paths and authority boundaries are reviewed and validated.
