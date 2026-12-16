# CLEAR Android v1.6.0 — release candidate status

**Status (December 16, 2026):** v1.6.0 application source is on `main`; the v1.6.0 read-only EAS APK workflow completed successfully (build code 18) but the owner has chosen not to sideload it. It has **not** been uploaded to Google Play. The owner's installation path is Google Play only. The new Play Internal AAB build and separately authorized submission automation is staged on `automation/android-v16-google-play-internal`; it is not yet merged or executed. No new AAB build or Play submission has been started.  
**Source branch:** feat/android-v1.6.0-mobile-parity-20261215  
**Base:** 024c8f72900c0be78813639b258480042e8275f7  
**Target package:** com.rupertbulquerin.clear  
**Candidate version name:** 1.6.0

## Included in this candidate

- **All-period fund movement review:** Android can switch between the active accounting period and the tenant's full transfer history. Both paths use authenticated, role-checked GET APIs, tenant isolation, bounded keyset pagination, exact centavo serialization and visible academic-year/term labels.
- **Carry-over privacy:** the mobile API returns only the human-readable reason. It strips embedded rollover reconciliation metadata, source balance splits and internal mapping details before returning a record.
- **Web/mobile module visibility:** Arrears Reconciliation and Cashier Deposits & Safekeeping are shown in the role-authorized module directory as secure-web workflows. They are deliberately not implemented as Android write screens.
- **Existing workflows retained:** officer/student clearance penalty durations and penalty cash/community-service history, read-only finance modules, student roster and profile authorization, report presentation, setup review, remittance review, and Void audit.
- **Release guard:** a v1.6.0 static source gate and a manual internal-APK workflow are added. The workflow will only queue an APK when the exact deployed Production SHA matches main and the operator confirms the Production tenant-database mapping. It does not produce or submit a Play AAB.

## Security and financial boundaries

- The new endpoint requires tab-transfer on every request and remains scoped to the signed-in officer's tenant.
- Current-period cursors are bound to the tenant and active academic year/term. All-period cursors are bound to the same tenant and all-period query scope.
- Page size is bounded (maximum 40); ordering uses timestamp plus record ID to avoid offset paging.
- Decimal amounts are converted to integer centavos; unsafe values fail closed.
- No financial write, rollover, close-out, reversal, receipt, remittance, custody, or deposit action is added.
- Payment, remittance and generic mobile business write gates remain hard-disabled. Student roster and noncash admin actions remain separately server-granted.
- The all-period endpoint does not return encoded rollover metadata or student-level arrears details.

## Parity decisions

| Web workflow | Android status |
| --- | --- |
| Current and historical fund transfer / carry-over review | Native read-only, current + all periods |
| Arrears Reconciliation (tab-reports) | Secure web handoff; individual student obligations remain in native clearance |
| Cashier Remittance / Safekeeping (tab-payment) | Secure web handoff; cash custody and deposits remain web-only |
| Penalty hours and payment/community-service history | Existing native clearance history retained |
| Official reports, posting, rollover and reversals | Secure web only |

## Release identity and unresolved gates

- Expo app version and mobile package version are set to 1.6.0.
- Android application ID remains com.rupertbulquerin.clear.
- android.versionCode remains at the existing source value 16. It is intentionally not incremented or represented as the next Play code: the next unused Google Play code and EAS remote version must be checked before any signed build. EAS continues to use appVersionSource: remote and profile auto-increment.
- The v1.6.0 UAT profile builds an internal APK only, against the pinned Production HTTPS API. The manual workflow is not triggered by this PR.
- The Play AAB is a separate later step after APK device UAT, biometric/OTP/role/tenant tests, successful CI, owner-approved signing provenance, and an unused Play versionCode check.
- No Vercel Preview or Production deployment is requested. The release branch is disabled in vercel.json to avoid consuming Preview deployment capacity.

## Automated verification completed

All 15 GitHub Actions checks on source commit `ed11dd2f533444bed83433fed5baac55c247afcd` completed successfully (14 successful checks plus the intentionally skipped Preview API smoke test because this branch must not create a Vercel Preview deployment).

- Consolidated source regression suite: **444 tests passed, 0 failed**.
- Focused mobile security/release contract suite: **40 tests passed, 0 failed**.
- CLEAR mobile CI job: passed, including dependency installation, TypeScript and lint validation.
- Android Gradle validation: passed TypeScript, Expo native project generation, adaptive launcher asset checks, and `assembleDebug`.
- Next.js production build against isolated PostgreSQL: passed.
- Prisma migration rehearsal, student-auth runtime, authenticated-actions integration, timezone/type tests, dependency audit, and receipt sequence checks: passed.

The Android workflow uploaded `clear-android-debug-unverified` (40,807,176 bytes; SHA-256 `603a85ab142e321f1c8a29003edf28ccd2fcf58ff57b1afdb6df50bc68a01dea`). This is a CI debug artifact only. It is **not** the EAS signed UAT APK and is not suitable for Play submission.

## Current Play Internal Testing release gates

1. Review and merge the Play-only release automation PR after CircleCI and source-gate checks pass. The automation branch is disabled for Vercel Preview deployments.
2. Before building, verify the highest Play-uploaded versionCode across all tracks and query the EAS remote value for the `production` profile. The build job blocks if EAS is behind the Play maximum.
3. Confirm the EAS Android keystore SHA-256 still matches the approved Google Play Upload key certificate.
4. Trigger the manual build-only `clear-v16-play-internal-aab.yml` workflow from exact `main`. It uses the `production` AAB profile and does not submit the bundle.
5. Inspect the actual AAB build metadata, package, versionName, versionCode, source commit, production API and signing certificate.
6. Only after artifact review, separately trigger CircleCI's explicit Play Internal submission pipeline with that exact EAS build ID. The submission profile targets `track: internal` and `releaseStatus: completed`, not the public Production track.
7. Configure Google Play Internal Testing tester accounts and opt-in link. Install and test through Google Play Store; no APK sideload or Expo development client is required.
8. Complete role, tenant, authentication/OTP, biometric, read-only finance and server-authorized roster checks on the Play-installed app before any later Production rollout.

## Completed and not completed

- **Completed:** v1.6.0 source merged to main; production web deployment is READY; previous read-only APK workflow succeeded with versionName 1.6.0 and versionCode 18.
- **Not completed:** Play AAB build, AAB signing inspection, Google Play Internal Testing submission, Play-installed device UAT and public Production rollout.
- **Not requested:** another APK build, sideload installation, automatic Play upload, public Play release, Vercel Preview deployment or database migration.

See `mobile/ANDROID_RELEASE_PROCESS.md` for the authoritative staged release procedure. It supersedes the older APK-first instructions in the original candidate notes.
