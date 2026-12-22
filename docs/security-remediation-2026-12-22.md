# CLEAR System security remediation — December 22, 2026

## Scope

Prepared on the dedicated `security/dec-2026-hardening` branch from the audited Production `main` commit. Production remains unchanged.

## Changes prepared

- Upgrade Next.js from 16.4.6 to 16.5.3 and align `eslint-config-next` to 16.5.3.
- Add `BOOTSTRAP_SUPER_ADMIN_ENABLED=false` as an explicit emergency kill switch for the environment-configured bootstrap Global Super Admin.
- Keep the configured bootstrap email reserved when the kill switch is active, so it cannot fall back to tenant authentication or be invited as a separate global account.
- Bound the Global Super Admin OTP endpoint to a 2 KB streaming JSON body limit, even when `Content-Length` is missing. Return `413` for oversized input and non-cacheable responses.
- Retain the existing enumeration-safe response, per-email cooldown, hourly issue budget, OTP expiration, and atomic guess lockout.
- Add focused tests for bootstrap-email normalization, kill-switch behavior, and bounded request-body parsing.
- Run the focused security tests as part of the production build script.

## Operational guidance

Do not disable the bootstrap identity until at least one replacement database-backed Global Super Admin has successfully authenticated and been verified to have the required privileges. Once confirmed, set `BOOTSTRAP_SUPER_ADMIN_ENABLED=false` in the Production Vercel environment and perform the normal controlled production release. Do not remove or change `SUPER_ADMIN_EMAIL` as part of this code-only remediation.

## Validation status

Lockfile regeneration, production dependency audit, Prisma migration rehearsal against disposable PostgreSQL, TypeScript validation, focused tests, lint-baseline comparison, and production build are pending. Live OTP delivery, Vercel environment changes, production database operations, and production deployment are not included.

No database schema change, secret rotation, production configuration change, merge, or production deployment has been made.
