
# CLEAR tenant RLS policy matrix — source design

**Snapshot:** `security/clear-rls-audit-ops-design-20261228`  
**Source inspected:** `prisma/schema.prisma` at `30960b4565c623ebb6558369952b9894babfa355`  
**Status:** Design-only matrix. No RLS policy, FORCE RLS setting, database role, grant, migration or Production connection was changed.

## 1. How to read this matrix

This is a per-model classification and candidate policy plan, not an executable migration. The 39 Prisma models divide into 28 with a direct `organizationId` field and 11 purpose-bound, root or platform-control models. The source regression `scripts/ci/tenant-db-rls-model-inventory.test.mjs` compares these lists with the live Prisma schema text, checks the special Organization/TenantUser relation cases, and asserts that this matrix has exactly one row for every schema model.

For the 28 direct-key models, the initial candidate row predicate is exact organization equality:

- Read, update and delete visibility (`USING`): the row's `organizationId` equals the organization bound by an authenticated, trusted tenant context.
- Insert and update acceptance (`WITH CHECK`): the new row's `organizationId` equals that same trusted context.
- These predicates are only a design candidate. A caller-controlled PostgreSQL custom GUC is forgeable by a session with arbitrary SQL execution; GUC-only RLS must not be represented as protection against a compromised shared runtime credential. Resolve and test the context-issuer/trust model and least-privilege runtime role before using the candidate predicates in Production.
- RLS does not replace application role/tab/record ownership checks or composite foreign keys. Those controls still need to be reviewed per write path and parent relationship.

## 2. Direct organization-keyed models (28)

| Prisma model | Tenant selector | Candidate RLS policy intent | Table-specific ownership / release check |
|---|---|---|---|
| `Signatory` | `organizationId` | Exact tenant equality for SELECT/UPDATE/DELETE; same equality in WITH CHECK for INSERT/UPDATE. | Review signatory administration, role authority and any references from financial/reporting outputs. |
| `Student` | `organizationId` | Exact tenant equality for reads and writes. | Verify all child relationships and student roster imports/removals; test forged student IDs across organizations. |
| `Enrollment` | `organizationId` | Exact tenant equality for reads and writes. | Prove both student and class/subject ownership are in the same organization. |
| `Fund` | `organizationId` | Exact tenant equality for reads and writes. | Verify account/fund identifiers and all collection, expense and transfer references are tenant-consistent. |
| `PaymentRequest` | `organizationId` | Exact tenant equality; do not expose idempotency rows across organizations. | No ordinary Organization relation exists in this model. Preserve `@@unique([organizationId, requestId])`; prove every read/write binds the authenticated organization. |
| `Collection` | `organizationId` | Exact tenant equality for reads and writes. | Verify linked student, fund, receipt and cashier ownership; test nested writes and raw SQL. |
| `CollectionSetup` | `organizationId` | Exact tenant equality for reads and writes. | Ensure setup selection and updates cannot cross organization or academic-period boundaries. |
| `Penalty` | `organizationId` | Exact tenant equality for reads and writes. | Verify student, receipt, settlement and void relationships; negative-test foreign parent IDs. |
| `CashAdvance` | `organizationId` | Exact tenant equality for reads and writes. | Verify signatory, approval, liquidation and receipt ownership paths. |
| `Audit` | `organizationId` | Exact tenant equality for reads and writes. | Verify audit parent and expense-item relationships; preserve actor/role checks and audit sequencing. |
| `ExpenseItem` | `organizationId` | Exact tenant equality for reads and writes. | Confirm the referenced audit belongs to the same organization; test nested create/update. |
| `Collectible` | `organizationId` | Exact tenant equality for reads and writes. | Verify student, period and payment relationships; preserve financial state transitions. |
| `OnlineRemittance` | `organizationId` | Exact tenant equality for reads and writes. | Public pre-authenticated remittance needs a separate exact organization capability; verify student lookup, proof insert and audit share one transaction. |
| `FundTransfer` | `organizationId` | Exact tenant equality for reads and writes. | Verify both source and destination funds belong to the same organization and period. |
| `SystemLog` | `organizationId` | Exact tenant equality for scoped reads and inserts. | Confirm all audit/log writes carry server-derived organization ID; do not permit caller-selected organization. |
| `TenantUser` | `organizationId` | Exact tenant equality for reads and writes. | Verify role changes, last-administrator controls, invitations and session revocation are principal-scoped. |
| `VoidTransaction` | `organizationId` | Exact tenant equality for reads and writes. | Ensure referenced receipt/payment/collection is in the same organization and void permission is revalidated in-transaction. |
| `FundRealignment` | `organizationId` | Exact tenant equality for reads and writes. | Verify source/destination fund and period ownership; keep paired updates atomic. |
| `CashierRemittance` | `organizationId` | Exact tenant equality for reads and writes. | Verify cashier, collection, receipt, reconciliation and posting scope. |
| `OfficerPagePresence` | `organizationId` | Exact tenant equality for reads and writes. | No ordinary Organization relation exists. The `officer` relation uses composite `[organizationId, tenantUserId]`; preserve and test that parent binding. |
| `MobileSession` | `organizationId` | Exact tenant equality for reads and writes. | Has an Organization relation and a composite TenantUser relation on `[organizationId, tenantUserId]`. Verify both constraints and session revoke/expiry paths. |
| `AcademicPeriodConfig` | `organizationId` | Exact tenant equality for reads and writes. | Ensure only the current organization's period settings are readable/mutable; test overlapping or inactive periods. |
| `AcademicPeriodTransition` | `organizationId` | Exact tenant equality for reads and writes. | Verify transfer/source/destination references remain organization-local and transitions are atomic. |
| `ArrearPaymentLink` | `organizationId` | Exact tenant equality for reads and writes. | Verify obligation and receipt ownership; test replay and cross-organization receipt links. |
| `PenaltySettlementEvent` | `organizationId` | Exact tenant equality for reads and writes. | Verify penalty and receipt parent ownership; ensure event writes are coupled to the financial transaction. |
| `DigitalReceiptDelivery` | `organizationId` | Exact tenant equality for reads and writes. | Verify outbox selection is tenant-safe; global queue discovery may read only minimal metadata then reload in tenant context. |
| `TransactionEmailPreference` | `organizationId` | Exact tenant equality for reads and writes. | Verify preference changes are limited to the authenticated tenant user and do not permit organization selector spoofing. |
| `MobileWebHandoff` | Nullable `organizationId` plus `principalType` | Officer tickets require exact organization scope; global tickets require `principalType = 'global'` with `organizationId IS NULL` and a separate verified Global Admin capability. | No ordinary Organization relation exists. Bind exact source session, principal, destination, ticket status and one-use consumption in the matching tenant/global transaction. A tenant-only blanket policy would break or overexpose the global branch. |

