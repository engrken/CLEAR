# CLEAR Android v1.6.0 — release candidate status

**Status:** source implementation staged for review; not merged, signed, submitted to Google Play, or published.  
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

## Required verification before any build

1. Run the root mobile parity contract: node --experimental-strip-types --test tests/mobile-fund-transfer-history.test.mjs.
2. Run npm run test:mobile-roles at repository root.
3. Run cd mobile && npm ci && npm run typecheck && npm run lint.
4. Run node scripts/ci/android-v16-release-gate.mjs at repository root.
5. Review GitHub/CircleCI checks and resolve any regression.
6. After merge and Production server deployment, use the manual v1.6.0 UAT APK workflow only after verifying the deployed SHA and database mapping. Complete real-device UAT before preparing a Play AAB.

**Not yet verified in this environment:** the full Next.js build, Expo typecheck/lint, CI results, signed APK, Google Play Console versionCode, physical-device UAT, and Google Play release.
