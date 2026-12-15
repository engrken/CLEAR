# CLEAR Android v1.6.0 — release candidate status

**Status:** implementation and CI validation passed; PR ready for review. Not merged, production-deployed, signed for UAT, submitted to Google Play, or published.  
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

## Remaining release gates

1. Review and merge this PR after code review. No merge or production deployment has been performed.
2. Verify the merged commit is the exact successful Vercel Production SHA and confirm Production tenant-database mapping.
3. Confirm the next unused Google Play versionCode and EAS remote build-number state; the source `versionCode: 16` is not evidence that 16 is unused.
4. Run the manual `android-v16-uat-signed-apk.yml` workflow only after the exact SHA/database checks pass. It queues an internal APK, not an AAB.
5. Complete real-device UAT for OTP/auth, roles, tenant isolation, all-period history and cursor pagination, biometric lock, navigation, and the read-only financial boundaries.
6. Only after UAT, verify Play upload signing provenance and prepare a production AAB for a separately approved store release.

**Not completed:** merge, Vercel Production deployment, EAS signed UAT build, Google Play versionCode verification, physical-device UAT, Play AAB signing, and Google Play publication.
