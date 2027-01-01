# Android v1.5.0 — Mobile-to-Web signed-in handoff

## User experience
A signed-in officer, tenant Administrator, or Global Administrator selects **Switch to Web Portal**. The first-party CLEAR web destination opens with a separate web session, without a second OTP **only if secure handoff succeeds**. Failed or expired handoffs fall back to normal web login.

## Release-blocking protocol
1. Authenticated POST issuance revalidates the active mobile bearer session, officer or Global Administrator, tenant, role, revocation, maintenance, and session version.
2. Generate at least 256 bits of cryptographic randomness. Persist only a keyed hash, principal type and ID, tenant ID, approved destination, mobile session reference, expiration no longer than 60 seconds, and consumption state.
3. Return only a fixed first-party HTTPS URL. Never place the mobile bearer token or OTP in the browser URL. Do not log, persist locally, or send the handoff secret to analytics.
4. Redeem atomically exactly once. Recheck tenant and identity status, then establish a separate NextAuth session through a dedicated, restricted credentials provider. Never forge a NextAuth cookie.
5. Redirect immediately to a clean URL. Redemption response must disable caching and referrers. Replay and simultaneous redemption fail closed.
6. Tenant sessions preserve the exact tenant and current role. Global Administrator sessions use existing global session-version checks and never impersonate tenant officers.
7. Rate-limit and audit issuance and redemption without secrets. Test expiry, replay, simultaneous redemption, cross-tenant attempts, maintenance, inactive accounts, and role separation.
8. Keep issuance disabled until isolated migration, integration tests, and APK UAT pass. Existing browser links continue to require independent web login.

## Current status
**Specified, not enabled.** This feature is required for v1.5.0 but must not be represented as working until the complete server exchange and NextAuth integration pass security tests.

## Implementation rollout checklist (2026-11-01)

- [x] Authenticated tenant and Global Administrator ticket issuance endpoints.
- [x] Keyed ticket digest persisted with a 60-second TTL; no bearer credential in URL.
- [x] Atomic consume-once redemption with current mobile-session and principal revalidation.
- [x] NextAuth credentials exchange and browser URL secret scrubbing.
- [x] Native tenant/global browser switch with safe independent-login fallback.
- [ ] Verify Prisma migration and transaction concurrency against an isolated PostgreSQL database.
- [ ] Verify NextAuth sign-in/cookie exchange, tenant routing, revocation, maintenance and replay in a deployed preview.
- [ ] Verify the mobile Expo TypeScript build and physical Android device browser flow.
- [ ] Security sign-off: browser referrer/caching policy, ticket replay, global isolation, audit trail and rate limits.
- [ ] Set MOBILE_WEB_HANDOFF_SECRET (random >=32-character secret) and MOBILE_WEB_HANDOFF_ENABLED=true **only after** verification, with production deployment controls.

**Safety:** The rollout flag is off by default. Never put the signing secret in Expo, a client bundle, logs, or a GitHub workflow output. No existing OTP login behavior should change while disabled. A passing static contract test is not evidence that the browser cookie exchange works end to end.

## 2026-12-31 Production rollout hold

- Production metadata was read back as `MOBILE_WEB_HANDOFF_ENABLED=false`. This is a configuration check only; the latest Ready deployment may have captured the earlier value.
- The principal-scoped issue/redeem implementation is being reconciled into the current Draft security stack. Keep the feature disabled until the complete stack passes consolidated CI, security review, and browser/mobile acceptance.
- Do not infer that the running deployment is disabled from the environment read-back alone. No deployment is part of this development branch.
- The signing secret was not retrieved or changed.

## 2026-12-31 security controls added in the current Draft stack

- Handoff issuance is limited to five tickets per source mobile session in a rolling 60-second window. The check runs after acquiring the source-session advisory lock and before revoking or creating tickets, so concurrent requests share one budget.
- Successful officer issue/redeem events are written to tenant `SystemLog` in the same organization transaction. Global Administrator issue/redeem events are written to `GlobalAdminAudit` in the same global-principal transaction.
- Audit details contain the ticket record ID, source session ID and fixed destination only. They do not contain the one-time ticket, mobile bearer token, or signing secret.
- Audit-write failure aborts the corresponding transaction; the ticket is not silently issued or consumed without its success event.
- These controls are source changes pending consolidated tests. The feature remains disabled in Production; the recorded environment read-back alone does not establish the currently running deployment's captured setting.

- Officer and Global Administrator issuance requests are streamed and capped at 4 KiB before their fixed destination allowlists are evaluated. The shared route limit is intentionally below the generic mobile JSON parser default because the only accepted input is one short fixed-path string.
