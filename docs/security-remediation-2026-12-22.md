# CLEAR security remediation status

**Originally opened:** 2026-12-22  
**Status reviewed:** 2026-12-27  
**Repository:** `engrken/CLEAR`

This note replaces the original checklist that marked already-merged work as pending. It distinguishes source/CI completion from Production rollout and operational verification.

## Completed on `main`

- **Next.js upgrade and ESLint alignment:** Next.js and `eslint-config-next` are both aligned to 16.5.3. The project targets Node.js 24.x.
- **Global OTP request-body limits — PR #214:** merged. The canonical web endpoint, Entity Admin login path and mobile Global Admin code-request path enforce a streamed 2 KiB JSON limit, including requests without a trustworthy `Content-Length`.
- **Global Admin audit append-only protection — PR #216:** merged. PostgreSQL triggers reject UPDATE, DELETE and TRUNCATE for `GlobalAdminAudit`; disposable-PostgreSQL integration tests verify the mutation denials. A database owner/superuser can still disable triggers, so role separation and protected backups remain relevant.
- **Tenant composite foreign keys — PR #212:** merged. Eight organization-consistency relationships now have database-enforced composite constraints.
- **Read-only tenant database posture inventory — PR #211:** merged. The catalog audit and ownership inventory are present, but the catalog audit must not be described as a completed Production inspection unless a separately authorized read-only run is recorded.
- **Vercel Git deployment block — PR #218:** merged. `vercel.json.git.deploymentEnabled=false` disables automatic Git deployments for all branches.
- **Vercel deployment-block regression guard — PR #219:** merged. Security tests protect the all-branches-off setting and scan CI definitions for deployment-command bypasses.
- **Bootstrap administrator session-revocation regression tests — PR #222:** merged. The test suite now checks that the existing bootstrap kill switch invalidates already-issued web, Entity Admin and Global Mobile sessions, including mobile-to-web handoff, and that the disabled email remains reserved.

## Implemented in source; operational activation is still gated

### Bootstrap administrator kill switch

`BOOTSTRAP_SUPER_ADMIN_ENABLED=false` is supported by the authorization code. The central `verifyGlobalAdminSession` path checks it for existing privileged sessions; Global Mobile requests, Entity Admin cookies, protected web permissions and mobile handoff call the same verifier. The configured bootstrap email remains reserved, so disabling the break-glass identity cannot make it fall back to an ordinary tenant account.

**Production activation remains pending.** The latest environment inventory did not show `BOOTSTRAP_SUPER_ADMIN_ENABLED` configured in Production, so the original bootstrap identity remains enabled by default. Do not set it to false until a replacement database-backed Global Super Admin has successfully authenticated and its required privileges have been independently verified. No Production variable was changed.

## Open security work

- **PR #213 — transaction-scoped organization context:** still Draft. It adds selected organization/global/group/public-registration transaction scopes and disposable forced-RLS coverage. It does not install Production RLS or reduce runtime grants.
- **PR #220 — MobileWebHandoff tenant/global principal isolation:** still Draft and stacked on #213. Its latest exact-head GitHub checks passed, but it must remain dependent on the organization-context review and must not be treated as released.
- **PR #221 — Global Admin OTP/session transaction scoping:** still Draft and stacked on #213. Its recorded exact-head automatic checks passed; its required policy/grant prerequisites remain open.
- The remaining Route Handler, Server Action/page-local action, raw SQL, nested-write, callback and worker authorization inventory is not complete.
- Production RLS policy design, least-privilege role/grant review, full restricted-role two-organization negative tests and Production migration are not complete.
- CLEAR audit triggers are application-mutation protection, not protection against a database owner or superuser.

## Deployment and data boundaries

- Repository configuration keeps Vercel Git deployments disabled. The Vercel API project response does not expose the effective Git integration toggle, so deployment history and the committed setting are supporting evidence rather than a settings read-back.
- The project inventory observed canceled main deployment attempts; do not interpret a merged security PR as a Production deployment.
- No Production database migration, role/grant change, RLS policy activation, secret rotation, environment-variable update, manual release, Preview deployment or Production deployment was part of the source/test work recorded here.
- Synthetic database tests use isolated disposable PostgreSQL. They are not a substitute for Production acceptance or a restore rehearsal.

## Next gates

1. Complete the review and remaining access-path coverage behind #213 before promoting it from Draft.
2. Rebase and validate #220 and #221 against the finalized parent and complete the missing restricted-role tests.
3. Verify a replacement Global Super Admin before scheduling the bootstrap kill-switch Production change.
4. Reconcile Vercel runtime/environment settings and confirm the effective deployment block through the available operational evidence.
5. Establish a successful, documented backup-restore rehearsal before claiming recovery readiness.


