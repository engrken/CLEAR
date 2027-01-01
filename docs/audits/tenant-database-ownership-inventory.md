# CLEAR tenant ownership inventory

**Status:** static Prisma-schema inventory for the tenant-isolation foundation. This is not a Production database audit and does not enable RLS.

**Source:** `prisma/schema.prisma` on `main` after PR #212 (organization-scoped composite foreign-key integrity). This was derived from GitHub source only; no Neon database or compute was accessed.

## Summary

The current schema contains **38 models**:

| Classification | Models | Interpretation |
|---|---:|---|
| Direct `organizationId` key | 28 | Model stores its organization key directly. |
| Root / global / auth / operational review | 10 | Requires explicit control-plane, identity, onboarding, or mixed-scope classification. |
| Relation-inherited tenant models | 0 | Every tenant-owned application model identified by the static scan has a direct organization key; this does not remove the need to validate its foreign-key relationships. |

## Direct organization-key models (28)

`Signatory`, `Student`, `Enrollment`, `Fund`, `PaymentRequest`, `Collection`, `CollectionSetup`, `Penalty`, `CashAdvance`, `Audit`, `ExpenseItem`, `Collectible`, `OnlineRemittance`, `FundTransfer`, `SystemLog`, `TenantUser`, `VoidTransaction`, `FundRealignment`, `CashierRemittance`, `OfficerPagePresence`, `MobileSession`, `AcademicPeriodConfig`, `AcademicPeriodTransition`, `ArrearPaymentLink`, `PenaltySettlementEvent`, `DigitalReceiptDelivery`, `TransactionEmailPreference`, and `MobileWebHandoff`.

**Important exception:** `MobileWebHandoff.organizationId` is nullable. It also stores `principalType`, `principalId`, and `mobileSessionId` as scalar fields (no Prisma relation). It must not receive a blanket tenant policy until tenant-user and Global Super Admin handoff semantics are separated and the mobile session's organization is verified on the server.

## Root, global, authentication and operational models (10)

| Model | Initial classification question |
|---|---|
| `Organization` | Tenant registry/control-plane root. Limit public metadata and keep tenant administration separately authorized. |
| `VerificationToken` | Authentication/verification state. Confirm the identifier namespace and whether it can represent tenant users or global identities. |
| `AuthThrottle` | Authentication/rate-limit state. Determine whether keys are global, organization-qualified, or identity-qualified. |
| `GlobalSuperAdmin` | Platform-global privileged identity; not tenant data and must use explicit global-administrator authorization. |
| `GlobalAdminAudit` | Platform-global security audit history; restrict to authorized global operators. |
| `GlobalMobileSession` | Platform-global session for Global Super Admin access; keep distinct from tenant MobileSession. |
| `MaintenancePolicy` | Uses a string `scopeKey`; establish the trusted scope registry/parser before RLS. |
| `MaintenanceNotice` | Uses a string `scopeKey`; distinguish global and organization-scoped notices and mutation roles. |
| `MaintenanceAudit` | Uses a string `scopeKey`; preserve global audit visibility while preventing tenant-to-tenant disclosure. |
| `PublicOrganizationRegistration` | Pre-tenant public onboarding record; protect registration tokens and contact details without assuming an organization already exists. |

These records are not automatically public or exempt from security. The scope and required access path must be explicit.

## Relationship integrity already added by PR #212

The merged migration adds eight organization-scoped composite foreign keys:

- Enrollment → Student
- Collection → Student
- ExpenseItem → Audit
- MobileSession → TenantUser
- OfficerPagePresence → TenantUser
- ArrearPaymentLink → Collection
- PenaltySettlementEvent → Penalty
- PenaltySettlementEvent → Collection

The migration also adds the matching composite unique keys and supporting indexes. These constraints prevent the listed tenant-bearing records from referencing a parent row belonging to another organization.

The foreign-key work does not replace application-level authorization or RLS. Review any relationship not represented by those eight constraints, as well as all scalar ID fields below.

## Scalar identifiers requiring application-path review

The following model fields are not declared as Prisma relations in the current schema. Their names may represent public numbers, external identifiers, polymorphic references or legacy links; do not assume they are foreign keys without tracing the consuming code.

- `Student.studentId`
- `PaymentRequest.requestId`
- `Penalty.penaltyId` and optional `Penalty.studentId`
- `CashAdvance.advanceId`
- `Audit.auditId` and `Audit.referenceCaId`
- `OnlineRemittance.submissionId` and optional `OnlineRemittance.studentId`
- `TenantUser.userId`
- `VoidTransaction.referenceId`
- `CashierRemittance.remittanceId`
- optional `AcademicPeriodTransition.transferId`
- `ArrearPaymentLink.obligationId` (polymorphic obligation reference)
- `DigitalReceiptDelivery.eventKey`
- `MaintenancePolicy.scopeKey`, `MaintenanceNotice.scopeKey`, and `MaintenanceAudit.scopeKey`
- `MobileWebHandoff.principalId` and `MobileWebHandoff.mobileSessionId`

