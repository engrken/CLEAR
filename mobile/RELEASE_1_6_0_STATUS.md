# CLEAR Android v1.6.0 — release status

**Status: PAUSED — 2026-12-28.** CircleCI is retired from this repository until further notice. Android release operations remain on hold until the current security-development updates are complete and a separate release approval is given.

## Release identity

- Package: `com.rupertbulquerin.clear`
- Intended app version: `1.6.0`
- Intended destination: Google Play Internal Testing only
- API: `https://clearsys.vercel.app/api/mobile`
- The production submit profile must remain draft; public Production publication is not authorized.

## Recorded history (not current authorization)

- The previously recorded Play versionCode baseline was 17.
- An earlier read-only APK build used versionCode 18 and was not uploaded to Google Play.
- The previous status record reported that no v1.6.0 production AAB had been built or submitted. Reconfirm provider-side state before any future release.
- The approved upload-certificate fingerprint is stored in `mobile/android-upload-certificate.sha256`; verify it again against the actual upload certificate before a future submission.

## Current restrictions

- Do not create or retag `clear-v1.6.0`.
- Do not dispatch `mobile/.eas/workflows/clear-v16-play-internal-aab.yml`.
- Do not run EAS build, update or submit operations.
- Do not use CircleCI or restore its configuration, contexts or release hooks.
- Do not run Android UAT or build jobs while the requested development updates are still underway.
- Payment, remittance and generic mobile business writes remain hard-disabled. Student roster operations remain independently server-authorized and tenant-scoped.

## Re-enable gates

After all requested source updates have finished, run the consolidated GitHub Actions validation once on the final reviewed commit. Then separately verify the current Play/EAS version counters, duplicate-build status, upload certificate, Production API and Android permission contracts. A separate owner-approved release operation is required before any build or submission.

No AAB build, Play submission, database migration, deployment or Production rollout is authorized by this status record.
