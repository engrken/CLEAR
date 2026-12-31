
# Phase 0 runtime and environment review

**Reviewed:** 2026-12-29  
**Scope:** source configuration and Vercel metadata only. No environment values were decrypted or printed; no environment variable, database, secret, deployment, or project setting was changed.

## Framework, ESLint and OTP — completed on main

- CLEAR `package.json` pins Next.js `16.5.3` and `eslint-config-next` `16.5.3`.
- `eslint.config.mjs` uses the Next.js Core Web Vitals and TypeScript flat-config presets.
- The Global Mobile Global Admin OTP request-code route uses the shared bounded JSON reader with a 2 KiB maximum. The merged remediation note records equivalent streamed limits for the canonical web Global OTP and Entity Admin login paths.
- The source remediation note records Node.js `24.x` as the target runtime.

## Vercel runtime and project metadata

- Vercel project `clearsys` reports Node.js `24.x`, project-level default function region `iad1`, 300-second default timeout, standard memory, fixed basic build machine, and Fluid Compute enabled. `vercel.json` declares top-level `regions: ["sin1"]`, which overrides the project-level Function Region setting for matching functions. Vercel documentation confirms the file-level `regions` value takes precedence over the dashboard default: https://vercel.com/docs/project-configuration/vercel-json. Therefore the repository-configured function target is Singapore (`sin1`), not the project metadata `iad1`; inspect the next READY deployment summary to verify actual deployed function regions.
- The latest deployment record returned by the project metadata is `CANCELED`; this is not evidence of a successful deployment of the current security stack.
- The project environment listing returned 61 entries without truncation. The review did not decrypt or expose secret values. Production and Preview targets are present for the core database/auth and mail/storage configuration, but key presence does not establish that the values are correct, current, or least-privileged.
- The bootstrap kill-switch environment key was not present in the returned environment inventory. Keep the default bootstrap path unchanged until a replacement database-backed Global Super Admin is verified; do not revoke the live identity or change its environment switch as part of source work.

## Remaining operational checks

- Confirm the effective Vercel runtime and build settings against the production deployment configuration after an approved release; current project metadata reports Node 24.x but the latest deployment is canceled. Verify the deployed region from a READY deployment summary rather than relying on the overridden `iad1` dashboard default.
- Verify the production database principal and grants independently before any RLS activation. Do not infer runtime-role safety from environment-variable names or synthetic test roles.
- Verify Production/Preview secret separation and values through an approved, non-disclosing presence/rotation process; never print decrypted values.
- Production RLS remains disabled. The transaction-local custom GUC context is not an unforgeable identity boundary against arbitrary SQL under stolen runtime credentials; a trusted context issuer or role boundary must be designed and tested before claiming that threat is covered.
- Preserve the bootstrap administrator until a replacement database-backed administrator is operationally proven.

## Exit status

- Next.js/ESLint alignment: **complete on main**.
- Global OTP request-body cap: **complete on main**.
- Vercel Node runtime metadata: **Node 24.x confirmed**; `vercel.json` configures `sin1` over the dashboard `iad1` default.
- Environment correctness, production runtime-principal posture, RLS activation prerequisites and bootstrap replacement: **operational follow-up pending**.
- No tests, lint, type-check, builds, workflows, Neon operations, environment changes, or deployment were run as part of this review.