# CLEAR Android release process — paused

**Status as of 2026-12-28: PAUSED.** CircleCI has been retired from this repository until further notice. Do not dispatch, rerun, or rely on any CircleCI workflow. Android build, signing, submission and store release operations are also paused while the current security-development updates are being completed.

## Current release boundary

- Normal installation remains Google Play Store only. Do not sideload APK files or install Expo Go/development clients.
- Do not create or retag `clear-v1.6.0`, invoke the EAS release workflow, start an APK/AAB build, or submit anything to Google Play during this pause.
- The EAS workflow is retained as a **manual-only, disabled-by-process** release artifact. It is not triggered by branch pushes, pull requests or Git tags.
- No v1.6.0 production AAB has been built or submitted according to the last recorded release status. Reconfirm actual Play/EAS state before any future release.
- The last documented Play versionCode baseline was 17 and an earlier read-only APK used code 18 without being uploaded. Treat both as historical records, not as a current release authorization or substitute for checking the current EAS/Play counters at release time.

## Re-enable requirements

The owner must first confirm that all planned security-development updates are complete. Only then:

1. Run the consolidated GitHub Actions validation on the final reviewed source commit. CircleCI is not part of the validation or release path.
2. Review and resolve all required GitHub Actions checks, including web, mobile, financial, tenant-isolation, migration and security checks applicable to the release.
3. Verify the exact current Production API, package/version metadata, current Google Play versionCode, EAS remote version counter, duplicate-build history and approved upload-certificate fingerprint.
4. Reconfirm all mobile write capabilities remain server-authorized and cash-sensitive writes remain disabled.
5. Obtain a separate explicit release approval before any EAS build or Google Play submission. Use only the Internal Testing track unless a distinct future Production release is approved.

## Credential and data safety

Keep Expo and Google Play credentials in their existing provider-managed secret stores. Never copy private keys into the repository, chat, issue comments or build logs. Do not use Production financial data for QA. Use synthetic isolated test data and preserve the existing read-only finance boundary.

No EAS build, submission, deployment or Production database operation is authorized by this document.
