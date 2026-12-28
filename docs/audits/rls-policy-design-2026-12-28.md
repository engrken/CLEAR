# CLEAR PostgreSQL row-level security design

**Status:** design and disposable-PostgreSQL verification only. Production RLS is not enabled by this document or by the current feature PRs.

## 1. Security boundary

The application must use a non-owner runtime role with `NOSUPERUSER`, `NOBYPASSRLS`, no schema/object ownership, no migration privileges and only the table/column grants required by request paths. A separate migration owner performs reviewed DDL. Transaction-local GUCs are context inputs, not credentials: any application role that can issue arbitrary SQL may set a custom GUC, so policies must be combined with authenticated server-side principal validation and restricted privileges.

Every tenant query and mutation must use the exact Prisma transaction that installed and verified its context. Never install context on one connection and query through the root Prisma client. Transaction-local context must be the first statement in the unit of work, or an explicitly documented existing row-lock protocol must be preserved and the context set before any tenant-owned data access.

## 2. Context registry and intended policy scope

| Context | Intended scope | Policy intent |
|---|---|---|
| `app.current_organization_id` | One authenticated Organization | Direct-tenant reads/writes require `organizationId = current_setting(...)` in both `USING` and `WITH CHECK`. |
| `app.current_school_id` | One authenticated School | Use only for legacy school-owned tables while their key/relationship map is reconciled. Do not silently equate School and Organization IDs. |
| `app.current_global_admin_id` | One revalidated Global Super Admin | Explicit platform control-plane policies only; never grants tenant access by itself. |
| `app.current_global_admin_otp_email` | One normalized, unauthenticated OTP email | Permit only exact-email GlobalSuperAdmin eligibility/OTP-token/throttle operations. No general account listing or control-plane reads. |
| `app.current_global_admin_identity_emails` | Bounded normalized candidate-email set | Read-only GlobalSuperAdmin email collision/registry lookup. Caller may read only matching email values; no account fields or mutations. |
| `app.current_public_organization_registration_id` | One pre-tenant registration | One registration row and its one-time verified-provisioning claim; not an Organization tenant scope. |
| `app.current_public_organization_registration_email` | One normalized public-registration email | Exact-email issuance/cooldown/send-count access; never enumerate registrations. |
| `app.current_public_organization_registration_challenge_id` | One registration challenge | Exact challenge attempt/claim operations only. |
| `app.current_organization_group` plus parent/child/write-intent settings | One narrowly scoped parent-to-child provisioning operation | Permit only the preselected parent and exact generated child ID under a purpose-bound intent; never expose sibling organizations. |
| `app.current_worker_scope` | One fixed worker capability | Narrow queue-metadata discovery only. Each tenant follow-up operation re-enters an organization transaction. |

The Global Mobile callback now keeps the verified global principal, exact GlobalMobileSession and organization lock alive while the tenant read executes. The callback is the only supported cross-tenant read boundary; the former helper that returned an Organization after the authorization transaction closed has been removed.

## 3. Model policy groups

The static ownership inventory currently identifies 38 models: 28 direct `organizationId` models and 10 global, authentication, control-plane or mixed-scope models. That inventory is a candidate map, not a substitute for checking each relation and raw query.

- Direct organization-owned models should receive organization-key policies only after their composite foreign keys and all parent/child paths are reconciled.
- `Organization`, `GlobalSuperAdmin`, `GlobalAdminAudit`, `GlobalMobileSession`, `VerificationToken`, `AuthThrottle`, `MaintenancePolicy`, `MaintenanceNotice`, `MaintenanceAudit` and `PublicOrganizationRegistration` need explicit control-plane or purpose-bound policies. Do not blanket-scope them to the ordinary tenant GUC.
- `MobileWebHandoff.organizationId` is nullable and the record stores polymorphic principal/session IDs. Do not apply a generic tenant policy until tenant-user and Global Admin handoffs are distinguished and the source session/organization is proven in the same transaction.
- String `scopeKey` fields require a closed, server-owned scope registry. A user-supplied scope string must never select a global policy.
- Raw SQL, views, materialized views, functions, SECURITY DEFINER routines, sequences and background workers need separate ownership/privilege review. RLS on base tables does not automatically prove that every privileged view/function path is safe.
- `GlobalAdminAudit` remains append-only at the application boundary: UPDATE, DELETE and TRUNCATE triggers are covered by synthetic CI. A database owner/superuser can still disable the triggers; this is not a cryptographic or external immutable archive.

## 4. Required policy shape

For each direct tenant table, the approved policy should use both visibility and write checks. The exact table/parent relation must be named, and nullable/global exceptions must be explicit. Avoid policies that treat an unset GUC as a wildcard. Missing context must return no tenant rows and reject tenant writes.

Use table-specific policies for relation-dependent models. For a child record, validate that the child organization, parent organization, and any polymorphic ID all agree; a direct `organizationId` predicate does not prove that related IDs belong to the same tenant. Prefer composite foreign keys where data relationships are stable and can be represented declaratively.

## 5. Disposable PostgreSQL test matrix

The CI harness now creates a synthetic runtime role with no login, superuser, BYPASSRLS, database/role creation, replication, role inheritance or membership privileges. Queries are run after `SET LOCAL ROLE` against FORCE-RLS probe tables. Existing coverage checks organization A/B, missing context, allowed and denied writes, rollback, pooled-backend reuse, public-registration ID/email/challenge, global-admin context, organization-group provisioning and read-only worker paths.

The new integrated work adds:
- exact-email Global Admin OTP context: only the selected address is visible/updatable; changing the email key or reading without context fails;
- bounded Global Admin identity-registry context: only normalized, de-duplicated candidate emails are visible; the role has SELECT only and the GUC clears after commit;
- explicit synthetic runtime-role flag checks, including `rolsuper=false`, `rolbypassrls=false`, `rolinherit=false` and no memberships.