## 3. Purpose-bound, root and platform-control models (11)

| Prisma model | Selector / authority | Candidate policy intent | Release gate |
|---|---|---|---|
| `Organization` | Exact organization primary key for tenant context; separately authenticated platform authority for cross-organization administration. | Tenant principal sees only the selected organization. Global workflows must resolve and lock one exact organization at a time; no blanket global list access. | Define the independent global-principal context and prove organization lifecycle locking. |
| `VerificationToken` | Exact `identifier`, token purpose and challenge lifecycle. | No broad token enumeration. Permit only narrow challenge lookup/consume flows and the minimum required issuance/cleanup operations. | Inventory every auth/reset/verification caller, expiry and consume-once semantics. |
| `AuthThrottle` | Exact server-generated throttle key (identity, network and operation phase). | Permit only keyed reads/upserts for the caller's calculated throttle key; never grant broad account/throttle enumeration. | Verify key construction, normalization, retention and cross-network identity limits. |
| `PublicOrganizationRegistration` | Exact registration ID, normalized admin email, subdomain and one-use verification state. | Pre-tenant onboarding capability only; no general tenant or public listing policy. | Test email/subdomain enumeration, duplicate registration, OTP replay, expiry and concurrent confirmation. |
| `GlobalSuperAdmin` | Database-backed active Global Admin ID, email and session generation. | Global-principal-only authentication and management; ordinary tenant context grants no access. | Prove session/version, disabled/revoked and bootstrap-admin paths in the same transaction. |
| `GlobalAdminAudit` | Verified global actor; separate scoped audit-reader capability. | Runtime writer inserts authenticated events; audit reader receives only approved scoped reads. Ordinary runtime has no UPDATE/DELETE/TRUNCATE. | Existing append-only triggers do not defeat table owner/superuser control. Verify actual owner/grants and an independent archive before claiming immutable archival. |
| `GlobalAdminBootstrapRevocation` | Exact normalized bootstrap email plus active database-backed revoking Global Admin. | Exact-email read for authentication decision; actor-bound INSERT for revocation marker; no ordinary UPDATE/DELETE/TRUNCATE. | Verify trigger/owner/grant boundary, advisory-lock ordering and race tests with concurrent bootstrap authentication. |
| `GlobalMobileSession` | Exact session ID, Global Admin ID, normalized email, session generation, revocation and expiry. | Global-principal-only session reads/updates; no tenant-GUC-based access. | Test revoked, stale generation, changed email, expired session and concurrent revoke/redeem. |
| `MaintenancePolicy` | Exact `scopeKey` and a server-authenticated maintenance controller. | Read only the selected scope; writes require explicit maintenance capability and version check. | Define scope semantics, authorized operators, expected worker access and audit atomicity. |
| `MaintenanceNotice` | Exact `scopeKey`, notice ID and maintenance publisher; public display is limited to active published notices. | Separate publisher reads/writes from public active-notice projection; draft/future/expired notices must not leak. | Test state transitions, scope isolation, time windows and optimistic version checks. |
| `MaintenanceAudit` | Exact `scopeKey` and authenticated maintenance actor. | Insert-only intent for maintenance events, with scope-limited reader access. | Do not assume append-only protection from model shape; verify DB trigger/grant behavior and privileged-owner threat boundary. |

