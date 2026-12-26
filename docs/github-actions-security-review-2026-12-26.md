# CLEAR GitHub Actions and database automation security review

**Reviewed:** 2026-12-26  
**Scope:** repository workflow source on `main`; no Actions secrets were read or changed.

## Decision: no Neon preview-branch automation

Removed the legacy `.github/workflows/neon_workflow.yml` workflow. It still listened to schema-changing pull requests and retained a pull-request-close job that called the Neon branch deletion action. The create job was disabled, but the delete job remained eligible to execute. Removing the workflow prevents both automatic branch creation and automatic deletion from GitHub Actions.

Schema and RLS integration tests must use the disposable PostgreSQL service defined by their validation workflows. Production Neon is not a CI test database. No Neon API key is needed by this workflow set after the obsolete automation is removed.

## Token and secret handling observations

- Workflow jobs should declare the narrowest `permissions` required. Read-only CI uses `contents: read`; any write scope must be limited to the job that requires it and documented.
- Provider credentials must only be exposed to the specific manual/release job that consumes them. Never print connection URLs, tokens, OTPs, signing secrets, or decrypted environment values.
- Release and migration workflows that can touch Production must remain manually gated, scoped to the Production/main context, and separately reviewed before dispatch.
- Third-party actions should be pinned to immutable commit SHAs where practical. Existing version-tag references are recorded for follow-up review.
- The separate `security-remediation-validation.yml` workflow uses `contents: write` only to commit its generated lockfile back to its dedicated remediation branch. Keep that permission isolated to this job; do not copy it into ordinary test workflows.

## Validation boundaries

This was a workflow-source change only. No workflow was dispatched or rerun, no GitHub secret or repository setting was read or changed, no Neon API call or database operation was made, and no Vercel Preview or Production deployment was requested.
