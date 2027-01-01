## 2026-12-31 — CLEAR security PR chain restacked in dependency order

- Restacked PR #231 onto the latest cross-tenant regression parent using a two-parent merge commit `c58a41ada6bd5b4f31ccf43a418f7ceed1fa5106`. Its parents preserve the prior RLS branch head `d47e3bb3287a857396a48b66a68e6f05200feb9a` and incorporate the advanced cross-tenant parent `cdcae4c390affa8c40f6da05fd79587d9ea993a4`.
- Restacked PR #232 onto the corrected #231 head with merge commit `48764316b39d7e5cdde159fb41afecbccb0f7bc7`; all 13 receipt/void patch files applied to the RLS tree without an unresolved hunk.
- Restacked PR #233 onto the corrected #232 head with merge commit `a5578fb32a5b18d6855063737bc670d144840b08`; all 13 handoff patch files applied to the receipt/void tree without an unresolved hunk.
- Final GitHub metadata: #231, #232 and #233 are all still Draft and all report `mergeable=true`. The dependency compares are #231 ahead 95 / behind 0, #232 ahead 37 / behind 0, and #233 ahead 40 / behind 0.
- No PR was merged, marked ready, retargeted or closed. No database/Neon operation, migration, environment/secret change, Vercel deployment or paid resource was used. Runtime validation remains deferred.


## 2026-12-31 — RLS matrix regression scopes model rows to the two classification tables

- Tightened the model-row parser to read only Sections 2 and 3 of the RLS matrix (28 direct-tenant models and 11 purpose-bound/root models), rather than scanning every table in the document.
- This prevents the later composite-FK evidence table from duplicating model rows and ensures the exact 39-model comparison measures only the authoritative classification tables.
- Validation remains deferred; the corrected source regression has not been executed.

## 2026-12-31 — CLEAR release validation explicitly runs security source suite

- Confirmed the general acceptance runner auto-discovers only `tests/*.test.mjs`; it does not discover source guards placed under `scripts/ci/`.
- Added a dedicated `npm run test:security` step to `.github/workflows/clear-github-release-checks.yml` before the standalone acceptance runner. This makes the schema-to-RLS inventory, relation-array, composite-tenant-FK and migration-parity guards part of the deferred GitHub release validation.
- The workflow edit is committed with `[skip ci]`; no Actions run was triggered. Testing remains deferred until the source work and dependent PR restack are complete.

## 2026-12-31 — CLEAR security PR chain requires ordered restack from parent

Latest GitHub compare/PR metadata after the RLS matrix commits shows the full dependency chain needs reconciliation before merge:

- PR #231 (`security/clear-rls-audit-ops-design-20261228`) is 89 commits ahead and 2 commits behind its cross-tenant regression parent. GitHub reports `mergeable_state=dirty`; overlapping files include `lib/tenant-context.ts`, `lib/tenant-context-core.ts`, `package.json`, security tests, authorization/RLS docs and `DEV_LOG.md`.
- PR #232 (`security/clear-receipt-delivery-void-locks-20261230`) is 35 commits ahead and 21 commits behind the latest #231 head. GitHub reports `mergeable_state=dirty`; overlap includes tenant-context helpers, financial tests, receipt actions and docs.
- PR #233 (`security/clear-handoff-current-stack-20261231`) is 38 commits ahead and 0 behind its currently recorded #232 base, but that base is the older #232 head and does not include the latest #231 changes.

Do not merge or independently retarget these PRs. Restack in order from the cross-tenant parent through #231, #232, then #233, resolving shared helper/test/doc changes together and preserving all security behavior. No force update, Git ref rewrite, merge, test/Actions run, deployment, database access or migration was performed.

## 2026-12-31 — CLEAR composite tenant FK migration parity guard

- Compared the eight composite tenant relations in Prisma schema with `prisma/migrations/20261223000100_tenant_composite_foreign_keys/migration.sql`.
- Added a regression that asserts the migration runs cross-organization mismatch preflight queries before replacing legacy single-column foreign keys, then installs each exact composite local/reference key and commits.
- Added the migration filename and its source-verification boundary to the RLS matrix. No live catalog, Production DB, Neon, migration execution or grants were accessed or changed; deployed physical constraint parity remains pending.
- No tests/build/Actions, deployment or merge was performed.

## 2026-12-31 — CLEAR composite tenant foreign-key ownership guard

- Audited the current Prisma `@relation(fields:, references:)` declarations on direct-organization models. Eight cross-model tenant-owned relations carry `organizationId` on both the child FK and parent referenced key.
- Added a schema regression that verifies those eight relations retain the organization discriminator and that each parent declares the exact referenced composite unique key.
- Documented the eight relationships in the RLS matrix. This is not proof of Production physical FK state; migration/catalog parity and raw-SQL review remain required.
- No tests/build/Actions, database/Neon operation, migration, role/grant change, secret access, deployment or merge was performed.

