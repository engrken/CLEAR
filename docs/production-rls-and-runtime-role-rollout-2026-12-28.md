
# CLEAR Production PostgreSQL RLS and runtime-role rollout design

**Date:** 2026-12-28  
**Status:** Design only; no Production RLS policy, grant, role, migration or connection was changed.

## 1. Current verified source inventory

The current Prisma schema on the tenant-context feature stack contains 39 models. A source scan found 28 with a direct `organizationId` field:

`Signatory`, `Student`, `Enrollment`, `Fund`, `PaymentRequest`, `Collection`, `CollectionSetup`, `Penalty`, `CashAdvance`, `Audit`, `ExpenseItem`, `Collectible`, `OnlineRemittance`, `FundTransfer`, `SystemLog`, `TenantUser`, `VoidTransaction`, `FundRealignment`, `CashierRemittance`, `OfficerPagePresence`, `MobileSession`, `AcademicPeriodConfig`, `AcademicPeriodTransition`, `ArrearPaymentLink`, `PenaltySettlementEvent`, `DigitalReceiptDelivery`, `TransactionEmailPreference`, and `MobileWebHandoff`.

The other 11 models are purpose-bound, identity or platform-control records rather than ordinary organization-owned business rows:

- `Organization` is the tenant root and requires a separately reviewed row-visibility policy.
- `VerificationToken` and `AuthThrottle` are identity/security infrastructure. Their readers/writers must be limited to exact purpose, account/email identity and rate-limit keys.
- `PublicOrganizationRegistration` is pre-tenant provisioning state and must use its exact email, registration ID and one-use challenge contexts.
- `GlobalSuperAdmin`, `GlobalAdminAudit`, `GlobalAdminBootstrapRevocation`, `GlobalMobileSession`, `MaintenancePolicy`, `MaintenanceNotice` and `MaintenanceAudit` are platform control-plane records with dedicated global-principal or maintenance-purpose access.

Three organization-keyed models do not expose an ordinary Prisma `Organization` relation field in the current schema: `PaymentRequest`, `OfficerPagePresence` and `MobileWebHandoff`. `MobileSession` does have an `Organization` relation and a composite `TenantUser` relation keyed by `[organizationId, tenantUserId]`; both ownership paths still require constraint and query review. The three relationless models require their organization ownership to be proven through concrete constraints and their raw-SQL/application access paths—not inferred from a relation helper. This is a model-source classification, not a completed per-query or production-catalog audit.

## 2. RLS policy classes

### Organization root

An organization row should be visible to a tenant principal only when its ID matches the selected transaction organization context. Global administration needs a separate database-verified global principal and a purpose-bound global read path. Do not add a blanket policy that makes every organization row visible whenever a client-supplied role string says "global".

### Tenant-bearing tables

For a table with a direct `organizationId`, the first policy shape to validate is fail-closed and exact:

```sql
USING (
  "organizationId" =
    NULLIF(current_setting('app.current_organization_id', true), '')
)
WITH CHECK (
  "organizationId" =
    NULLIF(current_setting('app.current_organization_id', true), '')
)
```

The actual policy must use the model's exact physical table/column names and preserve the intended write behavior. Apply both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` only after the runtime-role ownership and grant plan is proven. A missing/empty context must return no tenant rows and reject tenant writes.

Composite tenant foreign keys remain necessary. RLS cannot replace referential integrity: child rows must not be able to point at a Student, Enrollment, TenantUser, Organization, Collection or other parent from a different tenant.

### Purpose-bound identity and registration tables

Do not force ordinary organization RLS onto tables that exist before an Organization does. Keep public registration email lookup, registration-ID challenge verification, verification-token redemption and throttling as separate narrow capabilities. The caller must not obtain an unbounded list of registered emails, tokens or challenges.

### Global and maintenance control plane

Global Admin operations must revalidate the active database-backed principal, exact session, current email and session version inside the same transaction that reads or changes control-plane data. Global Mobile operations additionally bind the exact GlobalMobileSession ID, admin ID/email/generation, revocation state and expiry. When a Global Admin intentionally accesses one tenant's data, lock the selected Organization and establish that exact organization context before querying tenant rows.