## 4. Cross-cutting constraints before policy generation

1. **Trusted context:** Resolve how PostgreSQL distinguishes an authenticated tenant capability from a caller-forgeable custom GUC. A GUC-only design is defense against query omissions, not a boundary against arbitrary SQL under a compromised shared runtime role.
2. **Runtime role:** Inspect the real runtime role and effective memberships read-only. It must not own protected tables, bypass RLS, assume a migration/owner role, alter policies or grant itself privileges. Migrations and runtime use separate identities.
3. **Foreign-key ownership:** The matrix names required ownership checks but does not assert unverified FK coverage. Inspect relation fields, physical FK constraints, implicit many-to-many join tables and raw-SQL-only relationships. Add composite tenant FKs where required.
4. **Call-site inventory:** Enumerate API routes, Server Actions, mobile endpoints, callbacks, cron/worker, backup/restore and maintenance reads/writes for each model. The per-model list above is not a complete per-query authorization census.
5. **Synthetic verification:** Use at least two synthetic organizations and the exact intended restricted, non-owner, non-superuser, `NOBYPASSRLS` runtime principal. Cover missing/forged/wrong context, SELECT/INSERT/UPDATE/DELETE/upsert/nested writes, raw SQL, connection reuse, rollback, jobs, global/public/maintenance capabilities and concurrent revocation.
6. **Release isolation:** Rehearse empty-database and sanitized-snapshot migrations first. No Production RLS migration or role/grant change may be combined with ordinary feature deployment.

## 5. Deliberately unresolved

This matrix does not yet prove every model's actual relationship graph, every raw SQL caller, every implicit join table, or the Production database's effective role/privilege posture. It does not generate RLS DDL. Those are required review items, not assumed-safe omissions. Keep Production RLS disabled until the trusted-context design, full route/action/job inventory, least-privilege grants and restricted-role tests are complete.

## 6. Prisma relation-array and hidden join-table inventory

The current Prisma schema contains 34 relation-array navigation fields. Each has an opposite scalar relation field on its target model; the schema scan found **zero implicit many-to-many array-to-array relation pairs**. Therefore this snapshot does not describe any Prisma-generated implicit many-to-many join tables that would need a separate per-join-table policy in addition to the model matrix.

A source regression now pins the 34 relation-array count, requires an explicit opposite field, and fails if a future schema change adds an implicit many-to-many pair without a reviewed physical join-table policy.

This is only a Prisma-schema conclusion. It does not prove that the deployed database has no legacy, manually created, raw-SQL-managed, migration-only or otherwise unmodeled join tables. A read-only physical catalog inventory remains a required separate release gate; no Production database was accessed for this pass.