## 2026-12-31 — CLEAR Prisma relation-array inventory guards hidden join tables

- Extended the schema-to-RLS guard to enumerate all current Prisma relation-array navigation fields and require their opposite scalar relation declaration.
- The current schema snapshot has 34 relation-array fields and no implicit many-to-many array-to-array pairs. The regression now fails if a future Prisma schema change introduces a hidden implicit join table without a separate policy review.
- Documented the finding and its boundary in the table-level RLS policy matrix. This does not rule out legacy/manual/migration-only physical join tables; a read-only database catalog inventory remains outstanding and was not performed.
- No tests/build/Actions, database/Neon operation, migration, role/grant change, secret access, deployment or merge was performed.

## 2026-12-31 — CLEAR downstream security PR restack required

- After advancing PR #231 with the RLS inventory/matrix commits, compared its current branch against dependent PR #232. The comparison reports #232 as 35 commits ahead and 9 commits behind the current #231 branch, with overlapping changes to the tenant-context helpers, RLS design, authorization inventory, incident runbook, DEV_LOG and security tests. GitHub currently reports PR #232 as `mergeable_state=dirty`.
- PR #233 is still based on #232's existing head and therefore does not yet contain the latest RLS matrix work from #231.
- Do not merge #232 or #233 until the dependent branch is safely restacked and overlapping files are reconciled. No force update, PR retargeting, merge, deployment or validation workflow was attempted.

## 2026-12-31 — CLEAR table-level RLS matrix and relation inventory correction

- Added `docs/tenant-rls-policy-matrix-2026-12-31.md` with individual classifications for all 39 current Prisma models, candidate tenant/capability selectors, SELECT/USING and write/WITH CHECK intent, special ownership cases, and pre-release verification gates.
- Corrected the rollout design's relation inventory: the schema has three direct-`organizationId` models without a conventional `Organization` relation (`PaymentRequest`, `OfficerPagePresence`, `MobileWebHandoff`). `MobileSession` does have an `Organization` relation and a composite `TenantUser` relation.
- Updated the RLS inventory regression to assert the three relationless models and explicitly protect both `MobileSession` relations, preventing this documentation error from recurring silently.
- No test, build, workflow, database/Neon operation, migration, role/grant change, secret access, deployment or merge was performed. The matrix remains a design artifact and Production RLS remains unconfigured.

## 2026-12-31 — CLEAR RLS model inventory now fails closed on schema drift

- Added `scripts/ci/tenant-db-rls-model-inventory.test.mjs` to compare Prisma model declarations directly with the checked-in RLS design's direct-`organizationId` and purpose-bound/global classifications.
- The guard asserts the current snapshot of 39 models, 28 direct-tenant-key models and 11 purpose-bound/non-direct models; every model must appear exactly once. It separately distinguishes the three relationless organization-keyed models from MobileSession, which has direct Organization and composite TenantUser relations.
- Wired the regression into `npm run test:security`, so the existing build/security test path will detect unreviewed schema additions/removals or model reclassification.
- This is a source inventory guard only. It does not produce RLS policies or verify Production catalog/grant state. No test/build/Actions, database operation, migration, secret access, deployment or merge was performed.

## 2026-12-31 — Global handoff disabled-gate ordering

- Moved the Global Admin rollout-flag check ahead of source-session authentication and JSON parsing, matching the officer route's fail-closed ordering.
- When handoff is disabled, the endpoint now returns unavailable without performing the Global Admin database/principal lookup or parsing the body.
- Added a source regression that asserts the rollout gate precedes both authentication and body parsing. No tests or deployments were run.

## 2026-12-31 — MobileWebHandoff issuance request bodies bounded

- Added a shared 4 KiB maximum JSON body size for officer and Global Admin browser-handoff issuance endpoints, instead of inheriting the mobile API parser's general 64 KiB default.
- Both endpoints now pass the same constant to the streaming UTF-8 body reader. Destination allowlists, principal verification, transaction locks, per-session issuance throttling, ticket consumption and no-store API responses are unchanged.
- Added a source regression requiring both handlers to use the shared limit.
- No tests, builds, Actions, database operations, migrations, environment changes, mobile release, or deployment were performed.

# CLEAR development log

## 2026-12-29 — Global Admin audit archive and role-separation design

