# CLEAR Android v1.6.0 — release candidate status

**Source status (December 16, 2026):** v1.6.0 mobile source and the Google Play Internal release automation changes are being prepared on automation/android-auto-play-internal. The previous Play-only setup PR #196 is already merged to main; it created a staged manual build/submit path. This follow-up replaces the two manual Play actions with a single tag-triggered, fail-closed build/verify/submit workflow.

**Release status:** no v1.6.0 production AAB has been built. No AAB has been submitted to Google Play. No public Production rollout has been requested.

## App identity

- Package: com.rupertbulquerin.clear
- App version: 1.6.0
- EAS build profile: production
- Artifact: Android App Bundle (.aab)
- API: https://clearsys.vercel.app/api/mobile
- Destination: Google Play Internal Testing only

## Prior APK — not the release artifact

A legacy v1.6.0 read-only APK build completed successfully earlier, with EAS build ID 2ce35d4a-5fe9-43db-903a-81387adcf275 and appBuildVersion 18. The owner chose not to sideload it. It was not uploaded to Google Play. Do not rebuild it or infer the production AAB version code from it.

## Automated Play Internal release pipeline being added

1. Only Git tag clear-v1.6.0 is accepted for this static v1.6.0 release configuration.
2. Tag must point to the exact current main HEAD.
3. CircleCI runs web, mobile, financial-security and student-auth-security checks.
4. CircleCI reads the EAS production remote version counter and compares it against the current live Google Play versionCode 17 confirmed by the developer. It does not require Google Play Console or Android Publisher API access.
5. CircleCI checks for existing EAS production/store builds from the exact source SHA and refuses duplicate AAB builds.
6. The v1.6.0 source gate checks financial write restrictions, server-authorized roster policy, EAS profiles, internal-only submission and the approved Upload key fingerprint.
7. Expo builds an Android App Bundle from the exact tag commit.
8. Before submission, Expo downloads the exact artifact and checks build ID, Android platform, production profile, store distribution, package ID, versionName, versionCode, source SHA, AAB extension, detached signature and Upload key certificate SHA-256.
9. Only after all checks pass does Expo Submit upload the exact build to Google Play Internal Testing.

## Credentials

- EXPO_TOKEN already exists in the restricted CircleCI clear-eas-release context.
- Google Play service-account JSON is already assigned to the Expo Android app credentials for Expo Submit.
- No separate Google Cloud or Google Play credential is needed in CircleCI. The existing Expo EAS Play submission credential remains assigned and is used by Expo Submit. CircleCI only uses the existing EXPO_TOKEN to query EAS and dispatch the release workflow.
- The EAS upload keystore fingerprint was previously confirmed against the Google Play Upload key certificate and is recorded as a public SHA-256 fingerprint in mobile/android-upload-certificate.sha256. The AAB signature is checked automatically before submission.

## Release counters

- cli.appVersionSource remains remote.
- build.production.autoIncrement remains enabled.
- The current live Google Play versionCode is 17, confirmed by the developer. The production EAS remote version counter must be at least 17; the next AAB must be at least `max(EAS remote versionCode, 17) + 1`. The automation will not reset or lower the EAS counter.
- The prior read-only APK build code 18 was not uploaded to Play, so it does not alter the live Play versionCode. If another publisher creates a newer Play release after this confirmation, reconcile the EAS remote counter before retrying.
- Re-running or retrying a release tag cannot silently create another AAB if an active or finished production/store build already exists for the exact source SHA.

## Security / deployment boundaries

- Payment, remittance and generic mobile business writes remain hard-disabled.
- Student roster operations remain separately server-authorized and tenant-scoped.
- No Prisma migration or Neon database change is part of this release.
- The automation branch is disabled for Vercel Preview deployments.
- The release tag dispatches EAS only after CircleCI test gates and EAS remote-version checks pass; no direct Play API read is performed.
- Expo Submit uses only the play-internal profile (track: internal, releaseStatus: completed).
- The generic production submit profile remains releaseStatus: draft; no public Production upload or rollout is automated.

## Not yet completed

- Merge the automatic release pipeline PR after CI validation.
- Create the `clear-v1.6.0` GitHub release from the exact current main HEAD using the browser after CI approval.
- Build and inspect the signed v1.6.0 AAB through EAS.
- Submit to Internal Testing and complete Google Play processing.
- Perform device UAT using the Google Play-installed app.

See mobile/ANDROID_RELEASE_PROCESS.md for the full one-time setup and release procedure.
