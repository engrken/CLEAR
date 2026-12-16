# CLEAR Android — automated Google Play Internal Testing release

**Normal installation path:** Google Play Store only. Do not sideload APK files, install Expo Go, or use a development client.

The v1.6.0 Play Internal release is designed as a single tag-triggered pipeline:

1. A release tag is pushed to the exact current main commit.
2. CircleCI runs the web, mobile, financial-security and student-auth-security validation jobs.
3. The release job reads the EAS production remote version counter, compares it with the last confirmed Google Play baseline (versionCode 17), computes a minimum next code, checks that no production AAB already exists for this source commit, and runs the static v1.6 release gate. It does not call Google Play APIs or require Play Console access.
4. CircleCI dispatches the EAS workflow for the exact tested commit.
5. Expo builds a signed Android App Bundle (AAB).
6. The EAS submit job downloads and verifies the exact AAB's metadata and its upload certificate.
7. Only after both verifiers pass, Expo Submit uploads that exact AAB to Google Play **Internal Testing**.

Ordinary branch pushes and pull requests do not build or upload Android releases. The tag is the release action. Public Production publication is not part of this workflow and remains a separate future decision.

## Release identity and safety boundary

- Repository: engrken/CLEAR; only the current main commit is eligible.
- Current release tag: clear-v1.6.0.
- Expo project: @rupert2133s-team/clear-mobile.
- EAS project ID: cfbb6ff9-bf5b-4776-9ec6-0def41a11cb1.
- Android package: com.rupertbulquerin.clear.
- App version: 1.6.0.
- Build profile: production.
- Artifact: store-distributed signed AAB.
- Production API: https://clearsys.vercel.app/api/mobile.
- Play destination: internal track using play-internal submission profile (releaseStatus: completed).

The production build profile remains pinned to the production API. Student roster writes are still independently server-authorized and tenant-scoped. Payment, remittance and generic mobile business writes remain hard-disabled. This pipeline cannot publish to the public Production track.

## Credentials — no Google Play Console access required

The restricted CircleCI context `clear-eas-release` only needs the existing `EXPO_TOKEN`.

The Expo Android app already has its Google Play service-account credential configured for Expo Submit. Expo uses that stored credential to upload the signed AAB to the Internal Testing track. CircleCI does not need a separate Google Cloud service-account key or Android Publisher API credential.

**Do not create a Google Cloud key or seek Google Play Console access for this release path.** Keep the existing Expo submission credential unchanged. Never add private keys to GitHub, CircleCI as source files, or ChatGPT.

## Upload certificate verification

The approved Google Play **Upload key certificate** SHA-256 fingerprint is stored in mobile/android-upload-certificate.sha256:

C7:16:9C:09:29:34:8A:37:71:A9:61:31:5F:EC:28:86:7C:8A:2D:B4:F1:25:8D:C1:DB:2C:F8:B2:3F:41:C1:A5

The fingerprint is a public certificate identifier, not a private key. Before submission, the EAS workflow downloads the exact AAB and verifies its signature block and certificate fingerprint against this value. The Google Play App Signing certificate is different; compare against the **Upload key certificate**, not the App Signing certificate.

Do not rotate or regenerate the EAS keystore as part of an ordinary release. If the downloaded AAB certificate does not match, the pipeline stops before submission.

## Version-code and duplicate-build checks

The release developer does not have Google Play Console access, so this workflow cannot inspect live Play version history. The last confirmed Play upload baseline available in the project records is versionCode **17** (versionName 1.5.0, reported uploaded on November 3, 2026). This is a historical floor, not a claim about the current Play maximum.

For every tagged release, CircleCI:

1. Queries the EAS production profile's remote Android versionCode using the existing `EXPO_TOKEN`.
2. Stops if the EAS remote counter is below the last confirmed Play baseline (17); it never lowers or resets the counter automatically.
3. Computes the minimum acceptable AAB versionCode as `max(EAS remote versionCode, 17) + 1`.
4. Queries EAS for Android production/store builds with the exact release commit SHA. If a build is already queued, running or finished for the tag's source commit, the pipeline stops instead of creating a duplicate AAB.
5. Queries the recent history of the exact EAS release workflow, opens each run's full details, and blocks if any earlier run references the same source SHA. CircleCI serializes release-dispatch jobs so a repeated tag event cannot race the first EAS dispatch.
6. Validates the EAS workflow configuration before dispatching it from the mobile project directory.
7. EAS builds with the production profile's `autoIncrement: true`; the pre-submit verifier confirms the actual AAB versionCode meets the computed minimum and the upload-certificate fingerprint matches the previously approved certificate.