Maintenance and worker paths need explicit purpose-bound capabilities, bounded target sets and auditable operations. A cron header or a UI flag is not a database principal.

## 3. Important trust limitation of custom GUC context

The current transaction-context foundation uses parameterized `set_config(..., true)`, reads the value back and passes the same Prisma transaction client to protected queries. This is valuable because:

- the context is transaction-local and does not leak across pooled connections;
- a missing context fails closed in the helpers and synthetic RLS probes;
- session, organization and target-row checks can be locked in the same database transaction;
- the existing disposable PostgreSQL suite tests organization A/B isolation, missing context and selected revocation locks.

However, PostgreSQL custom GUCs are not intrinsically unforgeable. A database session with arbitrary SQL execution under the application runtime role can generally call `set_config` for a custom setting. Therefore, `app.current_organization_id` plus RLS should not be described as a cryptographic boundary against arbitrary SQL executed with stolen runtime credentials. It is an important defense against missing filters and unsafe query composition, but it must be combined with least-privilege grants and a trusted identity-to-context mechanism.

Before claiming database-enforced isolation against a compromised SQL execution path, choose and test a trusted context issuer. Options to evaluate include a narrowly scoped database-owned capability verifier that accepts a short-lived signed principal/tenant capability, or a distinct database principal boundary where operationally feasible. Do not add a SECURITY DEFINER function that blindly trusts a caller-supplied organization ID. Any signing key or verifier secret must remain outside the database and outside ordinary query logs. The exact design must be threat-modelled before implementation; no such key or function is introduced by this document.

## 4. Runtime and migration role plan

The target runtime principal should be a dedicated login role with:

- `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION` and `NOINHERIT`;
- no ownership of application schemas, tenant tables, audit tables or RLS policies;
- no membership in the migration-owner role and no ability to `SET ROLE` into an owner/bypass role;
- only the exact `SELECT`, `INSERT`, `UPDATE`, `DELETE` and sequence privileges required by the application paths;
- no `TRUNCATE`, schema/table `CREATE`, `ALTER`, `DROP`, `TRIGGER`, `REFERENCES` or grant-option privileges unless a reviewed control explicitly requires them.

Keep migration ownership separate from the runtime login. The production migration operator must not be embedded in the Vercel runtime connection. Worker/backup roles should be separate purpose-bound principals rather than a shared BYPASSRLS credential. The audit table owner must be a non-login owner distinct from the runtime writer.

The current Vercel secret values and actual production DB role identity have not been inspected. Do not infer role attributes or grants from environment-variable names or the presence of a connection string.

## 5. Required table-by-table rollout matrix

Before any Production RLS migration, complete a checked-in matrix for every model/table, including implicit many-to-many tables and raw-SQL-only tables. For each record:

1. physical table and owning schema;
2. tenant key and parent-ownership relationship;
3. current PK/FK/composite FK/unique constraints and indexes;
4. reads and writes from API handlers, Server Actions, mobile routes, raw SQL, callbacks, cron/workers, backup/restore and maintenance code;
5. allowed principal/context (tenant, Global Admin, public registration, worker or maintenance);
6. SELECT policy and write `USING`/`WITH CHECK` policy;
7. runtime-role grants and table owner;
8. positive and negative tests for two tenants, missing/stale context, wrong parent IDs, revoked/disabled principals and concurrent revocation.

Do not guess policies for indirect child tables. Add a direct tenant key and composite foreign key where it produces a clearer, enforceable ownership relation; otherwise document and prove the exact parent-derived ownership path.

## 6. Table-level policy matrix

The current source-level, per-model selector and policy-intent matrix is maintained in [`docs/tenant-rls-policy-matrix-2026-12-31.md`](tenant-rls-policy-matrix-2026-12-31.md). It separates direct organization-keyed models from purpose-bound/root/platform-control models and identifies special cases such as `PaymentRequest`, `OfficerPagePresence`, `MobileSession` and nullable-tenant `MobileWebHandoff`.