- Reconfirmed that the existing append-only trigger migration protects against ordinary UPDATE/DELETE/TRUNCATE paths, not a privileged table/schema owner or superuser.
- Added `docs/global-admin-audit-archive-design-2026-12-29.md` specifying separate migration/runtime/audit-reader/archive identities, least-privilege grants, canonical hash-chained export batches, external checkpoints, delivery verification, alerting, and restore reconciliation.
- No archive provider or independent destination was assumed. A second table/schema or application-writable bucket is not an independent archive; if no existing $0 destination meets the requirements, the control remains explicitly unavailable.
- No Production database inspection, role/grant change, migration, secret access, workflow, test, build, merge or deployment was performed.

## 2026-12-29 — Public remittance transaction review

- Confirmed that public online-remittance student resolution is performed with `tx.student.findFirst` inside the same organization-context financial transaction as duplicate-reference checks, proof creation and audit logging.
- Removed the unused root-Prisma `resolveStudentDbId` helper to prevent accidental use outside the scoped transaction.
- Added a source-contract test for this boundary and documented the review in the authorization inventory. Tests were intentionally not run yet.
- No Production database, Neon migration, workflow, build, secret, or deployment action was performed.


## 2026-12-29 — Server Action authorization and Global Admin continuity

- Reviewed cashier remittance, collection-credit preview, and student roster Server Actions. Their reviewed database writes use financial/organization transaction wrappers and callback transaction clients; the full 26-action inventory remains open.
- Added `lockGlobalAdminRoster`, a transaction-scoped Postgres advisory lock shared by bootstrap revocation and Global Admin status changes.
- `updateGlobalAdminStatus` now refuses to disable/revoke the last active database-backed Global Super Admin while holding the roster lock. This closes the concurrent two-admin-status write-skew path as well as the single-last-admin case.
- Added a source-contract regression to `scripts/ci/bootstrap-admin-policy.test.mjs`, already included by `test:security`. Tests have not been run.
- Updated the authorization inventory. No Production database, migration, grant, Vercel environment, workflow, build or deployment action was performed.


## 2026-12-29 — Collection preview authority revalidation

- Changed `getStudentPaymentCredits` to use `withFinancialTransaction` and an officer-derived `tab-payment` authority instead of organization-only context.
- The student and collection receipt preview queries now run only after the financial transaction helper locks/revalidates the organization and current tenant/global officer permissions.
- Added a source-contract regression to the existing `scripts/ci/tenant-database-audit.test.mjs` suite (included in `test:security`). No tests were run.
- Updated the API/Server Action authorization inventory. No database, migration, workflow, build, or deployment action was performed.


## 2026-12-29 — Runtime-region and authorization inventory reconciliation

- Confirmed CLEAR source dependencies remain on Next.js 16.5.3 and matching eslint-config-next 16.5.3; the Global Mobile Global Admin OTP route retains its streamed 2 KiB body cap. No dependency or source duplication was introduced.
- Reconciled the Vercel project metadata with checked-in vercel.json: dashboard metadata reports project default region iad1, but the repository top-level regions: ["sin1"] overrides it for matching functions. Recorded the override and the need to verify the actual region from a READY deployment. No project setting or deployment was changed.
- Reconciled the PR #231 source tree: the authorization manifest still contains 73 API Route Handler files and 26 dedicated Server Action modules. PR #230 tenant regression source covers the selected Global Mobile read subset; the wider method-by-method route/action inventory remains open.
- Bootstrap revocation and append-only audit triggers are present in the dependent source stack; the replacement database-backed Global Admin, production migration, external immutable archive and production RLS remain release gates. No live bootstrap switch, role/grant, archive destination or secret was modified.
- No tests, lint, type-check, build, GitHub Actions, CircleCI, Neon, EAS, deployment or production database operation was performed.


## 2026-12-29 — Mobile principal transaction follow-through

- Added the organization principal transaction wrapper for standalone read/write callbacks.
- Mobile officer pagination/cursor lookup now holds the current `tab-users` permission through the same transaction as the read.
- Mobile officer status and full create/edit now perform Global Admin reserved-email collision checks inside the write transaction using the narrowly scoped identity-registry capability; no separate preflight lookup remains.
- Mobile payments preflight now revalidates `tab-payment` inside a financial transaction before resolving student, fee/package and idempotency date. The write core independently revalidates before posting.
- Updated existing source-contract tests; tests were not run.
- No CLEAR Neon/Production database, migration, grants, build, workflow or deployment was used.


## 2026-12-29 — CLEAR documentation and workflow-contract reconciliation

