# CLEAR Security Incident Response and Recovery Runbook

**Status:** operational draft; Production incident contacts and RTO/RPO targets still need owner approval.
**Last reviewed:** 2026-12-25.
**Related procedures:** `docs/v2.4-production-release-runbook.md`, `docs/bootstrap-admin-revocation-runbook.md`, `docs/postgresql-rls-rollout-design.md`.

## 1. Activation and evidence

Use this runbook for suspected global-admin compromise, cross-organization exposure, unauthorized student/financial mutation, receipt or remittance integrity issue, database corruption, exposed backups, secret compromise, suspicious GitHub workflow activity, or prolonged Production outage.

Immediately record:
- Detection time in UTC and Manila, exact Production deployment SHA, affected endpoints and the first known request/event IDs.
- Affected organization IDs and data categories in a restricted incident record only.
- Whether financial writes, OTP delivery, cron work, mobile access, or backups remain active.
- Incident lead, recovery operator, privacy/data-protection contact and authorization owner.

Preserve Vercel deployment/runtime logs, Neon branch/snapshot and database logs, GitHub Actions/audit history, email-delivery events and relevant object-storage metadata. Do not paste student identifiers, payment data, OTP values, session cookies, secret environment values, encrypted backup keys, or connection strings into GitHub issues/chat.

## 2. Immediate containment

### Global administrator / bootstrap identity
- Disable or revoke the compromised database-backed Global Admin account using the supported provisioning action. Confirm its `sessionVersion` increments and the old token is rejected.
- The source supports an immediate bootstrap kill switch: set `BOOTSTRAP_SUPER_ADMIN_ENABLED=false` in Vercel Production and deploy the approved configuration. The current Production environment inventory did not show this variable; the code's compatibility default is enabled. Follow `docs/bootstrap-admin-revocation-runbook.md`: verify another database-backed administrator independently signs in before disabling the bootstrap identity.
- If a verified administrator cannot access the system, use the documented owner-authorized break-glass process; do not improvise by editing Production rows directly.

### Tenant accounts and credentials
- Deactivate the affected tenant account and revoke its sessions using the supported role/account action.
- Revoke exposed mobile or integration tokens at their issuer. Rotate `AUTH_SECRET` only when necessary because this invalidates sessions broadly; coordinate all active deployments and confirm old deployments cannot continue accepting the previous value.
- If OTP/email is compromised, pause affected issuance/verification routes, rotate the SMTP credential through the mail provider, inspect recent sends, and re-enable only after rate limits and account-existence privacy are verified.

### Data writes
- Place only the affected finance/receipt/remittance operation into a controlled read-only/maintenance state. Preserve approved flows for unaffected organizations where possible.
- Stop scheduled jobs only after identifying which job is implicated; record the last processed cursor/idempotency key and prevent duplicate replay.
- Never “repair” a receipt, collection or remittance by editing or deleting its financial history. Use the authorized reconciliation/void/reversal process, with a reason and audit event.

## 3. Database recovery controls

1. Identify the actual Vercel Production deployment and its effective Neon Production branch/database binding. Do not infer this from a branch name such as `main`, a copied environment variable, or an old runbook host.
2. Take a fresh Neon snapshot from the independently verified Production branch and record snapshot ID, source branch ID, timestamp and operator.
3. Restore only to a separate child/recovery branch with explicit non-finalizing behavior. Confirm that it is not default/primary and that Production still points to the original branch.
4. Validate schema and migration history, organization/user/student counts, academic periods, receipts, collections, remittances, funds, settlement links, audit logs, and critical row fingerprints. Compare totals by organization and period—not only global totals.
5. Keep Production traffic and writes on the original branch while testing the recovery copy. Use a separate, non-Production application/client for verification.
6. Determine the point-in-time data-loss window and list transactions that occurred after the snapshot. Reconcile valid intervening financial writes explicitly and retain evidence.
7. Restore/switch Production only after separate owner authorization naming the exact source/destination branch IDs, snapshot, data-loss window, migration set, write-freeze window and recovery operator.

The historical `docs/v2.4-production-release-runbook.md` contains 2026-10-20 branch IDs and a successful isolated restore rehearsal from that date. Those IDs/hosts are historical evidence only; reconfirm all branch IDs, hostnames and snapshot recency with Neon before any future operation. The earlier accidental finalized restore is not a recovery rehearsal. Never finalize an isolated branch as an incident shortcut.

An encrypted application backup is not a substitute for a PostgreSQL-native snapshot/PITR. The tenant-level restore endpoint is a scoped application import/merge and must not be treated as a complete database restore.

## 4. Financial integrity checks before reopening

For each affected organization and academic period:
- Reconcile receipt/OR uniqueness, receipt sequence state, collection totals, fund allocation and balances.
- Reconcile online remittance status/settlement links, bank deposit records and related audit events.
- Verify no cross-organization references were created and that composite foreign keys remain valid.
- Verify void/reversal history and payment idempotency records.
- Compare selected critical record digests/counts against preserved recovery evidence.
- Use read-only queries and authorized accounting reports where possible. Do not modify live financial records as part of verification.

