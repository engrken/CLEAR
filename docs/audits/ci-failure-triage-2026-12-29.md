# CLEAR existing-check failure triage — 2026-12-29

**Validation source:** Existing GitHub Actions runs for Draft PR #230; no workflow was rerun.
**Fix branch:** `security/overnight-clear-tenant-check-fixes-20261229`, based on the recorded PR #230 head.

## Findings and source-aligned fixes

- The Global Mobile overview now uses `withGlobalMobileAdminReadContext(req, ...)`, which revalidates the exact bearer session and Global Super Admin generation, then holds the corresponding transaction context through the read. Two older test assertions expected the route to inline the previous `requireGlobalMobileAdmin` plus `withGlobalAdminContextTransaction` pattern. Tests now assert the dedicated read-context wrapper and its underlying session-locking transaction.
- Three existing workflow failures were caused by the workflow-security contract detecting floating action tags in the manual-only production migration workflow. `actions/checkout@v4` and `actions/setup-node@v4` are now pinned to immutable commit SHAs.
- Other recorded successful checks (dependency security, receipt sequence and disposable migration rehearsal) were left untouched.

- The public remittance write path now uses the tenant-context helper's `FOR SHARE` Organization lock, revalidates that the locked row still owns the requested subdomain, and only then performs student lookup and pending insert inside the same serializable transaction. The source-contract test checks the lock → roster → insert order and is wired into `test:finance`.

## Guardrails

- No production migration was dispatched and no database or environment setting was changed.
- No CircleCI, workflow dispatch/rerun, merge or deployment occurred.
- Existing failed results remain the recorded CI state until the final coordinated validation run after implementation freeze.