- Updated scripts/ci/workflow-security-contract.test.mjs to require zero contents: write workflows and to assert manual typed confirmation, read-only permissions, no checkout credential persistence, and no self-pushing lockfile behavior for the security validator. The test has not been run.
- Reconciled the old 38-model main baseline against the current draft stack's 39-model count (28 direct tenant / 11 control-plane-auth models) by adding an explicit feature-stack note; did not rewrite the historical baseline.
- Corrected the Global Admin audit runbook: append-only triggers and bootstrap-revocation source are Draft-only, Production RLS and role separation are not deployed, and no independent immutable archive or restore drill is complete.
- Updated the GitHub Actions review to record the current 20-workflow source posture and zero-write policy. No workflows, tests, builds, database operations, deployments or external provider actions were run.

## 2026-12-29 — Backup and digital-receipt worker authorization review

- Reviewed scheduled backup, digital-receipt cron, authenticated manual backup and manual restore paths on the current security branch.
- Scheduled backup now compares the exact Bearer header with timingSafeEqual (after a byte-length check) and explicitly declares the Node.js runtime and dynamic route behavior. The cron secret authorizes worker invocation and tenant enumeration; each tenant's backup records and audit write remain inside withOrganizationContextTransaction using the callback transaction client.
- Digital-receipt cron already uses constant-time bearer comparison and a fixed dispatch limit. Its dispatcher uses a minimal purpose-specific queue context for candidate metadata, then re-loads and claims each candidate inside its own organization context before tenant rows or message content are read.
- Manual backup authenticates an active organization administrator or Global Super Admin and exports tenant data plus its audit record inside withFinancialContextTransaction. Manual restore requires exact same-origin, streams the multipart body under a 12 MiB plus bounded overhead cap, verifies the AES-GCM envelope before writes, checks every imported tenant row/foreign reference, and merges through the authorized financial transaction.
- Added source-contract assertions for the worker/backup paths to scripts/ci/tenant-database-audit.test.mjs, which is already part of npm run test:security. These tests were not run.
- RLS/role limitation remains: withOrganizationContextTransaction installs a transaction-local GUC but does not authenticate a worker principal. The cron secret is not a restricted database role. A dedicated backup/restore worker authority, production role/grant separation, table policies, trusted context issuer, and external immutable backup verification remain open release gates. No Production database, backup, blob, secret, workflow, test, build or deployment was touched.


## 2026-12-30 — CLEAR read-only database audit expansion

- Expanded the guarded catalog collector to include views/materialized views and relation options, effective/transitive role membership, schema and current-database privileges, routines (owner, SECURITY DEFINER, routine settings/search-path and EXECUTE privilege), and default ACL entries.
- Kept every catalog query as a fixed SELECT; the CLI still requires explicit read-only confirmation and sets transaction read-only before collecting catalog metadata.
- Added source-contract tests for the new query families and collector output shape. Tests were not executed.
- Clarified that transaction-local organization GUCs are not authenticated tenant identity and can be forged by a caller with arbitrary SQL under the shared runtime role. GUC-only RLS is defense-in-depth against omitted predicates, not a containment boundary for a compromised shared credential.
- No Neon connection, live database query, migration, role/grant change, environment update, workflow or deployment was performed.


- Follow-up source review added summary coverage for table/view/materialized-view counts, effective role membership, schema/database CREATE/TEMP privileges, SECURITY DEFINER routine count and default ACL count. The expanded catalog query suite remains unexecuted pending the consolidated validation window.


## 2026-12-30 — RLS posture summary relation-type correction

- Corrected the read-only posture summary so tenant-keyed views and materialized views remain visible as tenant-keyed relations but are not falsely reported as base tables missing row-level security or table policies. PostgreSQL RLS flags/policies apply to ordinary and partitioned tables; view security/invoker behavior is separately inventoried through relation kind/options.
- Added a source-contract fixture containing tenant-keyed table, view and materialized view and assertions that only the table appears in missing-RLS/missing-policy results.
- No live database query or posture collection was performed. The test was added but not run; Production RLS and runtime-role posture remain unverified.

## 2026-12-30 — mobile cashier transaction parity review

Added a source-contract regression for the native mobile cashier flow. The student/fee/idempotency preflight must use the officer-bound financial transaction and supplied Prisma client; the final shared payment posting must independently revalidate the same live `tab-payment` authority in its own Serializable transaction and recheck the student, fee setup, period, fund and receipt/idempotency constraints before writes. Receipt outbox work stays in the transaction; provider dispatch remains after commit.

This closes a source-coverage gap for the split preflight/final-posting boundary, not a new Production authorization or financial behavior change. No tests, lint, type-check, build, workflow, Neon/Production query, financial posting, secret, database role/grant, migration or deployment was performed. Keep the #231 → #230 → #225 → #224 → #213 stack Draft and preserve dependency order.

## 2026-12-30 — serialize receipt email retry/resend with voiding