The combined test still must pass on the latest integrated PR head. It does not certify production role ownership/grants or cover every model.

## 6. Promotion gates — still open

1. Finish per-model owner/relation/raw-SQL mapping and reconcile all 38 models against API routes, Server Actions, mobile routes, cron, callbacks and maintenance code.
2. Extend the read-only catalog audit to views/materialized views, view security mode, routines/SECURITY DEFINER owner/search path, EXECUTE grants, database/schema CREATE/USAGE, default privileges, transitive role membership and non-public schemas.
3. Verify the actual Vercel Production runtime database principal and prove it is not an owner, superuser or BYPASSRLS role. Do this only with an owner-authorized read-only credential and approved operating window.
4. Test the exact Production-equivalent runtime role against two synthetic organizations on disposable PostgreSQL: no context, valid context, mismatched parent, nested relation mismatch, raw SQL, write checks, rollback, pool reuse and global exceptions.
5. Review the migration-owner/runtime-role separation and table/column grants. Protect audit history with a separately owned schema/table and an independently protected archive before claiming resistance to a privileged database compromise.
6. Only then prepare additive, model-by-model policies and a separately reviewed Production migration plan. Do not enable broad RLS or change Production grants as part of this feature PR.

No Neon Production connection, branch/compute, migration, role/grant, environment secret or deployment was used to create this design.


## Verification update — combined OTP and identity-registry probes passed (2026-12-28)

The corrected test role setup avoids dollar-quoted anonymous blocks: the test checks pg_roles, conditionally creates the disposable role, then explicitly alters and verifies all flags. This avoids the earlier Prisma raw-query dollar-quote parsing failure.

The latest main-targeted validation head passed forced-RLS tests for:
- exact Global Admin OTP email visibility/update, cross-email key change rejection and post-commit GUC cleanup;
- bounded candidate-email registry normalization/deduplication, SELECT-only privilege and empty/over-limit rejection;
- all earlier tenant/public-registration/global-admin/group/worker probes.

This remains synthetic test evidence only. The actual Vercel Production principal, its ownership/grants, transitive memberships, views/routines/default privileges and schema privileges have not been checked. Production RLS is not enabled.


## Bootstrap administrator revocation — one-way control

A dedicated GlobalAdminBootstrapRevocation marker stores the normalized bootstrap email, the active database-backed Global Super Admin actor ID/email, a required reason and timestamp. The actor ID has a restrictive foreign key to GlobalSuperAdmin; the application exposes no update, delete or un-revoke action.

All bootstrap authentication and authorization checks serialize on the same transaction advisory lock derived from the normalized email. This protects the absent-row case as well as existing marker reads. OTP eligibility, existing web-session verification and transaction-bound privileged operations fail closed when the marker exists. Reserved-email lookup includes historical marker addresses, including after the configured bootstrap email changes.

RLS intent:
- OTP exact-email context may SELECT only the matching marker email.
- bounded identity-registry context may SELECT only marker rows in its normalized candidate list.
- authenticated Global Admin context may INSERT only where revokedById equals the currently installed global-admin context.
- no ordinary application capability receives UPDATE or DELETE.

Disposable PostgreSQL tests exercise exact-email lookup, candidate-list visibility, matching Global Admin actor inserts, mismatched actor rejection and no-context invisibility under FORCE RLS.

Deployment order: apply the additive migration before deploying the application code. Keep BOOTSTRAP_SUPER_ADMIN_ENABLED at its current setting until a separate active database-backed administrator has signed in and verified the management page. Then an active database-backed administrator may use the explicit typed confirmation action. The application action does not mutate Vercel environment variables. Production revocation is gated on owner confirmation of replacement access and an approved release window; no Production action is part of this feature PR.


## Bootstrap revocation marker privilege refinement (2026-12-28)

The bootstrap marker read helper uses the transaction advisory lock to serialize the absent-row case, followed by a normal exact-email SELECT. It deliberately does not use SELECT FOR KEY SHARE, because that locking clause would require UPDATE privilege and undermine the intended read-only OTP capability. The append-only insert path remains available only through the authenticated Global Admin context; UPDATE, DELETE and TRUNCATE are not granted and are rejected by triggers.

The disposable CI test also exercises the actual Prisma model: the canonical helper returns false before the synthetic marker is created and true afterward. A separate FORCE-RLS probe verifies OTP exact-email visibility, candidate registry visibility, actor-GUC-bound INSERT and no-context invisibility.


## Bootstrap revocation RLS implementation validation — 2026-12-28

The bootstrap revocation context passed the combined feature-branch forced-RLS CI suite at 2b7918766faf5aa76fd24fce125c7afabf6d4e59:
- exact OTP-email read sees only that bootstrap email's marker;
- bounded identity-registry read sees only marker rows in its normalized candidate list;
- authenticated Global Admin context can insert only when the row revoker ID equals the installed global-admin context;
- a mismatched actor insert is rejected;
- an unscoped read sees no markers;
- the canonical helper returns false before and true after insertion on the same isolated database;
- append-only triggers reject marker UPDATE, DELETE and TRUNCATE.

The canonical helper obtains pg_advisory_xact_lock(hashtextextended(...)) and then performs an exact-email SELECT. It intentionally avoids SELECT FOR KEY SHARE because that lock clause requires UPDATE privilege and would violate the intended read-only lookup capability. Prisma receives a boolean result from the advisory lock query, avoiding PostgreSQL void-type decoding.

This is disposable CI only; Production RLS remains disabled. The actual Vercel runtime role, object grants, relation coverage and privileged-owner boundary remain separate gates.
