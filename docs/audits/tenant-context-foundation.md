# CLEAR — transaction-scoped organization context foundation

**Status:** source-level foundation with disposable-PostgreSQL CI coverage. No existing route or financial action has been migrated and no Production database configuration has changed.

## Implemented building block

- `withOrganizationContextTransaction(organizationId, operation)` starts one interactive Prisma transaction.
- It sets `app.current_organization_id` with PostgreSQL `set_config(..., true)`, using bound parameters and a fixed allowlist of setting names.
- It reads the setting back before calling application code.
- The callback receives the transaction client. All tenant queries in that operation must use this supplied client, not the root `prisma` singleton.
- The context is transaction-local, so PostgreSQL clears it after commit or rollback when the pooled connection is reused.

## CI proof

The integration test runs only in the GitHub Actions PostgreSQL 16 service, requires the expected disposable database name, and refuses remote hosts. It creates a temporary synthetic table, forces RLS, and uses a disposable `NOLOGIN` test role with only SELECT/INSERT on the fixture. It verifies two-organization read isolation, same-organization insert success, cross-organization insert denial, missing-context denial, one-connection pool reuse, and context cleanup after commit/rollback.

## Security boundary

This helper is **not yet a data-isolation boundary**. CLEAR Production still has no RLS policies from this work, and no application call sites have been switched. A transaction-local setting by itself does not filter Prisma queries or raw SQL. The helper becomes an enforcement mechanism only when reviewed RLS policies are installed and the entire operation uses the supplied transaction client.

The organization ID must be resolved and authorized by server-side authentication/tenant resolution. Do not accept an unverified request-body, query-string, or header value as authority. Do not route Global Super Admin, onboarding/registration, authentication, maintenance, backup/restore, scheduled jobs, or system health through this tenant callback until each path has an explicit ownership classification. The existing `withTenant()` query extension remains separate and has no discovered application call sites; it is not database enforcement.

## Deliberately excluded

No Neon endpoint, compute, branch, or SQL resource was accessed. No schema migration, database role/grant change, RLS migration, Production data access, environment change, Preview deployment, or Production deployment was performed.