Fixed a concrete receipt-delivery race in CLEAR Collections History. Resend previously built its recipient and receipt email payload from an earlier transaction, then only rechecked status in the enqueue transaction. Failed-delivery retry checked receipt validity in a prior transaction and later reset delivery rows without an in-transaction receipt check. A concurrent receipt void could therefore leave an old receipt email eligible for resend/retry.

Resend and retry now take the same organization-scoped advisory lock as receipt voiding, reload/validate the exact receipt while holding that lock, and enqueue/reset the delivery rows inside that same context-bearing transaction. Receipt voiding now acquires base and suffix locks in deterministic order before reading or changing receipt allocations. Provider dispatch remains after commit. A source-contract regression covers lock/read/write ordering; it has not been run.

No payment, receipt, email, Neon/Production database, role/grant, migration, secret, workflow, test/build/lint/type-check, merge or deployment was performed. Keep this source change Draft for later consolidated validation and preserve the #231 → #230 → #225 → #224 → #213 dependency sequence.

### 2026-12-30 follow-up — durable dispatcher/void coordination

Extended receipt serialization to the background digital-receipt dispatcher. The worker now reads opaque candidate metadata, loads the tenant-scoped delivery row, acquires the same base-OR advisory lock used by resend/retry/void, then reloads the job before claiming it. It checks the receipt's live status under that lock before moving the job to `Sending`.

The void transaction, under the same lock, now refuses to change receipt allocations while an official receipt delivery is already in `Sending`. This avoids holding a database transaction open during SMTP and ensures a void cannot pass an active delivery claim unnoticed; when void wins first, the dispatcher sees the voided rows and cancels the pending job. The source contract covers this ordering. Delivery remains at-least-once because provider acceptance and the database `Sent` marker cannot be committed atomically.

No tests, lint, type-check, build, email dispatch, database, role/grant, migration, workflow, merge or deployment was performed. Keep the feature Draft pending the consolidated validation gate.

The manual failed-receipt retry now distinguishes an active SMTP lease from stale `Sending` state. Only Failed/Pending rows or Sending rows whose three-minute lease has expired are eligible; the reset condition also compares the exact previously observed `nextAttemptAt` along with status and attempts. This prevents an operator retry from requeueing a delivery while the worker is actively sending. The void path stays fail-closed while any Sending state is unresolved.

The receipt race regression was extended to require post-commit SMTP dispatch in manual resend/retry and the background worker, plus deterministic sorted acquisition of base/suffix locks in receipt void. This keeps external provider I/O outside short financial/claim transactions and prevents inconsistent lock ordering.


## 2026-12-30 — security-phase continuation checkpoint

A read-only source review of the current Draft dependency stack reconfirmed these implemented boundaries:

- Public `submitOnlineRemittance` resolves the canonical Student row with `tx.student.findFirst` inside the same `withFinancialTransaction` operation that checks the academic period/fee, de-duplicates the payment reference, inserts the pending proof and records the SystemLog. The existing source-contract regression explicitly guards this ordering and rejects a root-Prisma Student lookup.
- The selected-organization Global Mobile dashboard, students, ledger, ledger-page and pending-remittance GET routes use `withGlobalMobileTenantContext` and the supplied transaction client. The helper revalidates the database-backed Global Super Admin, exact bearer session/generation and selected organization; source tests assert read-only handlers and no root-Prisma escape.
- The officer mobile finance-review GET path independently checks the relevant live tab grant and performs its bounded, cursor-based financial reads through `withMobileOfficerContextTransaction`; its source tests require transaction-client queries and prohibit writes.

These are source-level protections within the dependent Draft PR stack, not Production RLS proof. The full 73-route/26-Server-Action plus page-local action, raw-SQL, nested-write, callback and worker scan remains open. MobileWebHandoff remains deliberately disabled pending its separate tenant/global principal contract. The trusted context issuer, restricted runtime-role grants, Production RLS, external immutable audit archive and successful backup/restore rehearsal also remain release gates.

No tests, lint, type-check, build, workflow, CircleCI, Neon/Production database query, backup restore, role/grant or migration, secret/environment update, merge, deployment, payment, receipt or email side effect was performed.


## 2026-12-30 — encrypted backup worker enumeration context

- Replaced the backup cron's root-Prisma Organization scan with `listOrganizationsForBackupWorker`, a fixed-scope transaction that installs `app.current_backup_worker=encrypted-backup-cron-v1` and selects only `Organization.id` and `Organization.subdomain`.
- The helper accepts no caller-supplied tenant or marker and exposes no generic callback; the route invokes it only after constant-time CRON_SECRET validation and BACKUP_ENCRYPTION_KEY validation. Per-organization snapshots and SystemLog writes remain inside their existing `withOrganizationContextTransaction` transactions.
- Added a source regression in the existing `test:security` suite to enforce auth/key ordering, fixed marker use, minimal columns and no root-Prisma access from the cron route.
- This is transaction-context plumbing for a future worker policy, not a trusted PostgreSQL principal or proof of Production RLS. No backup was executed, no Blob object was created, and no restore, database, role/grant, migration, secret, workflow, build, test, deployment or paid-service operation was performed. The isolated backup-restore rehearsal remains open.


