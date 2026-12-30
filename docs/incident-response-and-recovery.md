# CLEAR incident response and recovery runbook

**Version:** 2026-12-26  
**Scope:** CLEAR web/mobile, Vercel Production, Neon PostgreSQL, Global Administrator identities, financial/academic records, backups and GitHub Actions. This is a response procedure, not a successful restore rehearsal.

## 1. Trigger and classify

Treat suspected cross-organization access, forged/revoked Global Admin access, credential exposure, unauthorized financial posting, student clearance disclosure, unexpected database mutation, or loss of accounting records as an incident.

Record the discovery time in Asia/Manila, deployment SHA, endpoint/module, affected tenant(s), relevant transaction/receipt references and evidence source in the private incident record. Never include passwords, OTPs, signed tokens, backup keys, database URLs or student financial records in GitHub issues, workflow logs or public chat.

**Critical:** confirmed cross-tenant access, unauthorized financial mutation, privileged account takeover, exposed production credentials, or destructive data change.  
**High:** suspected unauthorized access or integrity issue not yet scoped.  
**Moderate:** contained availability issue or a single-account event without evidence of broader access.

Escalate Critical/High incidents to the platform owner and the affected institution's authorized data/privacy and finance contacts.

## 2. Immediate containment

1. Stop further writes in the affected module. Use the narrowest server-side feature/capability gate; do not rely on hiding a mobile button or changing client configuration alone.
2. For a Global Super Admin account, use the database-backed administrator management flow to disable/revoke the identity and verify its session version is rejected. Global mobile sessions are separate from officer mobile sessions; check both surfaces.
3. The configured bootstrap Global Super Admin has an emergency kill switch, `BOOTSTRAP_SUPER_ADMIN_ENABLED=false`, but do not set it until a replacement database-backed Global Super Admin has successfully authenticated and the required privileges have been verified. Its configured email remains reserved even when the kill switch is false.
4. For an officer/tenant account, block the account through the authorized tenant administrator flow, review role/tab grants, and invalidate relevant sessions using the supported account/session controls.
5. Preserve request, audit and deployment evidence before rotating secrets or rolling back when safe. Do not alter official receipts, ledger rows, academic-period configuration, student identities or historical audits during containment.

## 3. Financial and academic integrity

- Halt the narrowest affected financial write or remittance approval path while the discrepancy is assessed.
- Compare receipts, allocations, fund balances, penalties/collectibles, cash advances, liquidations, audit events and current academic period using tenant-scoped read-only access. Do not infer that a receipt is valid from its display state alone.
- Preserve original and reversal/void linkage; never silently delete, renumber or rewrite official receipts.
- Confirm idempotency and transaction isolation in the relevant financial mutation path before resuming.
- Student clearance must remain private and bound to the authenticated student, tenant, academic period and roster ownership. Do not expose arbitrary student lookup as a containment workaround.

## 4. Credential, session and mobile containment

- Rotate only the affected Vercel Production secret at its source and update the variable in a reviewed change. Do not read or print decrypted Vercel values.
- If a Global Admin email/OTP or token is compromised, revoke the affected administrator, expire related sessions and inspect Global Admin audit history. OTP email credentials and bearer/session signing secrets must be rotated independently if exposed.
- For compromised mobile handoff credentials, disable the server-side handoff capability and rotate the dedicated handoff secret; do not reuse AUTH_SECRET.
- Mobile financial writes remain independently server-authorized. Turn off the affected server-side capability first; do not assume that an APK update revokes an already issued bearer token.
- If SMTP/email or backup encryption secrets are exposed, rotate at the provider and ensure the replacement can still decrypt/verify approved backups before retiring the old key material.

## 5. Database and backup recovery

1. Identify the correct Production Neon project/branch and record the current deployment SHA, schema version and `_prisma_migrations` state. Do not assume a preview branch is current or schema-compatible.
2. Verify the last known good backup/snapshot and the encryption key availability. CLEAR's backup/restore routes use authenticated, encrypted backup handling; a successful upload or download is not proof that restore succeeds.
3. Rehearse every required migration and restore operation against disposable PostgreSQL with synthetic tenants/records first. Preserve an immutable copy of pre-recovery evidence.
4. Restore only the required organization/data scope from a verified recovery point under a reviewed change plan. Reconcile exact financial totals, receipt sequence integrity, tenant relations, Global Admin status/session versions and the audit trail before reopening writes.
5. Do not rewrite an already-applied historical migration to fix an empty-database replay issue. Resolve migration-baseline gaps with a compatibility plan.

