# CLEAR — tenant database-isolation preflight

**Status:** preflight tooling only; no RLS policy, schema, role, grant, or production database change is included.

## Current architecture observations

The Prisma schema has 28 models with a direct `organizationId` field. Other application tables, global platform records, maintenance controls, identity records, and registration/verification records must be classified separately. `MobileWebHandoff` has an optional tenant key and must support tenant and global-admin flows deliberately.

The shared Prisma client in `lib/prisma.ts` is reused across requests. `lib/tenant.ts` defines a `withTenant()` query extension, but the repository-wide call-site search found no application usages. Its model allowlist also does not cover every model with a direct `organizationId` column. The helper is therefore not a global isolation control and explicitly does not protect raw SQL or nested relation writes.

Tenant session scope and route authorization remain important application controls, but they do not prevent a database credential from querying another organization's rows directly.

## Read-only command

Set `DATABASE_URL` to the restricted runtime credential (not a migration/owner credential), then run `npm run audit:tenant-db:readonly`.

The command requires explicit `--confirm-read-only` (included in the npm script), starts an interactive transaction, makes `SET TRANSACTION READ ONLY` its first statement, verifies PostgreSQL's read-only transaction state, and then reads catalog views only. It does not execute migrations, DDL, DML, grants, revokes, or policy changes.

The JSON report includes role flags, direct role memberships, table owners, effective table privileges, direct `organizationId` columns, RLS/forced-RLS state, policy definitions, and sequence privileges. Keep the report private because it discloses internal database structure and role names.

## Classification rules

- A table with a direct `organizationId` column is a direct tenant-key candidate.
- A table without that column is not automatically global; determine ownership through relations and application query paths.
- Global administrators, maintenance control, registrations, OTP/verification, audit, mobile handoff, and backup/restore paths need explicit classification.
- The existing `withTenant()` extension must not be treated as an RLS substitute or assumed active simply because it is defined.

The companion [tenant ownership inventory](tenant-database-ownership-inventory.md) records the 28 direct organization-key models, the nullable mobile handoff case, global/authentication/maintenance records, the eight composite relationships already covered by PR #212, and scalar identifiers that need application-path review.

## RLS rollout sequence

1. Refresh the catalog inventory for the actual runtime role.
2. Build a complete model/table ownership matrix: direct tenant, relation-inherited tenant, global platform, auth/identity, maintenance/system, and mixed-scope records.
3. Design transaction-scoped context using `set_config('app.current_organization_id', value, true)`. The setting must be local to the transaction and set on the same connection used for tenant queries.
4. Refactor tenant operations into transaction boundaries. Cover Server Actions, Route Handlers, mobile APIs, backup/restore, cron/delivery workers, maintenance checks, and health/audit tools. Separate global-admin operations explicitly.
5. Add disposable-PostgreSQL tests with at least two organizations and the restricted runtime role. Test missing context, cross-organization reads/writes, upserts, nested relations, raw SQL, rollback, and pooled connection reuse.
6. Add additive per-table RLS migrations only after the application is ready. Validate `USING` and `WITH CHECK` policies, ownership/forced-RLS behavior, and all background flows.
7. Reduce runtime grants only after every route and job has been exercised with the restricted role. Keep migration/schema ownership separate and preserve explicit audited global-administration operations.

## Non-goals

This preflight does not enable or force RLS, alter role memberships/ownership/grants/passwords/environment variables, apply migrations, touch production rows, use real financial records for tests, trigger Preview deployments, or deploy. The next slice is transaction-scoped tenant context and a synthetic two-organization CI harness—not a blanket RLS migration.