## 2026-12-31 — manual encrypted backup audit is fail-closed

- Removed the swallowed `SystemLog.create` failure from the authenticated manual encrypted backup export. The export now returns an encrypted snapshot only after the audit event commits inside the same verified financial/tenant transaction.
- The audit actor is the authenticated session email (the route already rejects sessions without an email); the misleading `System Admin` fallback was removed.
- Added a source regression requiring the audit write to sit inside the snapshot transaction, with no swallowed error, and to complete before the encryption response is prepared.
- This is source-only. No test, database, backup, restore, storage object, workflow, role/grant, migration, deployment, or paid service was used.


## 2026-12-31 — Vercel runtime and backup-key metadata confirmation

- Read-only project metadata reports CLEAR `clearsys` on Node.js `24.x`, matching the web build/runtime target.
- Non-decrypted environment metadata confirms Production entries for `BACKUP_ENCRYPTION_KEY` and `CRON_SECRET`. This proves key presence only; no values were retrieved, and key length/validity, rotation/recovery and successful encryption/decryption were not tested.
- A Production `BLOB_READ_WRITE_TOKEN` entry is present; the metadata does not establish Blob access policy, least-privilege scope, retention or restore success.
- No tests, backup, restore, environment edit, secret retrieval, database access, workflow, build or deployment was performed.


## 2026-12-31 — MobileWebHandoff Production rollout hold restored

- Read-only source comparison confirmed main's current handoff issuer/redeemer still performs root-Prisma mobile-session, tenant-user and ticket reads; the principal-scoped transaction implementation is in Draft PR #220.
- The Vercel Production `MOBILE_WEB_HANDOFF_ENABLED` setting had been `true`. It has now been changed to `false` and read back successfully, matching the documented hold until PR #220 is merged and consolidated validation/security sign-off pass.
- The change applies to future deployments only. The most recent Ready Production deployment still points to main commit `7c4ff46c649bd8dafc3cbc56ea63a39b0c049a61`, which predates PR #220; no deployment was created. The existing deployment may retain the previously captured true value until a separately approved Production release is made.
- No MOBILE_WEB_HANDOFF_SECRET value was retrieved or changed. No database, migration, test, workflow, build or deployment was performed.

## 2026-12-31 — MobileWebHandoff integration into the current security stack (Draft follow-up)

- Reconciled the previously isolated principal-scoped MobileWebHandoff implementation with the current CLEAR security stack through Draft PR #232. This follow-up is stacked on #232, preserving its tenant-context, Global Admin revocation, Global Mobile A/B regression, RLS design, backup-worker scope and receipt serialization changes.
- Officer ticket issuance now resolves the fixed destination-to-tab mapping and checks the exact permission; issue/revoke/create is performed in the same tenant transaction after revalidating and locking the source MobileSession, TenantUser and Organization.
- Global ticket issuance revalidates the exact Global Super Admin principal and locks the exact GlobalMobileSession. Redemption rechecks source principal/session and consumes a ticket exactly once inside the matching officer-tenant or Global Admin transaction.
- The remaining root Prisma lookups are explicitly credential-bootstrap reads (ticket hash to minimal branch metadata and GlobalMobileSession metadata); each candidate is re-read and authorized inside its principal transaction before consumption. These bootstrap SELECTs still need narrowly scoped RLS policies/grants before a Production RLS rollout.
- Added the handoff regression file to the mobile-role suite and GitHub release-check workflow, plus a contract ensuring the mobile officer verifier can reuse the existing tenant transaction. The checks are deliberately not run yet; the standing plan is one consolidated GitHub Actions-only validation after development changes finish. CircleCI is not used.
- Recorded the existing Production feature-flag read-back as `false`, but the Ready deployment may predate it. Keep handoff disabled; no Production deployment, database operation, migration, secret access, environment change or mobile release was part of this source integration.

## 2026-12-31 — MobileWebHandoff issuance throttle and audit