For financial identifiers, preserve existing receipt, penalty, arrears, and audit semantics. Never infer or rewrite historical financial links during tenant-hardening work.

## Transaction and execution-path implications

- The shared Prisma client is reused across requests. The existing `withTenant()` extension has no application call sites and does not cover every tenant model; it is not a global security boundary.
- A tenant-context helper must run inside an interactive transaction on the same connection as the tenant queries, using transaction-local `set_config('app.current_organization_id', ..., true)`. Do not use session-level settings with a pooled connection.
- Preserve Serializable transaction boundaries used by financial operations. Introduce the tenant-context statement as the first transaction statement and pass the transaction client to the full unit of work; do not wrap an existing transaction in a nested transaction.
- Explicitly separate tenant financial operations from global provisioning, super-admin OTP/session, maintenance control, public registration, and mixed-scope mobile handoff flows.
- Test backup/restore and cron/digital receipt workers as first-class execution paths, not just browser routes.

## Audit-tool coverage limits to resolve before calling the catalog review complete

The current read-only catalog implementation inventories public base/partitioned tables, table ownership/effective table privileges, direct tenant-key columns, RLS/policies, role flags/direct memberships, and sequences. Before describing it as a complete effective-access audit, extend or separately verify:

- views and materialized views, including whether views execute with invoker or owner privileges;
- routines/functions, EXECUTE grants, and SECURITY DEFINER owners/search paths;
- database and schema privileges (especially CREATE/USAGE);
- default privileges for future tables, sequences, and routines;
- inherited/transitive role membership, not just direct memberships;
- any application schemas or extension-owned objects outside `public`.

These are read-only metadata checks. They must remain in a transaction verified as read-only and use the restricted runtime role.

## Required next foundation

1. Run the guarded Production posture audit with the restricted runtime credential only when explicitly scheduled and justified; the Neon connection used for this work must be the application runtime role, not an owner/migration role.
2. Reconcile the actual Production migration ledger and verify PR #212's composite constraints only through an authorized, read-only check before deciding whether an approved migration is still required.
3. Inventory all tenant query paths, raw SQL, Server Actions, mobile routes, background workers, restore, maintenance, and Global Super Admin operations.
4. Implement a transaction-local context API and migrate tenant transaction boundaries without disrupting Serializable financial operations.
5. Add disposable PostgreSQL tests with two organizations and the restricted runtime role: absent context, foreign-organization reads/writes, nullable handoff, raw SQL, nested relations, rollback, and pooled connection reuse.
6. Only after the above, prepare additive table-by-table RLS policies with both `USING` and `WITH CHECK`; keep global control-plane records deliberate and separately authorized.

## Safety boundary

No CLEAR Neon branch/compute, Production database connection, SQL query, migration, DDL/DML, role/grant change, environment change, deployment, or financial-row mutation was performed in creating this inventory.


## 2026-12-28 — bootstrap revocation model classification

GlobalAdminBootstrapRevocation is platform-global authentication state, not tenant data. It stores only the normalized configured bootstrap email, the active database-backed revoker's GlobalSuperAdmin ID/email, a reason and timestamp. OTP exact-email reads and bounded identity-registry reads are distinct from the authenticated Global Admin insert capability. The marker is append-only at the database trigger boundary; the actor FK is restrictive. RLS design must permit only exact OTP email and candidate-registry SELECT, plus INSERT under the authenticated global-admin context; do not grant ordinary UPDATE/DELETE/TRUNCATE. The advisory lock key uses the normalized bootstrap email and serializes authentication checks against the marker insert.


## 2026-12-29 — current feature-stack model reconciliation

The 38-model count above is the historical main baseline after PR #212. The current Global Admin security feature stack adds the platform-global GlobalAdminBootstrapRevocation model, making the draft stack 39 models: 28 direct organizationId models and 11 root/global/auth/operational models. The new model is platform authentication/control-plane state, not tenant-owned data; its one-way marker stores the normalized bootstrap email, database-backed revoker identity, reason and timestamp. Its dedicated advisory-lock and exact-email/global-identity capabilities must remain separate from ordinary tenant policies. The RLS rollout design uses the 39-model feature-stack classification; do not describe that model as already present on main until the dependent draft stack is released.


## 2026-12-30 — catalog audit scope update

The source-only read-only posture collector has been expanded beyond direct table ownership/grants and RLS flags. It now inventories views/materialized views and view options, effective role membership, schema/database privileges, routines (including SECURITY DEFINER and routine settings), and default privileges. This addresses several previously listed catalog-coverage gaps at the query-design level. The actual report remains uncollected: do not describe this as a Production or Neon posture result. A future authorized read-only run must use the exact restricted runtime credential and keep its output private.


## 2026-12-30 — posture summary relation-type semantics

The catalog report distinguishes tenant-keyed relations from tenant-keyed base/partitioned tables. Views and materialized views remain counted and listed in the raw catalog output, but they are not classified as tables missing RLS or table policies because those PostgreSQL controls apply to table relations. Their view options and owner/invoker semantics require separate review. This is a report-semantics correction only; no live database posture was collected.