## 6. Audit and workflow integrity

- Preserve GlobalAdminAudit, GlobalAdminBootstrapRevocation and tenant SystemLog evidence. The current CLEAR draft security stack includes database triggers rejecting UPDATE, DELETE and TRUNCATE on the two global-admin tables; those migrations are not deployed to Production. Even after deployment, a database owner/superuser can disable/drop the triggers. The separate immutable-archive and role-separation work remains a release gate.
- Review GitHub workflow permissions, action versions, secret scope and the exact ref that ran. Do not dispatch a Production migration, release, Android build/publish or external-service workflow without an approved change.
- Use disposable PostgreSQL for CI. The legacy Neon preview branch automation was removed in PR #215; do not reintroduce automatic Neon branch create/delete jobs.

## 7. Recovery validation and closeout

Verify with synthetic data: tenant A/B read and write denial, global administrator positive/negative authorization, officer role/tab scope, mobile token isolation, clearance student A→B denial, public registration/OTP/body-size behavior, backup authenticity, restore rollback behavior, financial idempotency, receipt integrity, and audit append-only enforcement. Re-enable only the affected server-side capabilities after the owner accepts the test evidence.

Record timeline, exact recovery point, affected tenant scope, credential rotation, data reconciliation, validation outputs, user/institution notifications and preventive follow-ups in the private incident record.

## 8. Current limitations

