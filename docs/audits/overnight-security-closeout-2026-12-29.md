# CLEAR overnight security closeout — 2026-12-29

**Branch:** `security/overnight-closeout-20261229`  
**Base:** current `main` snapshot reviewed 2026-12-29  
**Purpose:** implementation readiness and release-gate record. This is not a Production certification.

## Phase status matrix

| Phase item | Current status | Remaining gate |
|---|---|---|
| Next.js upgrade | Current main is on Next.js 16.5.3. | Run final build/test on frozen branch. |
| ESLint and Node runtime | Node 24.x pin, Next.js flat config alignment and source contract added on overnight branch. | Final lint/type-check/build; branch not merged. |
| Global OTP body limit | Web Global OTP, Entity Admin OTP and Global Mobile OTP routes enforce streamed 2 KiB limits on main. | Final regression suite. |
| Vercel environment | Node 24.x verified; `sin1` repo region differs from project default `iad1`; stale Preview DB bindings and unscoped `DIRECT_URL` inventoried. | Confirm effective region and retire preview overrides safely. |
| Bootstrap administrator | `BOOTSTRAP_SUPER_ADMIN_ENABLED` is absent and code defaults it to enabled; PR #231 adds database-backed revocation. | Verify replacement admins before disabling; no production change. |
| Cross-tenant authorization | Draft PR #230 has transaction-scoped checks; failure fixes isolated on a PR-head branch. | Final regression tests and complete route inventory. |
| RLS and audit integrity | PR #231 design and synthetic tests; custom GUC is not an unforgeable boundary. | Trusted issuer, restricted runtime role, production grant/ownership review and independent audit archive. |
| Quotas and recovery | Not certified. | Aggregate upload/download quotas and successful restore/decryption/reconciliation drill. |

## Current implementation stack

- **Draft PR #230:** Global Mobile cross-tenant regression and transaction locking remain separate stacked work. On this main-based overnight branch, the public online-remittance student lookup now runs inside the existing serializable `withFinancialTransaction` transaction; that transaction first locks and revalidates the active Organization row with `FOR SHARE`, then resolves the student by `organizationId`, then inserts the pending remittance. The source-contract test checks this order. The regression test is now included in `test:finance` so it is part of the consolidated financial test run. This branch does not claim to set a tenant-context GUC; the RLS authority capability remains in the separately stacked tenant-context feature branch. Not yet validated in the coordinated final cycle.
- **Draft PR #231:** bootstrap administrator revocation, append-only Global Admin audit protections, RLS design and synthetic PostgreSQL coverage. No Production migration or role/grant change has been applied.
- **Draft PR #229:** CircleCI retirement / Android automation pause. CircleCI must remain unused until further notice.
- **Phase 0 branch:** Node `24.x` engine pin, Next.js flat ESLint alignment with generated/coverage ignores, a Node/ESLint contract test, and immutable action pins for the manual production-migration workflow are committed separately. They are not merged.

## Vercel runtime and environment review

- Read-only Vercel project metadata confirms `clearsys` is configured for Node `24.x`; the overnight branch now pins `engines.node` to `24.x` to match. No Vercel project setting or environment value was changed.
- The repository `vercel.json` declares `sin1`, while the Vercel project-level default function region reports `iad1`. Verify the effective region on the next approved deployment before changing either setting; do not assume which value wins for every function/runtime mode.
- The Production environment inventory contains `SUPER_ADMIN_EMAIL` but no `BOOTSTRAP_SUPER_ADMIN_ENABLED` entry. The checked-in `isBootstrapAdminEnabled()` policy defaults to **enabled** when that switch is unset, so the break-glass identity remains enabled by default. Its email value was not decrypted. Do not disable the bootstrap path until replacement database-backed administrators are verified; the database-backed revocation mechanism in PR #231 is still unmerged and unvalidated.
- The Preview environment inventory contains `DATABASE_URL`/`DIRECT_URL` pairs for `feature/public-freemium-registration`, `feature/unified-maintenance-scheduling-20261030`, `debug/android-integration-ci-20261027`, `release/android-major-integration-20261027`, `vercel/install-vercel-speed-insights-k5nap5`, `perf/web-receipt-history-20261027`, `feat/web-central-maintenance-notices-20261027`, and `feat/decimal-production-cutover-20261023`; it also contains a Preview `DATABASE_URL` for `android-parity-integration` and one unscoped Preview `DIRECT_URL`. Their comments identify isolated test databases, but branch use/retirement was not independently proven. Keep them unchanged until each preview branch and deployment is confirmed retired; reconcile the unscoped `DIRECT_URL` with its matching Preview database configuration. Never rotate or remove the Production database variables during this source-only pass.
- Environment values were not decrypted or copied into audit notes. No secret, database URL, Vercel setting or deployment was changed.

