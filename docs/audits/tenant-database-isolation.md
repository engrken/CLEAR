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


## 2026-12-30 — RLS context trust boundary and rollout contract

### Important trust boundary

A transaction-local custom setting such as `app.current_organization_id` is **not an authenticated identity**. A PostgreSQL role that can issue arbitrary SQL can generally call `set_config` for a custom setting itself. Therefore, a policy that trusts only `current_setting('app.current_organization_id', true)` protects against omitted tenant predicates and accidental cross-tenant query paths only when the application correctly establishes context; it does not contain an attacker who has arbitrary SQL execution under the shared runtime credential and can forge the setting.

Do not describe the current context helper or a future GUC-only RLS policy as a defense against a compromised application runtime credential. The helper must continue to set context transaction-locally, verify the setting, and require every query to use the same transaction client, but those properties alone do not authenticate the tenant to PostgreSQL.

### Policy and role design requirements

Before any RLS migration is proposed for Production:

1. Classify each table as tenant-owned, global control-plane, authentication/identity, maintenance, public onboarding, or mixed-scope. For tenant-owned tables, identify the authoritative tenant key and every relationship/foreign-key path.
2. For each tenant table, specify both `USING` and `WITH CHECK` predicates. Define how INSERT, UPDATE, DELETE, SELECT, upsert, nested writes, relation filters, raw SQL, and background jobs behave with missing or mismatched context.
3. Decide and document the threat model. GUC-only policies are defense-in-depth against application query omissions, not against a malicious or compromised shared runtime credential. Stronger database-level tenant identity requires a trust mechanism the runtime SQL caller cannot forge, such as independently authenticated per-tenant database principals or a database-verifiable signed context whose signing authority is not available to the shared query runtime. Do not claim this stronger property until the trust chain and rotation/revocation process are implemented and tested.
4. Keep migration/owner credentials separate from runtime credentials. The runtime principal must not own tenant tables, bypass RLS, alter policies/functions, grant itself privileges, or assume a role with broader access. Verify effective/inherited role membership and schema/database privileges, not only direct table grants.
5. Keep global administrator, OTP, registration, maintenance, backup/restore, and mixed mobile-handoff operations out of blanket tenant policies. Give each a narrowly scoped control-plane policy and capability; do not infer a global bypass from a user-supplied tenant setting.
6. Test with at least two synthetic organizations and the exact restricted runtime principal: no context, forged context, wrong context, read/write/upsert/nested relation, raw SQL, connection reuse, rollback, job identity, and global-admin negative/positive cases. Tests using a migration owner or superuser are not evidence of runtime RLS enforcement.

### Current implementation status

The current transaction-local settings and context helpers remain application plumbing only. No Production RLS policy, FORCE RLS, role, grant, secret, or database connection was changed in this review. The next safe deliverable is a reviewed per-table policy matrix and trust-model decision, followed by disposable PostgreSQL tests under a restricted synthetic runtime role. Production catalog inspection still requires an explicitly authorized read-only run using the actual restricted runtime credential.


## 2026-12-30 — read-only catalog coverage expansion

The guarded posture collector now includes non-system schemas and their effective USAGE/CREATE privileges; current-database CONNECT/CREATE/TEMP privileges; views and materialized views alongside ordinary/partitioned tables (including relation options such as view security settings); executable routines with owner, SECURITY DEFINER flag, configured routine settings/search-path data and effective EXECUTE privilege; default ACL entries; and effective/transitive role membership in addition to direct memberships.

These are fixed catalog SELECT statements executed only after the CLI starts and verifies a read-only transaction. The change expands what the source audit can report; it is not a live database inspection. The CLI has not been run against CLEAR Neon or Production, and no role/grant, schema, policy, migration or environment was changed.
