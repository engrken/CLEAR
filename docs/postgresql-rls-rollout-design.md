# CLEAR PostgreSQL Row-Level Security Rollout Design

**Status:** first application-table pilot prepared on `security/rls-and-bootstrap-operations-design`; no database policy has been applied. The pilot targets only ephemeral `OfficerPagePresence`.
**Scope:** tenant isolation for the CLEAR PostgreSQL application.

## Why this is a staged change

The current schema has 28 models with a direct `organizationId` column.

**Schema-scan list (not yet a complete raw-SQL/job inventory):**

`AcademicPeriodConfig`, `AcademicPeriodTransition`, `ArrearPaymentLink`, `Audit`, `CashAdvance`, `CashierRemittance`, `Collection`, `CollectionSetup`, `Collectible`, `DigitalReceiptDelivery`, `Enrollment`, `ExpenseItem`, `Fund`, `FundRealignment`, `FundTransfer`, `MobileSession`, `MobileWebHandoff`, `OfficerPagePresence`, `OnlineRemittance`, `PaymentRequest`, `Penalty`, `PenaltySettlementEvent`, `Signatory`, `Student`, `SystemLog`, `TenantUser`, `TransactionEmailPreference`, and `VoidTransaction`.

Some of these rows may have an indirect organization relationship or special lifecycle semantics (for example, payments and mobile handoffs). Before assigning policies, inspect each model's foreign keys, the live physical table definition, and whether a query intentionally spans organizations. Models without a trustworthy direct tenant key need a reviewed tenant key/composite-FK strategy rather than an improvised policy. These include student/enrollment records, tenant users and mobile sessions, finance and remittance records, audits/system logs, payment requests, period transitions, settlement links/events, receipt delivery preferences, and mobile handoff records.

The current `lib/tenant.ts` helper uses a Prisma query extension to add `organizationId` predicates for a subset of models. Its own header correctly says that it does not cover raw SQL, nested relation writes, or every tenant-owned model. Many application call sites also use the shared Prisma client directly. Enabling RLS before transaction context is propagated to every tenant query would therefore fail closed in unexpected parts of the application.

RLS is an additional database boundary, not a replacement for application authorization, permission/tab checks, transaction ownership checks, or the current explicit tenant predicates.

## Target security model

1. Each request authenticates the actor and validates current tenant membership/role from the database.
2. The application derives the immutable `organizationId` from that verified membership or from a separately verified Global Super Admin's selected tenant. Do not trust a body, query parameter, or client-supplied organization claim as the source of authorization.
3. Every database unit of work for a tenant runs inside one Prisma interactive transaction. As its first statement, set the tenant context transaction-locally:
   ```sql
   SELECT set_config('app.current_organization_id', $1, true);
   ```
   The third argument `true` is mandatory: it makes the setting local to the current transaction, so it cannot leak through a pooled connection after commit/rollback.
4. Policies compare each row's `organizationId` against `NULLIF(current_setting('app.current_organization_id', true), '')`. Missing context must never become an unrestricted query.
5. Keep database access roles distinct: a schema/migration owner and a restricted runtime role. The runtime role must not be superuser and must not have `BYPASSRLS`. Apply `FORCE ROW LEVEL SECURITY` to tenant-owned tables after role behavior is verified. Table owners otherwise normally bypass RLS; superusers and BYPASSRLS roles remain privileged even with forced RLS.
6. Global administrators do not receive a general application bypass role. After fresh global-admin session verification, a cross-tenant operation binds a single selected organization context for that unit of work. Global dashboards that intentionally aggregate across tenants need separately reviewed, narrow database functions/views or a bounded server-side fan-out—not an unrestricted runtime connection.

## Policy template

For a table with a direct `organizationId` column:

```sql
ALTER TABLE "Student" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Student_organization_scope"
ON "Student"
USING (
  "organizationId" =
  NULLIF(current_setting('app.current_organization_id', true), '')
)
WITH CHECK (
  "organizationId" =
  NULLIF(current_setting('app.current_organization_id', true), '')
);

ALTER TABLE "Student" FORCE ROW LEVEL SECURITY;
```

