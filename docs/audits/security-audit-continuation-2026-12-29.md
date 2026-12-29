# CLEAR security audit continuation — 2026-12-29

**Scope:** source review of `main`, current security draft stacks, Vercel project metadata and GitHub workflow definitions. This document records a development checkpoint, not a production security certification.

## Phase 0 — immediate controls

- **Next.js:** both SAGA and CLEAR manifests and npm lockfiles resolve Next.js **16.5.3**. The December 15, 2026 Next.js security release floor for the supported 16.x line was 16.5.2; no further framework bump was indicated by this source review.
- **Global OTP body size:** CLEAR `app/api/auth/send-otp/route.ts` already enforces a streamed 2 KiB JSON cap and returns HTTP 413 for oversized requests. No duplicate limit was added.
- **ESLint:** this branch aligns CLEAR's generated-output ignores with SAGA by adding `src/generated/**` and `coverage/**`. The Next.js Core Web Vitals and TypeScript config imports were already aligned.
- **Vercel runtime:** both Vercel projects report Node.js **24.x** on the Hobby team. No Edge/custom runtime was configured by the project metadata. CLEAR's project-level Function Region reports `iad1`, while `vercel.json` sets `regions: ["sin1"]`; Vercel documents that the repository setting overrides the project default. Do not change either setting without checking the deployed function summary and database location.
- **Deployment currency:** latest READY Production deployment metadata is behind current Git `main` for both apps. SAGA's last READY Production deployment references `dbbc37d` while current `main` is `3b71691`; CLEAR's last READY Production deployment references `7c4ff46` while current `main` is `9c3c935`. Later CLEAR Production attempts were CANCELED. Git merges do not imply release because deployment automation is disabled. No deployment was requested.
- **Environment inventory:** Vercel environment variables were inspected by key name and target scope only. Secret values were not requested/decrypted. SAGA has R2 endpoint/access-key variables scoped to Production and Preview; the actual Cloudflare token's bucket scope and the full bucket configuration cannot be established from Vercel variable metadata.

## Phase 1 — security hardening

- **SAGA R2:** source already binds validated upload length into the signed upload request and verifies the stored object during finalization. The cleanup tool is dry-run-first, allowlist-scoped, reference-aware, age-gated and requires a separately configured restricted read-only database identity plus explicit bucket confirmation for deletion. It has not been run. No finite monthly/per-tenant storage quota is established by the per-file caps.
- **CLEAR bootstrap administrator:** the durable one-way revocation marker, actor-bound transaction, typed confirmation flow, audit event and append-only database triggers are implemented in the unmerged CLEAR security stack (PRs #230–#231 ancestry), not in Production `main`. Keep the emergency environment kill switch unchanged until a replacement database-backed administrator has authenticated and been verified.
- **SAGA session revocation:** account-wide session generation is implemented in draft PR #416; its additive migration is not applied to Production. It is not a live Production capability.
- **CLEAR cross-tenant regression:** additional transaction-scoped Global Mobile and tenant-context tests are in draft PR #230. They remain source/CI work until merged and the consolidated test pass is completed.
- **CLEAR audit integrity:** `GlobalAdminAudit` has append-only UPDATE/DELETE/TRUNCATE triggers in the source migration. The bootstrap-revocation stack adds the same protection to its permanent marker. Triggers do not protect against a database owner/superuser that can alter or disable them.

## Phase 2 — defense in depth

- **CLEAR PostgreSQL RLS:** the #231 design defines organization, school, Global Admin, OTP, registration, worker and maintenance contexts. The branch records synthetic FORCE-RLS validation for missing context, tenant A/B, read/write checks, pool reuse and narrow control-plane contexts. Production RLS is still disabled. The actual Production runtime role, object/table ownership, privileges, role membership, views/functions and model-by-model policies remain release gates.
- **SAGA API/Server Actions:** the source inventory lists 128 Route Handler paths, but explicitly remains a path inventory rather than a complete method/principal/object/raw-SQL authorization audit. Dedicated `actions.ts` files were not found in the earlier search; inline Server Actions, page-local mutations, callbacks and all nested writes remain unclassified.
- **Storage quotas/lifecycle:** per-file limits are present, but cross-tenant aggregate quotas and a finite storage budget are not established. Cloudflare lifecycle, versioning, public access and token scope require a provider-side read-only inspection. Never place generic completed-object expiry over active attachment prefixes.
- **GitHub Actions:** this branch adds `permissions: contents: read` to the Prisma migration-rehearsal and receipt-sequence workflows, pins their checkout/setup-node actions to reviewed SHAs, and aligns the Prisma rehearsal Node version to 24. Other workflow references and the draft CircleCI retirement PR #229 still need consolidated review. No workflow is dispatched from this branch.
- **Recovery:** CLEAR's incident-response and recovery runbook exists, but a restore/decryption/reconciliation rehearsal has not been recorded. Synthetic database migration tests are not a substitute for a restore drill.

## Source-only changes in this branch

1. Align CLEAR ESLint generated-output ignores with SAGA.
2. Add least-privilege read-only token permissions to two previously implicit-permission workflows.
3. Pin the workflow actions in those two jobs to immutable commit SHAs.
4. Set the Prisma migration-rehearsal job to Node.js 24 to match the configured Vercel runtime.

## Validation and release boundary

Per the current development instruction, all tests, lint, TypeScript checks and builds remain deferred until requested development updates are complete. No GitHub Actions workflow was run or dispatched. No Neon database, Vercel environment value, production secret, Cloudflare bucket, R2 object, production migration, deployment, merge or paid resource was changed in this review.


## Automatic pull-request workflow exception (2026-12-29)

A documentation/test-contract update was pushed to the existing draft CLEAR PR #230 branch. Because the PR was already open, GitHub automatically launched pull-request checks even though no workflow was manually dispatched or rerun. The latest observed state was: CLEAR GitHub release checks completed with a failure; Dependency security and Receipt sequence database check passed; Android Preview API smoke was skipped; Prisma migration rehearsal, Student clearance runtime security, Authenticated financial concurrency integration, and CLEAR Manila time checks were still in progress at the latest status read. These runs have not been triaged and are not the requested final validation cycle.

No workflow cancellation action is available through the connected GitHub integration. No additional changes will be pushed to existing open PR branches and no more workflows will be initiated during this development pass.
