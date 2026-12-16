# CLEAR Android — Future APK Release Process

**Preferred release path:** CircleCI → EAS Workflows → Expo cloud build → expo.dev artifact.

This is the normal process for future signed Android internal QA/UAT APKs. The maintainer does not need Android Studio, Gradle, or a workstation terminal to compile the APK. CircleCI provides the cloud runner and release gates; Expo EAS performs the Android cloud build and signing.

## Current build contract

- Expo project: `@rupert2133s-team/clear-mobile`
- EAS project ID: `cfbb6ff9-bf5b-4776-9ec6-0def41a11cb1`
- Android package: `com.rupertbulquerin.clear`
- App version name for the v1.6 candidate: `1.6.0`
- EAS profile: `live-readonly-internal`
- Output: internal-distribution APK (not an AAB)
- Production API: `https://clearsys.vercel.app/api/mobile`
- Release kind: `live-readonly-internal`
- Financial and tenant business writes stay disabled by this profile and the existing API/source guards.
- There is no Google Play submission or publication step in this workflow.

## One-time CircleCI / Expo setup

Before the CircleCI release workflow can dispatch EAS:

1. In the Expo account `rupert2133s-team`, create a dedicated robot user with the minimum permissions needed to run EAS Workflows for CLEAR, and create an access token for it.
2. In the CircleCI organization, create a Context named `clear-eas-release`.
3. Add the Expo token as a secret environment variable named exactly `EXPO_TOKEN` in that Context.
4. Restrict access to the Context to the CLEAR project and the maintainers allowed to run releases.
5. Confirm the CircleCI project is connected to GitHub repository `engrken/CLEAR` and that the Expo project can resolve the workflow from GitHub `main`.

Never commit the Expo token, print it in logs, put it in a command-line argument, or share it in chat. Rotate/revoke it through Expo if it is exposed.

## Normal release procedure (no local workstation required)

1. Merge the reviewed Android source/release changes into GitHub `main`. Do not build from a feature branch or an unreviewed commit.
2. Open the CLEAR project in CircleCI and use **Trigger Pipeline** for branch `main`.
3. Set the boolean pipeline parameter `trigger_android_readonly_apk` to `true`. Leave it false/omitted for ordinary CI.
4. The dedicated CircleCI release workflow reruns the existing `web`, `mobile`, `student-auth-security`, and `financial-security` jobs.
5. Only after all four jobs pass, the release job:
   - requires branch `main`;
   - verifies the checked-out Git tree is clean;
   - verifies the checkout SHA equals the current remote `main` HEAD;
   - requires `EXPO_TOKEN` from the `clear-eas-release` Context;
   - runs EAS CLI `28.4.1` on the CircleCI cloud runner against `mobile/.eas/workflows/clear-v16-readonly-apk.yml`, passing `--git-branch main`, the exact commit SHA and the required confirmation input.
6. CircleCI uploads its checked-out source to Expo. Expo runs the workflow and performs the Android build/signing on Expo-hosted workers. No local Gradle or Android Studio build is involved.
7. Monitor the EAS workflow run in the Expo dashboard. Download the resulting APK from the completed workflow/build artifact details at [expo.dev](https://expo.dev/accounts/rupert2133s-team/projects/clear-mobile).
8. Record the workflow run URL/ID, source commit SHA, app version, Android versionCode, APK SHA-256, signing certificate fingerprint, build result and UAT disposition in the release record.

Normal Git pushes do **not** build APKs: the pipeline parameter defaults to `false`. Do not change it to an automatic push trigger without a separate review.

## Version-code control

- EAS is configured with remote app-version sourcing and auto-increment for the `live-readonly-internal` profile. The local `android.versionCode` in `mobile/app.json` is not the authoritative counter when remote versioning is active.
- Before each new release, check Google Play Console for the highest versionCode uploaded to **any** track (internal, closed, open and production), not only the Production track.
- Check the EAS remote value for the same profile:
  `eas build:version:get --platform android --profile live-readonly-internal --json --non-interactive`.
- Ensure the EAS remote value is reconciled to at least the highest Play-uploaded versionCode before a new build. Do not reset or lower the EAS counter.
- With the owner-confirmed Play baseline of versionName `1.5.0`, versionCode `17` (uploaded November 3, 2026), and the EAS counter synchronized to `17` on December 16, 2026, the next auto-incremented build was expected to be code `18`. This is a historical baseline, **not a permanent promise**: another EAS build may already have consumed that number. Recheck both systems before every release.
- Do not manually edit the source `versionCode` as a substitute for checking the remote counter. Use `eas build:version:set` only for an intentional, verified reconciliation.

## Signing and credential safety

- The existing EAS `live-readonly-internal` keystore SHA-256 was inspected and matched the repository's recorded Google Play **Upload key** certificate fingerprint on December 16, 2026.
- Preserve the existing keystore. Do not generate, replace, delete or rotate it as part of ordinary releases.
- The Play Upload key and Play App Signing key are different concepts. For upload-signing verification, compare the EAS build certificate with the Google Play **Upload key certificate**, not the Play App Signing certificate.
- No keystore, private key, password, service-account JSON or Expo token belongs in the repository or CI logs.
- If credentials are rotated, stop the release and complete independent Play/EAS certificate verification before building.

## Post-build UAT and store-release separation

1. Confirm package ID, version name, versionCode, APK type, Production API and release kind from the actual artifact/build metadata.
2. Verify the APK signature and SHA-256. Confirm the signing fingerprint matches the approved Play Upload key.
3. Install only on authorized test devices/accounts. Exercise authentication, role and tenant isolation, read-only views, offline/error behavior and app navigation.
4. Verify that financial posting, payment, remittance, tenant provisioning and other prohibited business writes remain unavailable. Do not perform live financial writes as part of this UAT.
5. Record UAT results and any defects before accepting the build.
6. Google Play AAB preparation, upload and rollout are separate release steps requiring explicit approval. This internal APK workflow must never be treated as Play publication approval.

## Troubleshooting / emergency fallback

- If a CircleCI dispatch job fails, inspect the CircleCI job logs first. Common setup causes are a missing/unauthorized `clear-eas-release` Context, missing `EXPO_TOKEN`, stale main checkout, unavailable Expo account permission, or an Expo workflow validation/preflight error.
- Use the CircleCI cloud runner as the normal trigger. The local EAS CLI command is a maintenance/troubleshooting fallback, not the routine release process.
- If a local fallback is necessary, use the repository's current EAS CLI version, a clean checkout of exact `main`, and the committed workflow file. Do not use an older globally installed EAS CLI that lacks the required Git metadata flags.
- Before retrying any failed/ambiguous request, inspect expo.dev for an existing workflow run. Do not dispatch a duplicate build while the earlier run's state is unknown; remote version auto-increment may consume another code.
- A successful archive upload or workflow dispatch is not proof that the APK build completed. Confirm the final build job succeeded and the APK artifact is present before reporting a release as built.

## Related implementation

- CircleCI release configuration: `.circleci/config.yml`
- Expo workflow: `mobile/.eas/workflows/clear-v16-readonly-apk.yml`
- EAS profiles and remote versioning: `mobile/eas.json`
- Expo project configuration: `mobile/app.json`
- CircleCI automation PR: [#194 — CircleCI to Expo Android release automation](https://github.com/engrken/CLEAR/pull/194)

**Operational rule:** CircleCI orchestrates and gates the release; Expo builds and signs it; expo.dev hosts the workflow history and APK artifact; Google Play publication remains separately and explicitly approved.