- Added a five-issuance / 60-second budget per exact source mobile session. The query uses the existing `MobileWebHandoff(principalType, principalId, createdAt)` index and runs after the per-session transaction advisory lock, so simultaneous issue requests cannot each observe the same unused budget.
- The throttle executes in the same officer/global-principal transaction that revalidates the source session and writes the ticket; it uses the existing table and requires no schema migration or new database resource.
- Added tenant `SystemLog` events for successful officer issue and redemption, plus append-only `GlobalAdminAudit` events for successful Global Admin issue and redemption. Each audit insert is in the same transaction as the corresponding ticket create/consume operation.
- Audit entries include only the ticket row ID, source session ID and fixed destination. No one-time ticket, mobile bearer, OTP or signing key is written. Audit failure aborts the ticket transaction.
- Added source-contract checks for both principal branches, the advisory-lock ordering, the bounded issue count, and audit-after-consume ordering. These tests remain unexecuted by the deferred consolidated-validation policy.

## 2026-12-31 — MobileWebHandoff post-lock timestamp hardening

- Moved the officer and Global Admin handoff issue timestamp capture inside their respective per-session advisory-lock callbacks. The session expiry check, revocation timestamp and ticket issuance now use a fresh timestamp taken after serialization rather than a value captured before waiting for the lock.
- Added a source regression asserting each branch captures its timestamp after acquiring the corresponding advisory lock and before its expiry predicate.
- This is a narrow source-level consistency hardening; the existing in-transaction session validators still use database-side expiry checks. No test, typecheck, lint, build, GitHub Actions, database access, deployment, secret or environment change was performed.

## 2026-12-31 — MobileWebHandoff bootstrap-read contract

- Added a source regression that checks the two root Prisma bootstrap lookups return only the minimum ticket/session identity metadata needed to select the correct principal transaction.
- The ticket-hash lookup is explicitly non-consuming; ticket status, source officer session, tenant membership, current tab permission, and one-row consumption are revalidated inside the officer transaction. Global session and ticket are revalidated under the global-principal transaction before consumption.
- The test also guards against accidentally adding bearer/token/secret fields to bootstrap projections. Validation remains deferred; this is a source contract, not proof of RLS enforcement.

## 2027-01-01 — Cross-agent handoff: Global Admin migrations and CRON_SECRET verification

**Completed**
- Confirmed CLEAR Production Neon backup snapshot `snap-billowing-feather-b3jeynnf` exists before migration work.
- Applied `20261226000100_global_admin_audit_append_only` followed by `20261228000100_global_admin_bootstrap_revocation` to CLEAR Production. Verified both Prisma ledger entries are finished and checksums match the exact SQL files on main.
- Verified all four append-only triggers are enabled: UPDATE/DELETE and TRUNCATE guards on `GlobalAdminAudit` and `GlobalAdminBootstrapRevocation`. Revocation table remains empty; no admin was revoked.
- Tested all six UPDATE/DELETE/TRUNCATE attempts on a disposable branch; each was rejected with SQLSTATE `55000`. Deleted the disposable branch after verification.
- Confirmed Vercel project `clearsys` has `CRON_SECRET` targeted to **Production**, type **sensitive**. Preview and Development entries also exist. Metadata-only verification; value not decrypted, printed, rotated or changed.
- Reviewed cron routes: backup and digital-receipt handlers both use bearer authorization against `CRON_SECRET`; current `vercel.json` schedules only `/api/cron/backup`. Digital receipts route is not scheduled there; do not add/change cadence without idempotency, frequency and cost review.
- No secret read/rotation, workflow dispatch or deployment occurred.