Use explicit policies for each eligible tenant-owned table. Never generate a policy blindly from model names: verify the physical table/column name, ownership and relation semantics against the deployed PostgreSQL catalog first.

For join/child tables without their own `organizationId`, prefer adding a tenant key and enforcing a composite foreign key to the tenant parent. A parent-existence policy is a fallback only after its query plan and recursion behavior are understood. Avoid broad `SECURITY DEFINER` functions.

## Required transaction helper

Introduce one typed helper that accepts a validated tenant ID and an interactive transaction callback. Its first statement sets the transaction-local setting using a bound parameter, and it passes only the transaction client to downstream service code.

- Do not set a connection-level/session-level variable.
- Do not allow callers to supply an arbitrary prebuilt Prisma client.
- Do not fall back to the unscoped singleton when a transaction fails.
- Do not silently nest an independent transaction; pass the transaction client down the call stack.
- Add equivalent wrappers for authenticated background jobs. A job must carry a tenant ID, revalidate that the tenant is active, and establish the context for each job transaction.
- A route that needs multiple tenants must process each tenant in a separate validated transaction.

## Rollout sequence

### Gate 0 — inventory and role proof
- Inventory all 28 direct-`organizationId` models, models whose tenant relationship is indirect, views, raw SQL, Prisma nested writes, background jobs, scheduled tasks, and Global Super Admin cross-tenant operations.
- Verify which PostgreSQL role the Vercel runtime actually uses without exposing connection strings. Verify its role attributes and grants using read-only catalog queries.
- Confirm the runtime role is `NOBYPASSRLS`, not a superuser, and is not the owner of protected tables. Preserve a separate migration/owner identity.
- Confirm every required endpoint/service can execute in a transaction-bound context before enabling any policy.

### Gate 1 — isolated PostgreSQL pilot
- Use only the disposable PostgreSQL database provisioned by an explicitly run CI job or a separately approved disposable database. Never rehearse RLS on Neon Production or an ordinary shared Preview branch.
- The first application-table pilot is `OfficerPagePresence`, a short-retention collaboration-presence table with one direct `organizationId`, one composite FK to `TenantUser`, one service file, and two authenticated API entry points. It is intentionally selected ahead of finance, student, payment, and audit tables.
- All application reads/writes for this table must use `withTenantTransaction`; its first SQL statement sets `app.current_organization_id` using `set_config(..., true)` and all downstream queries use the interactive transaction client.
- The additive pilot migration enables and forces RLS for `OfficerPagePresence` only. It does not change the `TenantUser` policy or any financial/transaction table.
- The manual-only PostgreSQL 16 workflow creates the actual CLEAR table shape and composite user FK, applies the exact migration SQL, and verifies Tenant A/B reads/writes, forged inserts, missing context, the server-side role's NOBYPASSRLS/non-owner status, commit/rollback pool reuse, and a superuser bypass control.
- The workflow remains manual-only and must not be dispatched until explicitly approved. The application migration is not applied to Neon.

### Gate 2 — expand in dependency groups
- Expand from roster/session models to audit, payment, remittance, and settlement models only after each group's route/action tests and schema constraints pass.
- Add tenant keys/composite FKs to indirect child tables where required.
- Keep application-level tenant predicates and `withTenant` while migrating. Remove them only in a separately reviewed cleanup after all RLS policies and negative tests are proven.
- Add policies for all applicable raw SQL access and review views/functions for owner/bypass behavior.

### Gate 3 — Production readiness
- Require a fresh, verified Neon recovery point, tested non-finalizing restore, exact Production branch/database/runtime-role attestation, financial write freeze for migration, and separately authorized production migration/deployment.
- Roll out policies in small batches. Observe authorization-denial metrics and tenant-specific synthetic smoke tests before the next batch.
- Preserve an operational emergency stop for affected tenant endpoints. Do not roll back by disabling all RLS or swapping Production to an owner/bypass connection.

