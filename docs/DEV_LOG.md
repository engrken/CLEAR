## 2026-12-31 — CLEAR backup worker capability and tenant transaction type corrections

- Fixed generic inference at the Global Admin identity-registry transaction boundary by preserving `Prisma.TransactionClient`, so scoped callbacks retain their generated Prisma delegates instead of being narrowed to the raw-query-only helper shape.
- Replaced the scheduled backup trigger's root-Prisma organization enumeration with `listOrganizationsForBackupWorker()`. It returns only organization IDs/subdomains from a dedicated read-only transaction with a transaction-local `backup-organization-registry` marker; tenant data export remains inside each organization's ordinary tenant transaction and provider uploads remain outside the DB transaction.
- The worker marker is not an authenticated database identity and cannot by itself contain arbitrary SQL issued with shared application credentials. Production RLS remains blocked until a dedicated least-privilege backup DB role, narrowly scoped read-only/column grants, and live runtime-role/catalog verification are designed and proven. No production role, grant, policy or database change was made.
- Repaired source contracts for the malformed retired-CircleCI assertion and the mobile officer active-status SQL literal; added backup-worker assertions for the read-only transaction, minimal Organization lookup and fixed worker scope. RLS matrix section 8 records the required role/grant follow-up.
- Historical automatic GitHub Actions incident: intermediate commits earlier in this cycle omitted the CI-skip marker, so Actions started without an explicit request on the older PR #231 head `f62873c5bf999f2f9486191a9ff36a0af4eed875`. That run reported failures in Android v1.5 Security Contract, CLEAR Manila Time, CLEAR Release Checks, Student Clearance Runtime Security and Authenticated Financial Concurrency; Dependency Security, Receipt Sequence and Prisma Migration Rehearsal reported success, and Android Preview API Smoke was skipped. The source/test corrections above were reconciled with the old logs; they have not been validated by a new run.
- Current review head at this note: `acaa88e08a696efda11209987a4be37f86090b28`, PR #231 remains Draft and mergeable. No workflow run is associated with this head.
- No tests, lint, typecheck, build, workflow dispatch/rerun, CircleCI, CLEAR Neon/Production DB, migration, environment/secret modification, deployment or merge was run. Validation remains deferred.

## 2026-12-31 — CLEAR RLS special-relation parser correction

- Corrected the focused special-relation test's section matcher and newline splitting so it follows the same Markdown section grammar as the canonical model-coverage test.
- Replaced duplicated matrix-row parsing with one small row lookup while preserving the three relationless-model checks and MobileSession composite relation check.
- No tests, lint, typecheck, build, workflow, database/Neon, deployment or merge was run.

## 2026-12-31 — CLEAR RLS model-inventory regression deduplicated

- Removed duplicated model-count/classification assertions from the special-relation test; the dedicated table-level test remains the single authoritative check for all 39 Prisma models and exact matrix coverage.
- Kept focused assertions for the three direct-tenant models without an ordinary Organization relation and for MobileSession's Organization plus composite TenantUser relationships.
- This is a test-source cleanup only. No tests, lint, typecheck, build, workflow, database/Neon, secret, deployment or merge was run.

## 2026-12-31 — CLEAR RLS inventory regression cleanup

- Removed the obsolete model-name parser helper after consolidating the classification check into direct table-row parsing.
- The current regression retains schema-to-matrix parity, model-count and special relation guards, plus the independent exact-one-row-per-model assertion.
- Source-only cleanup; no test execution or workflow was performed.

## 2026-12-31 — CLEAR incident runbook reconciled to current security PR stack

- Added a dated current-cycle checkpoint to the incident/recovery runbook identifying #231 → #232 → #233 dependency order, stale child bases, the earlier automatic workflow failures and the fact that source corrections have not been validated.
- Reaffirmed that Production RLS, role separation, independent immutable audit archive and full synthetic restore/recovery rehearsal remain incomplete release gates.
- Committed documentation only with CI skip. No live database, secret, deployment, workflow dispatch/rerun, test or merge was performed.

## 2026-12-31 — CLEAR RLS model inventory parser simplified and corrected

- Replaced two duplicated classification checks that used over-escaped regular expressions with one direct section parser based on the authoritative RLS matrix headings and table rows.
- The consolidated regression still compares all 39 Prisma models against the 28 direct-organization and 11 purpose-bound classifications, and retains explicit guards for the three relationless organization-keyed models plus MobileSession's Organization and composite TenantUser relations.
- Committed source-only with CI skip. The test was not run; consolidated validation remains deferred. No Neon/Production database, migration, role/grant, secret, deployment or merge was performed.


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