**Current state**
- Database migrations are applied; application changes are not deployed.
- Latest main commit checked: `3bf9196d337ef805bb7fa8df60a8881da974522d` (PR #234 merge).
- Production RLS remains disabled. Policy matrix/runbook is a design gate; do not enable until runtime roles, tenant-context issuance, bypass boundaries and integration tests pass.
- Append-only triggers are defense-in-depth, not a complete tamper-proof archive. Independent off-database archive/retention and runtime-role privilege review remain open.

**Next agent**
1. Maintain limited Production-only deployment policy; never create/deploy Preview.
2. Recheck main and open PR heads/bases; refresh stacked branches.
3. Continue trusted tenant-context/runtime-role isolation, including moving public online-remittance roster matching inside the same tenant-context transaction.
4. Finish disposable-PostgreSQL RLS tests for ORM, raw SQL, jobs, global admin and worker paths. Keep Production RLS disabled until gates pass.
5. Complete audit archive/tamper-resistance and bootstrap-revocation end-to-end tests.
6. Continue receipt retry/void concurrency work only after refreshing dependency stack against main.
7. Before any release, verify exact main SHA, migration ledger, snapshot and required GitHub Actions; no deployment is authorized by this log entry.

**Secret handling:** `CRON_SECRET` exists in Production as a sensitive variable. Never disclose it in logs, commits, PR descriptions or handoffs. Rotate only if missing/compromised or deliberately approved.


## 2027-01-02 — Cross-agent continuation: CLEAR tenant-remittance and receipt-delivery review

**Completed**
- Rechecked CLEAR main at `3bf9196d337ef805bb7fa8df60a8881da974522d`.
- Re-read `submitOnlineRemittance`, the API authorization inventory and its source-contract tests. The public student roster lookup already uses `tx.student.findFirst` inside the same Serializable `withFinancialTransaction` callback as fee/period checks, duplicate-reference checks, pending-remittance insert and audit write. The prior handoff's wording that this remained pending was stale; no new code change is required for that item.
- Reviewed Draft PR #232's receipt delivery/void coordination. Source includes a shared organization+OR advisory lock, in-transaction reload and validation for resend/retry, active SMTP lease protection, stale-lease compare-and-update fencing, dispatcher lock/re-read before SMTP claim, deterministic base/suffix lock order, and SMTP after the short claim transaction commits.
- Confirmed PR #232 remains Draft and stacked on #231 → #230 → #225 → #224 → #213. Do not merge it independently or bypass that sequence.
- Confirmed Production RLS remains a separate design/restricted-role validation gate; custom GUC context alone is not an unforgeable DB identity.

**Validation and boundaries**
- This was a read-only GitHub source/PR review. No tests, lint, type-check, build, workflow dispatch, database query/migration, role/grant, financial write, secret change, merge, or deployment was performed.
- No Preview or Production deployment was created.

**Next agent**
1. Refresh #213/#224/#225/#230/#231/#232 heads and dependency relationships before editing; reconcile any changed base/head SHA.
2. Finish restricted-runtime-role RLS tests and trusted context/role design. Keep Production RLS disabled.
3. Continue independent Global Admin audit archive/retention and bootstrap-revocation end-to-end work.
4. Validate receipt retry/void changes only in the consolidated validation pass after development updates are complete; preserve at-least-once SMTP semantics in documentation.
5. Recheck and refresh the SAGA/CLEAR handoff PRs before any merge. Production-only release, no Preview.


## 2027-01-02 — Cross-project continuation: CLEAR dependency and transaction checkpoint

**Completed**
- Rechecked CLEAR `main` at `3bf9196d337ef805bb7fa8df60a8881da974522d`.
- Revalidated the public online-remittance student match in the current `main` source and the corresponding regression contract. The canonical Student lookup is inside the same Serializable organization-context financial transaction as period/fee validation, duplicate-reference checks, pending proof creation and audit logging. This is complete on `main`; the earlier “remaining” wording in older handoffs should not be repeated.
- Re-reviewed PR #232's receipt resend/retry/dispatch/void safeguards. The branch contains the shared receipt advisory-lock ordering, in-transaction status reloads, active SMTP lease preservation, stale-lease conditional updates and post-commit SMTP provider call boundary.
- Rechecked GitHub branch comparisons: the #231 RLS/audit branch is 95 commits behind current main; the #232 receipt branch diverges 38 commits ahead / 21 behind its declared base. PR #232 currently reports non-mergeable. Keep the complete #213 → #224 → #225 → #230 → #231 → #232 dependency order; do not force-push, retarget or merge individual children before a deliberate stack refresh.
- Production RLS remains disabled. The custom GUC transaction context alone is not a trusted database identity; actual restricted-runtime grants and negative tests remain release gates.

**Validation and boundaries**
- Read-only GitHub source and commit-graph review only. No code change to the CLEAR application, test execution, type-check, lint, build, workflow dispatch, Neon/Production query, migration, role/grant, financial write, secret, merge or deployment occurred.
- No Preview or Production deployment was created.

**Next agent**
1. Refresh the #213/#224/#225/#230/#231/#232 dependency stack against current main in parent-to-child order. Reconcile changed files and preserve concurrent changes before updating any branch refs.
2. Run the consolidated tests, isolated PostgreSQL RLS suite, Prisma validation, type-check, lint and build only after the source stack is stabilized.
3. Keep Production RLS disabled until trusted context/role separation and restricted-runtime two-tenant tests pass.
4. Complete independent Global Admin audit archive/retention and bootstrap-revocation end-to-end coverage.
5. Keep receipt retry/void concurrency code Draft until consolidated validation passes; preserve at-least-once email semantics.

**Cross-project implementation pointer**
- SAGA request-body hardening is proposed in Draft PR #422: https://github.com/engrken/mysaga/pull/422. It streams and caps the Engineering HQ multipart schedule form at 4 KiB and bearer score JSON at 175,000 bytes. Its tests/build/CI remain deliberately deferred. Production-only release policy, no Preview.