## 7. Composite tenant foreign-key inventory

The current Prisma schema declares eight relations from one organization-keyed model to another organization-keyed parent using an explicit composite FK that includes `organizationId` on both sides:

| Child model | Parent model | Local FK fields | Parent referenced key |
|---|---|---|---|
| `Enrollment` | `Student` | `organizationId, studentId` | `organizationId, id` |
| `Collection` | `Student` | `organizationId, studentId` | `organizationId, id` |
| `ExpenseItem` | `Audit` | `organizationId, auditId` | `organizationId, auditId` |
| `OfficerPagePresence` | `TenantUser` | `organizationId, tenantUserId` | `organizationId, id` |
| `MobileSession` | `TenantUser` | `organizationId, tenantUserId` | `organizationId, id` |
| `ArrearPaymentLink` | `Collection` | `organizationId, receiptId` | `organizationId, id` |
| `PenaltySettlementEvent` | `Penalty` | `organizationId, penaltyRecordId` | `organizationId, id` |
| `PenaltySettlementEvent` | `Collection` | `organizationId, receiptId` | `organizationId, id` |

The corresponding checked-in migration is `prisma/migrations/20261223000100_tenant_composite_foreign_keys/migration.sql`. Its source performs organization-mismatch preflight queries before dropping the previous single-column constraints and adding the eight composite constraints listed above. A source regression now checks those exact old/new constraint names and key columns plus the preflight-before-DDL order. This is migration-file parity evidence only; the deployed database catalog still requires separate read-only verification.

A source regression now requires the exact local/parent organization key and verifies that the parent declares the matching composite unique selector. The eight-relation count is pinned so new or removed organization-owned parent relationships trigger a deliberate policy/ownership review.

This proves only the current Prisma schema declaration. It does not confirm that every historical SQL migration created the physical FK correctly, that Production constraints have not drifted, or that raw SQL bypasses the relation. A read-only migration/catalog comparison is still required before RLS rollout.
## 8. Backup organization registry worker capability

The scheduled encrypted backup trigger authenticates its fixed CRON_SECRET before requesting a minimal organization registry projection. The current source uses listOrganizationsForBackupWorker(), which opens a dedicated transaction, sets the fixed backup-organization-registry worker marker, and starts the transaction in read-only mode. Its exposed callback type contains only $queryRawUnsafe and Organization.findMany; the shipped lookup selects only Organization.id and Organization.subdomain, ordered by ID. Each organization is then reloaded and exported in its own ordinary organization-context transaction. Provider upload and delivery work remain outside the tenant database transaction.

The transaction-local marker is not a cryptographic identity and is not sufficient by itself against arbitrary SQL running under shared credentials. Before production RLS, define a dedicated backup worker DB role with explicit read-only access to only the required organization registry columns, no tenant business-table enumeration privileges, and no policy bypass/ownership capability. Verify the real runtime role and effective grants using read-only catalog inspection; do not infer deployed role posture from this source helper. Backup key, Blob access and retention remain separate provider-side controls and are not modified by this source change.

## 2027-01-01 — Live Neon runtime-role posture verification

Read-only catalog inspection of the active Neon default branch (`neondb`) confirmed:

- 39 public tables; **0 tables with RLS enabled**; **0 public RLS policies**.
- The login role `clear_runtime` exists and is neither superuser nor BYPASSRLS, and cannot create databases or roles.
- Effective role-grant inspection reports SELECT on 38 public tables and INSERT/UPDATE/DELETE on 38 public tables.
- A read-only query executed as `clear_runtime` confirmed access to representative organization, student, audit and collection tables.
- The latest applied Prisma migration recorded in the database is `20261223000100_tenant_composite_foreign_keys`.

This confirms that tenant isolation still depends on application authorization and transaction-bound query discipline. The runtime role is not a superuser, but its broad table grants are not a least-privilege RLS rollout. No policy, grant, role, migration, row data, or Production configuration was changed. The RLS trust model must be completed before enabling policies: a caller able to execute arbitrary SQL as the shared runtime role can set a custom GUC, so GUC-only policies are not a defense against a compromised SQL execution path.