The matrix is a candidate policy design, not executable DDL or evidence that every FK/query path has been audited. Its unresolved gates—trusted context, exact runtime grants, implicit join tables, raw SQL/call-site coverage and restricted-role tests—remain mandatory.

## 7. Release gates

1. Finish the source-level model, route, Server Action, job and raw-SQL inventory.
2. Resolve the trusted-context mechanism and the role-ownership/grant model.
3. Rehearse migrations from both an empty disposable database and a sanitized snapshot shaped like the current schema. Do not rewrite historical migrations to conceal migration-baseline gaps.
4. Run the full RLS suite under the exact intended non-owner, non-superuser, NOBYPASSRLS runtime role. Confirm every denied operation returns no tenant data and no partial writes.
5. Review connection pooling and transaction boundaries so each tenant query uses the same transaction client that established context.
6. Only after a separate owner-approved release plan, inspect the actual Production branch/role read-only, verify backups and migration compatibility, and schedule Production RLS activation independently from application changes.

**No Production RLS, FORCE RLS, grants, roles, migrations, data, secrets, Vercel environment or deployment were changed for this design.**

## 2026-12-29 follow-up — worker and backup principal boundary

Source review now distinguishes the current application worker paths:

- Scheduled backup verifies the Vercel cron bearer and enumerates Organization IDs, then loads each tenant's records using a transaction-local organization context. Its public Blob object is AES-GCM ciphertext; tenant audit markers are written inside an organization transaction.
- Digital-receipt dispatch has a dedicated minimal queue-metadata context. It must not expose receipt content through the global queue scan; each candidate is subsequently reloaded and processed in the exact tenant context.
- Manual backup/restore uses authenticated administrator/Global Admin authority and the financial transaction context; restore additionally enforces exact same-origin, a streamed 12 MiB cap plus bounded multipart overhead, AES-GCM authentication and per-row tenant/parent checks before upsert.

The backup cron bearer is an invocation capability, not a PostgreSQL principal. The generic organization transaction helper installs a transaction-local GUC but does not authenticate a worker identity. Therefore the production role plan still needs explicit purpose-bound worker, backup, restore/maintenance, migration and audit roles (where feasible), exact grants, worker-specific table policy exceptions, and a trusted context issuer. Do not treat the current source wrappers as proof that Production RLS can safely trust arbitrary runtime SQL. No policy, role, grant, database, backup, Blob object, secret or deployment was changed.


## 2026-12-30 follow-up — backup enumeration scope

The encrypted backup cron's cross-tenant Organization discovery now uses the fixed `app.current_backup_worker=encrypted-backup-cron-v1` context. The helper is intentionally non-generic: after the route verifies CRON_SECRET and the backup encryption key, it returns only Organization IDs and subdomains. Tenant-owned snapshots still run separately through `withOrganizationContextTransaction`.

This reduces root-Prisma escape paths and gives a future RLS policy a purpose-specific marker. It does not authenticate the scheduled worker to PostgreSQL: application code can still set the GUC. Before Production enforcement, grant only the minimum Organization columns to an appropriately restricted backup role, design a trusted context issuer, and prove the path under the exact non-owner/non-BYPASSRLS role. The backup route was not invoked and no backup/restore or Production setting was changed.

## 2026-12-31 — schema-to-RLS model inventory guard

A source regression now parses the Prisma model declarations and compares them with the explicit direct-`organizationId` and purpose-bound/global model lists above. It fails when a model is added, removed, duplicated, omitted or moved between classifications without a corresponding RLS design update. It also pins the four organization-keyed models whose schema does not expose a conventional Organization relation.

The regression is included in `npm run test:security`. It is source-only coverage: it does not inspect a live database, establish actual foreign-key ownership, generate policies, or authorize an RLS rollout. The 39-model count and 28/11 classification remain the current feature-branch snapshot and must be deliberately revised when the Prisma schema changes.