## PostgreSQL RLS: mandatory threat-model gate

The current tenant-context design uses transaction-local PostgreSQL custom GUCs. This helps prevent missing tenant filters and pooled-connection context leakage, but custom GUCs are not unforgeable: a caller with arbitrary SQL execution under the application runtime role may set a custom value itself.

Therefore:

1. Do not enable broad Production RLS policies or claim isolation against arbitrary SQL compromise based only on `app.current_organization_id`.
2. Do not use a SECURITY DEFINER function that blindly trusts a caller-supplied organization ID.
3. Before Production RLS, complete a trusted context-issuer threat model and prove the identity-to-tenant capability cannot be forged by the ordinary runtime principal.
4. Separate the migration/DDL owner from the application runtime role. Runtime must not own protected tables or have ALTER, DROP, TRIGGER, grant-option, UPDATE/DELETE/TRUNCATE on append-only audit tables.
5. Reconcile every Prisma model, physical table, foreign key, raw SQL path, view/function and control-plane table with the exact policy class.
6. Prove missing context, tenant A/B, nested relation writes, raw SQL, rollback, pool reuse and narrow global/maintenance access using a restricted runtime principal in disposable PostgreSQL.

The current design inventory identifies 39 Prisma models, 28 with direct `organizationId` columns, and four organization-keyed models whose ownership must be established through concrete foreign keys/raw SQL. This is a source classification, not a live catalog/grant audit.

## Bootstrap administrator release gate

Do not disable `BOOTSTRAP_SUPER_ADMIN_ENABLED` until at least one replacement database-backed Global Super Admin has authenticated successfully and their privileges, tenant-switching boundary, audit trail and session revocation behavior have been independently verified. Prefer two independently verified replacement administrators before removing the emergency bootstrap path. The effective Production environment value has not been independently verified in this source-only pass.

## Audit integrity release gate

Append-only UPDATE/DELETE/TRUNCATE triggers are defense against ordinary application mutation, not a privileged database attacker. Production runtime must not own the audit tables or be able to disable the trigger/function. A separate migration owner and protected backup/external archive are still required for stronger tamper resistance.

## Recovery release gate

The incident-response runbook exists, but there is no recorded successful restore/decryption/reconciliation rehearsal. Before declaring recovery ready, restore a synthetic encrypted backup into disposable PostgreSQL, verify authenticity and key availability, reconcile tenant references, financial totals, receipt sequence and audit rows, and prove rollback without touching Production data.

## Existing CI failure triage

- Reviewed existing PR #230 GitHub Actions failures without rerunning them. The Global Mobile overview test expected the former inline global-admin transaction pattern; source now uses `withGlobalMobileAdminReadContext`, which revalidates and locks the exact bearer session and global-admin generation. The test has been aligned to that wrapper.
- Three other failing workflows were blocked by floating action references in the manual-only production migration workflow; checkout and setup-node are now pinned to immutable commit SHAs on the isolated fix branches.
- Fix branch: `security/overnight-clear-tenant-check-fixes-20261229`. The recorded CI results remain failed until final validation.

## Workflow and validation boundary

- No CircleCI use.
- No Neon production/preview database or branch automation for this work.
- Use disposable PostgreSQL for RLS and migration tests.
- Do not dispatch the manual-only final validation workflow until source updates are consolidated and the exact commit is frozen.
- A push to an already-open PR can automatically start GitHub checks. No more changes should be pushed to PR #230/#231 until the coordinated validation window.
- The earlier automatic PR checks are recorded as an exception, not the final test cycle. Do not rerun them prematurely.
- No production deployment, migration, role/grant update, bootstrap revocation, secret rotation or paid service is authorized by this closeout note.

## Work still required before sign-off

1. Finish method/principal/tenant/object-level review of every CLEAR API route and mobile handler.
2. Complete cross-tenant negative tests for Global Mobile, remittance, clearance, backup/restore and administrative operations.
3. Resolve the trusted RLS context-issuer design and restricted runtime-role plan.
4. Complete the effective Production runtime role, ownership and grant inventory without changing it.
5. Complete the backup restore rehearsal and evidence package.
6. Freeze the exact combined branch heads; run the coordinated test, lint, type-check, build and disposable PostgreSQL validation once; triage failures before any merge or release.