## Minimum regression matrix

| Scenario | Required result |
| --- | --- |
| Missing tenant context: SELECT | No rows |
| Missing tenant context: INSERT/UPDATE | Rejected |
| A context reads A row | Allowed |
| A context reads B row | No rows |
| A context updates/deletes B row | Rejected/no row affected |
| A context inserts a row claiming B | Rejected |
| A nested relation references B parent | Rejected |
| A raw SQL query references B | No rows/rejected |
| A transaction commits then pooled connection is reused for B | B only; no A-context leakage |
| Tenant disabled or membership revoked before action | Application authorization denies before transaction |
| Verified Global Admin selects B | B-only context for that transaction; no unrestricted role |
| Background job missing/invalid organization | Fails closed |

## Rollback and recovery

RLS policy rollout is fail-closed. If an endpoint fails after a policy is enabled, stop that affected route/job or roll forward the missing transaction-context propagation. Do not disable RLS globally, grant `BYPASSRLS`, or silently use the owner connection as an application fallback. Any emergency policy rollback must be a narrow, reviewed migration with a recorded incident and verified tenant isolation tests.

## Current blockers / non-claims

- The application-table pilot exists on this feature branch, but it is not validated until the manual PostgreSQL workflow passes.
- The Production runtime database role has not been attested; Vercel environment values were not decrypted.
- The 28-model direct-`organizationId` list is a schema scan, not a complete inventory of indirect relations, raw SQL, jobs, or all authorization call sites.
- The migration has not been executed; no database role, Production setting, or deployed database policy was changed.


## OfficerPagePresence application-table RLS pilot harness

A manual-only workflow, `.github/workflows/postgresql-rls-pilot.yml`, runs `scripts/ci/postgresql-rls-pilot.sql` on a disposable PostgreSQL 16 service. The harness creates the CLEAR `Organization`, `TenantUser`, and `OfficerPagePresence` table shapes, applies the exact application migration, and tests through a separate non-owner, `NOBYPASSRLS`, non-superuser runtime role. It checks:

- Tenant A and Tenant B see only their own rows.
- A tenant cannot update/delete another tenant's row, move its own row to another organization, insert a forged tenant row, or link its presence row to another tenant's user.
- Missing context returns no rows and rejects writes.
- `set_config(..., true)` does not leak context into the next transaction on the same connection.
- The tested runtime role is neither superuser nor `BYPASSRLS`.

**This pilot exercises one real CLEAR table shape and its exact migration, but only on an isolated PostgreSQL 16 service.** It is not proof that the Production runtime role is restricted, that every Production row has valid tenant ownership, or that any other CLEAR model is protected. The workflow is manual-only and has not been dispatched. No Neon database or Vercel environment has been changed.


## First application-table pilot implementation — 2026-12-26

- Added `lib/tenant-transaction.ts`, which accepts a validated server-side organization ID, sets `app.current_organization_id` as the first statement in an interactive Prisma transaction with transaction-local scope, and passes the transaction client to the callback.
- Refactored all `OfficerPagePresence` reads/writes/deletes in `lib/collaboration-service.ts` to use that helper. The web and mobile routes continue to derive the organization ID from their server-side membership/session guards.
- Added `20261226000100_officer_page_presence_rls`, which enables and forces a tenant policy only for `OfficerPagePresence`.
- Replaced the synthetic-only manual pilot SQL with a disposable fixture mirroring the actual model columns and composite `TenantUser` foreign key. The workflow checks RLS using a non-owner, non-superuser, `NOBYPASSRLS` role, plus commit/rollback reuse and a superuser bypass control.
- Added source-level regression tests to the existing `test:security` suite.

**Still unverified:** the manual workflow has not been dispatched; the actual Vercel Production runtime role and its grants/ownership attributes have not been attested; no Production row-level policy or migration has been applied. The pilot must pass before it is considered validated, and broader tenant models still require their own access inventories and staged migrations.
