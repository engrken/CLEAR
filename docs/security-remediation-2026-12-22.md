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

## Global Mobile OTP verification request limit — 2026-12-28

- Added a streamed 2 KiB request-body ceiling to `/api/mobile/global/auth/verify-code`, matching the existing Global Mobile OTP request-code ceiling.
- The shared mobile `readJson` parser enforces the byte limit while reading the request stream and returns the standard `413 payload_too_large` response through the route handler. Malformed/non-object JSON continues to use the standard 400 response.
- Extended `scripts/ci/request-body-limit.test.mjs` so all four Global OTP entry points (Entity Admin login, web OTP issuance, Global Mobile OTP issuance and Global Mobile OTP verification) have explicit source contracts for their bounded request parsing.
- This is a source/test change only. It does not change OTP lifecycle, send/guess throttling, identity eligibility, sessions, database state, or deployment configuration. The test was updated but has not been executed in this session.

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