## Update — Global Mobile tenant read transaction boundary (2026-12-28)

- **PR #224 — public organization registration OTP transaction scope:** remains Draft, stacked on #213. Its recorded required automated checks passed; it does not enable Production RLS or change Production credentials/grants.
- **PR #225 — Global Mobile tenant read scope:** a new Draft follow-up, stacked on #224. It revalidates/locks the Global Super Admin and exact Global Mobile session (admin ID, normalized email, session version, revocation and expiry) and resolves/locks the target Organization before running dashboard, roster, ledger, paginated ledger and pending-remittance reads in the same transaction-local organization context.
- The paginated ledger read was also moved off the root Prisma client: tenant requests now use an organization-context transaction by default, while Global Mobile reuses the already authorized principal transaction. Organization ID and academic period filters remain in place.
- The source changes preserve the existing read-only API response shapes and do not add Global Mobile write capabilities. Automated validation for the new follow-up is pending; do not treat source changes as released or Production acceptance.
- The remaining route-by-route method/export inventory, full restricted-role two-organization runtime coverage, least-privilege grants and Production RLS migration remain open. This fix does not enable RLS.
- No CLEAR Neon/Production database, migration, role/grant, environment/secret, Vercel deployment, financial write, production mobile session or live tenant record was accessed or changed.


### CI follow-up — updated Global Mobile transaction assertions (2026-12-28)

The first CI run against the Global Mobile transaction follow-up exposed source-contract assertions still bound to the prior helper layout. The current tests now verify the actual stronger contract: the global administrator context locks the GlobalMobileSession row and checks revocation/expiry/version, then installs organization context; Global Mobile reads use the combined helper; the existing dashboard reader accepts the supplied transaction while ordinary tenant requests retain their organization-context fallback. The pending-remittance read is similarly required to use the supplied transaction. One further multiline formatting assertion was corrected to check the wrapper and its organization/transaction arguments separately.

The isolated PostgreSQL forced-RLS probes continued to pass during these runs. The main-targeted validation PR is required to certify the updated source and the full web typecheck/lint/build; no Production DB/RLS change or deployment is implied.


## Integrated CLEAR Global Mobile tenant-read validation — all required gates passed (2026-12-28)