If financial discrepancies cannot be reconciled, keep the impacted write path disabled and escalate to the owner/accounting reviewer.

## 5. Backup, restore and object storage

- Record exactly which Neon snapshot/branch was used and whether it was non-finalizing.
- Record the encrypted application backup filename/version, scope, tenant, creation time and integrity verification result. Keep its encryption key separately controlled.
- CLEAR uses a separate object-storage integration and Vercel environment credentials; verify the active provider, bucket/container, access policy, retention and lifecycle configuration before assuming uploaded evidence is recoverable.
- Before recovering documents/proofs, reconcile object keys with database references and tenant ownership. Restore a synthetic file first, verify MIME/size, and check that an unrelated organization cannot access it.
- Do not perform broad object deletion or broad permission revocation during incident cleanup. Preserve evidence until the owner/privacy lead approves retention/disposal.

## 6. Audit-log integrity and evidence

The current Production global-admin audit table has not yet received the proposed hash-chain migration. The unmerged branch `security/global-admin-audit-integrity` adds sequential SHA-256 hashes and database mutation triggers, but no claim of Production tamper resistance is made until that migration is reviewed, tested and deployed.

During an incident:
- Export the relevant GlobalAdminAudit and SystemLog rows read-only, including primary keys and database timestamps.
- Preserve the database snapshot and Neon query/audit logs.
- Record any missing sequence, duplicate IDs, timestamp anomalies, changed event details, unexpected privileged sign-ins or gaps.
- Hash the export and store that digest outside the affected database with the incident record.
- Treat a local audit chain as tamper-evident, not absolute immutability: a sufficiently privileged database owner can disable triggers and rewrite the entire history unless external immutable anchors are independently retained.

## 7. GitHub Actions, Vercel and secrets

- Pause suspicious Actions workflows and inspect workflow changes, triggered runs, artifacts, repository audit events, environment changes, deploy keys and branch protections.
- The current review found old validation workflows with `contents: write` and automatic lockfile commits. A separate unmerged branch narrows the two security validation workflows to `contents: read`, manual dispatch and no bot commit/push. Do not assume this is active on Production/main until reviewed and merged.
- The Neon preview workflow currently has branch creation disabled in its job, but a close-event cleanup job still references the Neon API secret. Confirm the intended cleanup behavior before changing or dispatching it.
- Use `contents: read` by default and job-scoped write permission only when strictly required. Pin third-party actions to full commit SHAs and set checkout `persist-credentials: false` when no git push is needed.
- Pass credentials only to the step that requires them. Never print access tokens, DB URLs, SMTP passwords, OAuth refresh tokens, encryption keys, or backup keys.
- Rotate compromised GitHub, Vercel, Neon, email, OAuth and storage credentials at their issuing provider; remove unauthorized GitHub secrets and deployment environments. Verify all active production deployments use the replacement values.

## 8. Recovery verification and closure

Before restoring normal operations:
- Confirm old privileged and tenant credentials are rejected after revocation.
- Verify a tenant A officer/admin/student cannot read or mutate tenant B data, including path parameters, search filters, nested relation IDs and exported/downloaded files.
- Verify allowed financial flows, period locks, idempotency and read-only restrictions.
- Verify the bootstrap identity's expected status and replacement administrator access.
- Confirm the exact Production deployment SHA, Vercel environment, Neon Production branch, migration state, and current recovery point.
- Record any required student/staff/institutional notifications and legal/privacy reporting assessment.
- Document root cause, data scope, containment time, recovery point, data-loss window, corrective changes, tests, human signoffs and follow-up owner.

A successful homepage or API health response does not establish financial correctness, complete recovery, or tenant isolation.

## 9. Owner decisions still required

- RTO/RPO targets for financial postings, student records, identity and noncritical teaching content.
- Named incident lead, recovery operator, privacy/data-protection contact and owner escalation route.
- Approved communications and privacy/breach notification process.
- Independent object-storage access to confirm active buckets, lifecycle, versioning/retention and restore capability.
- A recurring non-finalizing Neon recovery rehearsal and synthetic object restore with evidence.
- Review and controlled release of the global-admin audit-chain and PostgreSQL RLS workstreams.


### Audit-chain validation

The manual-only workflow `.github/workflows/global-admin-audit-postgres.yml` provisions a fresh PostgreSQL 16 service, applies the full migration history, and exercises:
- TypeScript/SQL SHA-256 parity for application-generated appends.
- Concurrent append serialization through the advisory transaction lock.
- Compatibility with an older-style SQL insert that omits the new chain fields.
- Rejection of ordinary update, delete and truncate operations.

The workflow has not been dispatched. It uses only its disposable service database and has no Production credentials.