- `BOOTSTRAP_SUPER_ADMIN_ENABLED` is not currently set in Vercel Production, so the bootstrap identity remains enabled by default. Do not disable it before a replacement admin is verified.
- The dependent CLEAR security PR stack (#228, #230 and #231, with its source dependencies) remains Draft. Bootstrap-revocation and append-only audit changes are source/migration proposals only; Production RLS remains disabled, no database roles/grants were changed, and no external immutable audit archive has been selected or provisioned.
- The workflow retirement, bootstrap revocation and audit-append-only changes remain in the dependent Draft stack. No Production configuration, database restore, secret rotation, deployment rollback or incident simulation was performed while preparing this runbook.


## Audit cycle update — integrated validation and open recovery controls (2026-12-28)

- CLEAR combined Global Admin OTP/public-registration/Global Mobile code passed its full Draft main-targeted CI validation. Production RLS remains disabled; the role used by CI is a temporary synthetic no-login, non-owner, NOBYPASSRLS role.
- SAGA account-wide session revocation PR #365 remains Draft. Six automatic checks passed, but its separate comprehensive auth/session/tenant workflow is manual-only and has not been dispatched. No account sessions were revoked in Production.
- CLEAR bootstrap-admin disable switch remains default-on because the replacement DB-backed super administrator has not been verified in Production. Do not set BOOTSTRAP_SUPER_ADMIN_ENABLED=false until the replacement login is confirmed through an owner-approved process.
- Vercel BLOB_READ_WRITE_TOKEN is a Secret in both projects; SAGA Functions use Singapore sin1; both projects use Node 24.x. No deployment was created.
- SAGA R2 application controls and dry-run orphan cleanup are in place, but bucket lifecycle/token scope/retention/versioning/finite storage cap still need Cloudflare read-only verification.
- CLEAR main ruleset's required GitHub Actions contexts passed. The ruleset currently has no required approving review and has bypass actors; an owner should map those actors and review the required-review policy before considering branch governance complete.
- A successful isolated backup restore rehearsal has not yet been documented. Do not claim recovery readiness until backup restore, key/secret recovery, object-storage restore and application rollback are rehearsed with synthetic data.


## 2026-12-28 — bootstrap retirement and release sequencing

- CLEAR's bootstrap revocation marker/action is implemented on Draft PR #225 and passed all required feature-branch GitHub Actions checks at 2b7918766faf5aa76fd24fce125c7afabf6d4e59. The new migration has not been applied to Production.
- Keep the configured bootstrap switch unchanged until a separate active database-backed administrator signs in and verifies access. Deploy the additive migration before the app code, then perform any Production revocation as a separately authorized operation. The application action does not mutate Vercel environment settings.
- SAGA account-wide session revocation migration rehearsal is now included in the existing Live Quiz PostgreSQL CI workflow and passed on disposable PostgreSQL. The comprehensive account-session/auth/tenant workflow remains manual-only and un-dispatched.
- A successful isolated backup restore rehearsal has not yet been documented. Recovery readiness remains unproven until DB restore, R2 object restore, key/secret recovery and application rollback are rehearsed with synthetic data.
- Cloudflare R2 bucket lifecycle/token scope/public access/versioning/retention remain unverified because no Cloudflare management connector is available in this workspace.


## CLEAR Node runtime parity update — 2026-12-28

The web production build and database-backed CI workflows now target Node 24, matching the Vercel Production runtime. Expo/mobile/EAS workflows intentionally remain on Node 22. The regular test inventory includes a regression check for the split. The change is source/CI only; no deployment was created and no Production runtime setting was changed.


## 2026-12-29 — integrated security status and recovery gates

- Draft CLEAR #230 adds a disposable PostgreSQL A/B Global Mobile tenant test under FORCE RLS, including invalid administrator/session, revoked, expired and stale-generation cases, and an overview/session-lock race check. Its source is not executed in this development pass.
- Draft CLEAR #231 defines the 39-model RLS policy classes and runtime/migration/audit role separation. Production RLS is still disabled; the actual Vercel runtime database role, owner/BYPASSRLS status, effective grants, and protected archive destination remain unverified.
- Bootstrap administrator revocation is available in the draft application/migration source only. Keep BOOTSTRAP_SUPER_ADMIN_ENABLED unchanged; do not revoke the live bootstrap identity until the additive migration is separately deployed and a replacement database-backed Global Super Admin has successfully authenticated.
- GlobalAdminAudit and GlobalAdminBootstrapRevocation have append-only trigger migrations in the draft stack. This reduces ordinary runtime mutation paths but does not prevent a database owner/superuser from altering the triggers or data. No independent immutable archive has been provisioned.
- Vercel project metadata reports Node.js 24.x. CLEAR vercel.json declares regions: [sin1], overriding the project dashboard iad1 default for matching functions; verify actual function regions from a READY release rather than this source setting alone.
- A backup/restore, object-storage, signing-key recovery and application rollback drill has not been completed. Treat recovery readiness as unproven until a synthetic restore rehearsal and reconciliation are recorded.
- No Production database/Neon operation, RLS activation, role/grant change, secret mutation, deployment, test, build, GitHub Actions, CircleCI or EAS workflow was performed for this update.


## 2026-12-30 backup enumeration hardening note

The encrypted backup cron's Organization discovery is now source-scoped through a fixed worker transaction marker and selects only IDs/subdomains after CRON_SECRET and encryption-key validation. The marker is not a trusted database identity, and the per-tenant snapshot still relies on the existing organization transaction context. No backup job or restore rehearsal was performed. Recovery readiness remains unproven until the encrypted database backup, object storage, key recovery and application rollback are exercised using synthetic data.


## 2026-12-31 manual backup audit behavior

The authenticated manual encrypted backup endpoint now fails closed when its in-transaction `EXPORT_DATABASE_BACKUP` SystemLog write fails. It does not construct/return the encrypted snapshot unless the audit event commits with the tenant snapshot transaction. This does not replace the outstanding independent immutable archive or tested restore/recovery rehearsal. No backup or restore was executed.


## 2026-12-31 MobileWebHandoff rollout containment note

The Production `MOBILE_WEB_HANDOFF_ENABLED` Vercel setting is now `false` for future deployments. This restores the intended release hold while PR #220's officer/global-principal transaction hardening remains Draft. The newest Ready Production deployment predates PR #220; changing project environment metadata does not prove that an already-running deployment has reloaded the value. Do not claim the live endpoint is disabled until a separately approved deployment applies the false setting. No secret, database or deployment was modified in this containment step.
