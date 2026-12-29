# CLEAR GitHub Actions and database automation security review

**Initial review:** 2026-12-26  
**Latest source follow-up:** 2026-12-29  
**Scope:** repository workflow source on `main`; no Actions secrets were read or changed.

## Decision: no Neon preview-branch automation

Removed the legacy `.github/workflows/neon_workflow.yml` workflow. It still listened to schema-changing pull requests and retained a pull-request-close job that called the Neon branch deletion action. The create job was disabled, but the delete job remained eligible to execute. Removing the workflow prevents both automatic branch creation and automatic deletion from GitHub Actions.

Schema and RLS integration tests must use the disposable PostgreSQL service defined by their validation workflows. Production Neon is not a CI test database. No Neon API key is needed by this workflow set after the obsolete automation is removed.

## Token and secret handling observations

- Workflow jobs should declare the narrowest `permissions` required. Read-only CI uses `contents: read`; any write scope must be limited to the job that requires it and documented.
- Provider credentials must only be exposed to the specific manual/release job that consumes them. Never print connection URLs, tokens, OTPs, signing secrets, or decrypted environment values.
- Release and migration workflows that can touch Production must remain manually gated, scoped to the Production/main context, and separately reviewed before dispatch.
- Third-party workflow actions are pinned to immutable 40-character commit SHAs on the current security feature branch; the workflow contract test rejects tag-floating action references.
- The separate `security-remediation-validation.yml` workflow is manual-only with a required typed confirmation, `contents: read`, checkout credential persistence disabled, and a fail-closed lockfile consistency check. It does not commit or push workflow-generated changes.

## Validation boundaries

This was a workflow-source change only. No workflow was dispatched or rerun, no GitHub secret or repository setting was read or changed, no Neon API call or database operation was made, and no Vercel Preview or Production deployment was requested.


## 2026-12-28 follow-up — permission and trigger audit

**Scope:** source-only inspection of all 20 workflow files on the security feature branch. No workflow was dispatched, rerun or executed during this review.

### Repository permissions and action pinning

- Ordinary web/mobile, dependency, time, financial, migration-rehearsal, student-clearance and artifact workflows declare `contents: read`. GitHub Actions dependencies in the active feature branch use immutable commit SHAs for checkout, setup-node, setup-java, Gradle setup and upload-artifact.
- The Android mobile jobs use Node 22 where the existing Expo/mobile setup expects it; the web/security and server/database jobs use Node 24. These are intentionally not normalized without a full source compatibility review.
- The production migration workflow is manual-only, has a typed confirmation and exact approved-main-SHA check, uses a protected `production-db-migrations` environment and exposes only the named production database secret to that job. Its GitHub API verification reads check-runs for the exact approved SHA and requires the six GitHub Actions check names. Permissions are `contents: read` and `checks: read`. CircleCI status strings are not used.
- Android EAS workflows are manual-only and require typed/explicit QA inputs before reading `EXPO_TOKEN`; this development cycle must not dispatch them. The v1.6 release remains paused until final consolidated validation and separate release approval. The unsigned Gradle workflow can build an unsigned QA artifact on its configured push/PR events; it is not a signing or Play-publish workflow.
- The optional Preview smoke uses a non-secret repository variable for an explicitly configured Preview origin and must not be pointed at Production for these development updates.
- The existing release-check workflow uses a narrow `contents: read` grant and uploads only a web lint log when a job fails. Android QA artifact uploads are restricted to unverified/QA-only APK artifacts, not store submissions.

### Removed repository write credential

The legacy `security-remediation-validation.yml` workflow previously had `contents: write` solely so a validation job could regenerate, commit and push `package-lock.json`. That is unnecessary CI authority. It is changed in the current Draft source branch to manual-only with typed confirmation, `contents: read`, checkout credential persistence disabled, and a fail-closed lockfile consistency check. The workflow now tells maintainers to make any lockfile change in a separately reviewed source commit instead of letting CI write to a branch.

The manual workflow remains available for the future consolidated validation only; it has not been dispatched.

### CircleCI retirement

CircleCI is retired by the owner until further notice. Do not configure, dispatch, rerun, rely on or require CircleCI. The checked-in retirement/deletion is proposed in Draft PR #229; the external CircleCI project/VCS integration is outside the connected GitHub repository controls and may require owner-side disconnection if it continues attempting jobs.

### Validation and limitations

This is a source review only. No tests, lint, type-check, build, GitHub Actions, EAS, CircleCI, database migration, Production query, secret read, deployment or provider action was performed. This review does not prove repository-level ruleset settings, environment reviewers, Vercel secrets, live Expo credential scopes or actual Production database roles. Recheck those through separately authorized read-only/admin review before future release operations.


## 2026-12-29 reconciliation

The current branch contains 20 workflow files. The workflow contract test has been updated to require zero contents: write workflows and to assert that the security-remediation validator is manually dispatched, typed-confirmation gated, read-only, credential-persistence disabled and non-mutating. No workflow was dispatched or executed. Repository/environment settings and externally managed secrets remain outside this source review.
