# CLEAR Bootstrap Global Administrator Revocation Runbook

**Status:** source capability exists; Production revocation has not been performed.
**Control:** `BOOTSTRAP_SUPER_ADMIN_ENABLED` read on each privileged request by `lib/super-admin.ts`.

## Current behavior

- `SUPER_ADMIN_EMAIL` identifies the break-glass bootstrap identity.
- `BOOTSTRAP_SUPER_ADMIN_ENABLED` explicitly disables that identity when its value is `false` (case-insensitive). If the variable is unset, empty, or any other value, the compatibility default is enabled.
- The bootstrap email remains reserved as a Global Admin identity even while disabled. It cannot silently fall back to an ordinary tenant account.
- Database-backed Global Super Admin accounts have their own status and `sessionVersion`; disabling/revoking one increments its version and invalidates existing sessions.
- The existing bootstrap policy helper and tests cover exact normalized email matching and the explicit kill switch.

The current Vercel Production environment inventory did not contain `BOOTSTRAP_SUPER_ADMIN_ENABLED`. Because the code defaults to enabled, the bootstrap identity should be treated as active until a later Production environment change is made and verified.

## Operator visibility

The Global Administrator Accounts page now displays one of three bootstrap states from the environment loaded by the current deployment: **Enabled in this deployment**, **Disabled in this deployment**, or **Not configured**. The label is observational only; it does not modify Vercel variables, change the setting, or prove the state of another deployment. Verify the exact Production deployment and environment before recording revocation as complete.

## Planned revocation procedure

1. Keep the bootstrap account active while preparing a replacement. Create/invite a separate database-backed Global Super Admin using that person's own verified email.
2. The replacement administrator must independently receive and verify their own OTP, complete sign-in, and confirm they can open the Global Admin provisioning and security-audit pages. Do not test by impersonating the replacement.
3. Verify a second recovery administrator or an independently controlled emergency access procedure. Do not revoke the only verified privileged identity.
4. In Vercel, set `BOOTSTRAP_SUPER_ADMIN_ENABLED=false` for the Production environment only. Do not remove or reassign `SUPER_ADMIN_EMAIL` as a substitute.
5. Apply the setting to a new Production deployment only in an explicitly authorized release window. Verify the exact deployed SHA and that the new deployment reads the disabled setting.
6. Test the disabled bootstrap identity through the Global Admin OTP route and protected page: it must fail closed and must not become a tenant login. Test the new database-backed administrator still works.
7. Record who changed the setting, timestamp, deployment SHA, verification evidence, and rollback owner in the security change log.

## Emergency recovery

If all database-backed Global Admins are unavailable, an authorized owner may deliberately re-enable the bootstrap control by setting `BOOTSTRAP_SUPER_ADMIN_ENABLED=true` and deploying that configuration after incident verification. This is a break-glass action: record the reason and duration, notify the security owner, and disable the bootstrap account again once a replacement administrator is verified.

## Guardrails

- Do not disable bootstrap before a replacement Global Admin has independently signed in and passed the protected-page check.
- Do not change Production environment variables or deploy as part of routine code changes.
- Do not use a staff/tenant account, shared email inbox, or assumed identity as the replacement.
- Never log or share OTP codes, `AUTH_SECRET`, database URLs, SMTP credentials, or Vercel secret values.
- A code branch or unit test passing does not prove the Production kill switch is active.