- Draft validation PR [#226](https://github.com/engrken/CLEAR/pull/226) passed its required main-targeted workflows at source/test head `03312f539767737037872ee30e76cc91dba3639f`, including the final removal of the old unscoped `requireGlobalMobileTenant` resolver.
- CLEAR GitHub release checks #568 passed: Prisma migration rehearsal, synthetic tenant composite FK checks, transaction-local tenant context and forced RLS on disposable PostgreSQL, Global Admin append-only audit triggers, production Next.js build, source regression acceptance, release guards, quota concurrency, request-body limits, main-ruleset policy transformation, UTC/Manila contracts and web lint.
- The companion mobile job passed Expo TypeScript, Expo lint, automatic EAS workflow YAML parsing, and the local Android v1.6.0 release safety gate.
- Dedicated jobs passed: Dependency Security #585; receipt sequence DB check #1306; Android v1.5 security contracts #524; Prisma migration rehearsal #1289; CLEAR Manila time #1264; authenticated financial concurrency #1217 (including maintenance-mode blocking of login, JWT sessions, mobile routes and financial POSTs); and Student Clearance runtime security against isolated synthetic PostgreSQL #874.
- Android Preview API smoke #707 was intentionally skipped by the existing workflow; it is not counted as passed.
- The related Global Admin OTP/session PR #221 separately passed its recorded required workflows (dependency security, receipt sequence, Prisma migration rehearsal, financial concurrency, Student Clearance runtime security, Manila time and GitHub release checks). It remains a sibling of the #224 → #225 stack, not part of PR #226's composed source head. Before any merge, rebase/recompose #221 with #224/#225 and run one combined validation to catch interactions across their shared tenant-context files.
- PR #225 and validation-only PR #226 remain Draft; no merge or deployment was performed. The tests use isolated/disposable PostgreSQL and synthetic records. Production RLS activation, restricted-role adversarial two-organization testing, full route/Server Action authorization closure and production acceptance remain separate work.


## 2026-12-28 — Global Admin OTP context integrated into tenant transaction stack

The implementation from PR #221 is being integrated into the #213 → #224 → #225 feature stack on `integration/clear-global-admin-mobile-otp-20261228`. The branch combines email-scoped unauthenticated OTP capability, exact-email identity-registry lookup, authenticated Global Admin context, public registration challenge context and transaction-bound Global Mobile reads. The Global Admin principal verification helper is now callable inside the outer OTP transaction, preserving the account row lock across token consumption and audit writes.

The previous child-branch checks remain useful but do not certify this combined head. A feature-branch integration PR and a new main-targeted validation are required before promotion. RLS activation and Production bootstrap revocation remain gated.


## Phase 0/2 continuation — runtime, ESLint, Actions and RLS review (2026-12-28)

- Next.js and eslint-config-next remain aligned at 16.5.3; the ESLint config imports the Next Core Web Vitals and TypeScript presets and now ignores generated source and coverage outputs.
- CLEAR Global Admin OTP, Entity Admin and mobile Global Admin request entry points are protected by the existing streamed 2 KiB JSON limit. The source contract is included in the security suite.
- Vercel runtime metadata confirms Node 24.x and Singapore region `sin1`. Both projects' `BLOB_READ_WRITE_TOKEN` variables were changed from readable encrypted/config variables to Vercel Secret type without retrieving or replacing values; target environments were preserved and read-back reports no readable-secret finding.
- GitHub Actions were reviewed for token permissions, unpinned action refs, `pull_request_target`, secret exposure and EAS triggers. The CLEAR integration branch pins checkout/setup-node/setup-java/setup-python/upload-artifact/Gradle actions to verified commit SHAs, adds explicit `contents: read` to read-only workflows, and removes the two old push-triggered EAS build paths. EAS/APK/AAB builds remain manual-only and require a typed confirmation; the production DB handoff remains a separate manual gate.
- A source regression test now checks explicit workflow permissions, immutable action SHAs, absence of `pull_request_target`, the one branch-scoped `contents: write` exception, and manual-only secret/EAS workflows.
- The combined #221/#224/#225 stack includes new disposable PostgreSQL RLS probes for Global Admin OTP email scope and the bounded identity-registry scope. The synthetic role is explicitly non-owner, no-login, no-superuser, no-BYPASSRLS, no role creation, no inheritance and no memberships.
- Production RLS is still not enabled. Verify the actual Vercel runtime principal and its effective privileges before planning any Production role/grant migration. The Global Admin bootstrap kill switch remains default-on until a replacement DB-backed administrator is verified; do not flip it early.
- The CI branch is currently being revalidated after these final workflow/RLS-test changes; previous passing results at an earlier head do not certify this latest head.


## Final integrated validation — Global Admin OTP + tenant RLS contexts (2026-12-28)

The integration branch integration/clear-global-admin-mobile-otp-20261228 combines the former PR #221 Global Admin OTP/session work, PR #224 public-registration contexts and PR #225 Global Mobile transaction-bound reads. Main-targeted Draft validation PR #228 passed the required GitHub Actions contexts on source/test head 15f3dcdfa3987ad3570d340b19834da5244ef0ff.

The final forced-RLS CI probe explicitly verifies the synthetic runtime role is not an owner/superuser/BYPASSRLS role and has no inherited membership. It tests organization, public-registration ID/email/challenge, exact Global Admin OTP email, bounded candidate-email identity registry, authenticated Global Admin, Global Mobile, organization-group and worker scopes. The exact email and identity-registry RLS tests pass with transaction-local GUC cleanup on a reused backend. The identity registry can SELECT only and is bounded to 1..100 normalized candidates.

All required release/security contexts passed, including web Next.js production build plus lint, mobile TypeScript plus lint, financial concurrency, Student Clearance isolated runtime, Prisma migration rehearsal, receipt sequence, append-only audit trigger, Android v1.5 contracts, live-viewer preflight, Dependency Security and time checks. Preview API smoke was skipped.

The active main ruleset requires GitHub Actions contexts clear-web, clear-mobile, authenticated-actions, audit, migrate and sequence. CircleCI is retired by the owner until further notice; it must not be used, dispatched, rerun or required. The checked-in retirement is proposed in Draft PR #229 and is not merged to main yet. The ruleset has zero required approvals and privileged bypass actors; owner should identify each integration/bypass actor and review whether approval/code-owner review should be required. No ruleset/bypass setting was changed.


## Phase 1 — CLEAR bootstrap administrator revocation (2026-12-28)

Implemented on the Draft #225 feature branch: a durable GlobalAdminBootstrapRevocation marker, additive migration, shared advisory lock, exact-email/candidate-set access, one-way administrator action and a typed confirmation panel.

The action is available only to an active database-backed Global Super Admin, never the bootstrap identity. It requires the exact configured bootstrap email, the phrase REVOKE BOOTSTRAP ADMIN and a 10–500 character reason. Marker creation and the security audit event are atomic. Every bootstrap OTP/session/privileged transaction check observes the durable marker under the same per-email advisory lock. The address remains reserved even if SUPER_ADMIN_EMAIL is later changed.

The new migration must be applied before application deployment. The code leaves BOOTSTRAP_SUPER_ADMIN_ENABLED unchanged and does not revoke any live account. Production use remains gated on a verified replacement admin and a separately approved release/revocation operation.


## Bootstrap revocation integrity and validation update (2026-12-28)

The additive migration now creates the append-only marker table and BEFORE UPDATE/DELETE/TRUNCATE triggers. The actor FK to GlobalSuperAdmin is restrictive. The regular source acceptance test verifies the model, migration, action gates and UI. Required disposable PostgreSQL integration checks verify the real marker helper sees a newly inserted marker under the exact OTP scope, forced-RLS probe reads only exact/candidate emails, mismatched actor inserts fail, and marker UPDATE/DELETE/TRUNCATE are rejected.

The migration must be applied before deploying this application code. The Production bootstrap identity has not been revoked, and BOOTSTRAP_SUPER_ADMIN_ENABLED has not been changed.


## Final Phase 1 bootstrap revocation validation — 2026-12-28

The one-way CLEAR bootstrap revocation implementation is included in the Draft #225 feature branch at head 2b7918766faf5aa76fd24fce125c7afabf6d4e59. Its full required branch-targeted CI suite passed:
- clear-web and release/source acceptance, including the new revocation contract, global-context transaction tests, forced-RLS probes and append-only marker/audit tests;
- clear-mobile TypeScript/lint and Android v1.6 release safety;
- authenticated-actions PostgreSQL concurrency/maintenance-mode integration;
- Prisma full-history migration and schema drift rehearsal;
- isolated Student Clearance runtime and standalone Next.js build;
- receipt sequence, future-only timestamp migration and Manila timezone;
- dependency security, audit, and workflow/security contracts.

The forced-RLS suite tests the exact-email/candidate registry visibility, actor-bound insert policy, no-context isolation and the canonical helper's before/after marker behavior. The marker append-only database test rejects UPDATE, DELETE and TRUNCATE. The helper uses a per-normalized-email advisory transaction lock and returns a Prisma-decodable boolean query result. The implementation leaves BOOTSTRAP_SUPER_ADMIN_ENABLED unchanged.

The Android Preview API smoke was skipped by the existing workflow and is not counted as passed. A separate main-targeted validation run is still required after advancing #228 to this head.

Production deployment order remains: apply the additive migration first, verify a separate DB-backed Global Super Admin can log in and administer the platform, then perform any real bootstrap revocation as a separately approved operator action. No Production migration, switch mutation or revocation was performed.


## Node runtime parity — 2026-12-28

Vercel production uses Node 24.x. CLEAR's web and database validation CI now uses the same Node major version:
- CLEAR GitHub release workflow web job — Node 24 (the mobile job intentionally remains Node 22);
- financial-actions integration — Node 24;
- Student Clearance isolated runtime — Node 24;
- Prisma migration rehearsal — Node 24;
- Manila/time workflow's type/time, isolated Next.js build and future-only migration jobs — Node 24.

The Android/Expo/EAS workflows remain on Node 22 as a separate mobile toolchain decision. Added `tests/web-node-runtime-config.test.mjs` to the normal source acceptance suite so the web/mobile split cannot silently drift. These changes require a fresh main-targeted CI run; do not infer success from the previous runtime head.


## 2026-12-28 — Global Mobile cross-tenant regression and overview session-lock follow-up

- Added a source-level matrix for all five organization-scoped Global Mobile read routes plus the global overview. It requires GET-only APIs, same-transaction data reads, explicit organization/period filtering and no root-Prisma access in the handlers.
- Closed a revocation race in the global overview: the exact GlobalMobileSession row is now revalidated and held with `FOR SHARE` throughout the overview data reads, rather than validating the bearer in one transaction and opening a second transaction afterward.
- Extracted a reusable Global Mobile session context transaction and used it for both the global overview and selected-organization reads. The session ID, Global Admin ID, normalized email, session version, revocation state and expiry remain part of the exact check.
- A new isolated PostgreSQL regression source simulates valid tenant A/B reads and denies foreign, stale-version, revoked and expired session identifiers; it uses a local-only `clear_ci` database, synthetic records and a `FORCE ROW LEVEL SECURITY` policy.
- **Not validated yet:** this is newly added source/test coverage only. No tests, workflows, builds, Production database, RLS activation, role/grant, secret, deployment or live Global Admin session was changed. Testing remains deferred until all requested updates are complete.