The earlier read-only APK build used versionCode 18 but was not uploaded to Google Play. It does not itself consume a Play versionCode. The production remote counter is queried separately; if it is 18, the next AAB is expected to be at least 19.

**Important limitation:** because there is no live Play Console version-history read, this pipeline cannot prove that versionCode 17 is still the latest uploaded version. If another publisher has uploaded a higher code since that baseline, Google Play may reject the AAB as a duplicate or lower version. That rejection does not replace an existing release or publish to the public Production track. Resolving a newer Play version conflict would require an authorized person to reconcile the EAS counter or grant appropriate read access.

## Running the release

After the automation PR is merged, no Google Play or Google Cloud credential setup is required. Verify that the release tag has not already been created and that EXPO_TOKEN remains in the restricted clear-eas-release context.

The tag must point to the exact current main HEAD. From a clean local clone:

~~~powershell
git checkout main
git pull --ff-only origin main
git status --short
git tag -a clear-v1.6.0 -m "CLEAR Android v1.6.0 Google Play Internal release"
git push origin clear-v1.6.0
~~~

Do not push the tag unless the working tree is clean and the CircleCI context variable has been saved. Do not retag a commit or push a second release tag to retry a failed release without first reviewing the existing EAS workflow/build and Google Play submission status.

After the tag is pushed, the intended flow is automatic. CircleCI tests first; then EAS builds, verifies and submits. There is no manual AAB upload or second CircleCI submission trigger.

## Failure handling

- If any CircleCI test fails, no EAS build is dispatched.
- If EXPO_TOKEN is missing or cannot read the EAS production version counter, the release fails before an AAB build.
- If the EAS production counter is below the last confirmed Play baseline (17), the release is blocked. Do not lower it.
- If Google Play reports that the submitted versionCode is already used or too low, do not retry blindly. The current developer account cannot inspect Play Console; authorized access will be needed to identify the current maximum and reconcile the EAS counter.
- If a production/store EAS build already exists for the same tagged commit, the pipeline stops to prevent an accidental duplicate build or upload. Inspect the existing EAS build and submission before any retry.
- If the AAB metadata is wrong, the version code is not new, the source SHA differs, the downloaded file is not an AAB, or the upload certificate does not match, the EAS submit hook fails and does not upload the bundle.
- If Google Play rejects an upload or processing, inspect the exact Expo/Play error before any retry. Do not change the signing key or increment counters speculatively.

## After Google Play accepts the release

1. In Google Play Console, open Testing → Internal testing and ensure the intended tester Google accounts are listed.
2. Open the Internal Testing opt-in link with the same Google account used on the Android phone and join the test.
3. Install or update CLEAR from the Google Play Store.
4. Verify versionName 1.6.0 and the newly assigned versionCode.
5. Complete the normal authentication/OTP, role/tenant isolation, biometric lock, roster authorization, read-only finance, navigation and offline/error UAT checks using approved test records.

Google Play may take time to process a submitted release. Once the internal release is available, installation and updates are through Google Play only.

## Public Production remains separate

Internal Testing is not public Production. This workflow only uses the play-internal submission profile and the internal track. Keep submit.production.android.releaseStatus at draft. A future public rollout requires completed Play-installed UAT, a reviewed release candidate and separate explicit approval.

## Related implementation

- CircleCI tag trigger and version reconciliation: .circleci/config.yml
- Static v1.6.0 release safety gate: scripts/ci/android-v16-release-gate.mjs
- EAS build and automatic Internal submission: .eas/workflows/clear-v16-play-internal-aab.yml
- AAB metadata verifier: scripts/verify-android-play-aab.mjs
- AAB Upload key certificate verifier: scripts/verify-android-upload-certificate.mjs
- Approved public Upload key fingerprint: android-upload-certificate.sha256
- EAS build and Play submit profiles: eas.json

**Release rule:** one approved release tag runs CI → EAS remote-version check against the last confirmed Play baseline → signed AAB build → AAB metadata and Upload-key verification → Google Play Internal Testing submission using the existing Expo credential. No Google Play Console login is required for the developer. Public Production publishing is never automatic.
