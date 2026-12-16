# CLEAR Android — automated Google Play Internal Testing release

**Normal installation path:** Google Play Store only. Do not sideload APK files, install Expo Go, or use a development client.

The v1.6.0 Play Internal release is designed as a single tag-triggered pipeline:

1. A release tag is pushed to the exact current main commit.
2. CircleCI runs the web, mobile, financial-security and student-auth-security validation jobs.
3. The release job reads live Google Play version history with the Android Publisher API, compares it with the EAS production remote version counter, checks that no production AAB already exists for this source commit, and runs the static v1.6 release gate.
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

## One-time CircleCI credential configuration

The existing `EXPO_TOKEN` must remain in the restricted CircleCI Context named `clear-eas-release`.

Add one additional environment variable to that same context:

`GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`

This value is the **raw JSON text** of a Google Cloud service-account key. No base64 conversion, PowerShell, terminal, Git clone or local workstation is required.

### Create a separate key for the existing Play service account

Expo stores the key already assigned for Expo Submit encrypted on its servers. That stored key is used by Expo for Play submissions, but it is not provided back as a downloadable private-key file. Keep that Expo credential unchanged. <https://docs.expo.dev/app-signing/security/>

For CircleCI's live version-code read, create a separate JSON key for the **same Google Cloud service account principal** already authorized for the CLEAR Play app:

1. Open the Google Cloud Console in a browser and select the Google Cloud project containing the service account used for CLEAR's Google Play access.
2. Open **IAM & Admin → Service Accounts** and select that existing service account. Verify it is the same principal that has the Android Publisher access used for the CLEAR app.
3. Open its **Keys** tab, choose **Add key → Create new key → JSON**, and download the JSON file. Creating another key for the same service-account principal does not replace or rotate the key already stored in Expo.
4. Keep the downloaded key private. Open the downloaded JSON file in a trusted file viewer on a phone, tablet or computer and copy its complete contents, including the opening and closing braces. A separate workstation is not required. Do not paste it into ChatGPT, email, a public website, or this repository.

The service account must already have access to the CLEAR Android application in Google Play Console and the Android Publisher API permissions required to read the app's tracks, uploaded app bundles and APKs. If the service account does not have that access, add the appropriate Play Console app permission before continuing.

### Save the key in CircleCI using the browser

1. Open the CircleCI web app for the CLEAR organization.
2. Go to **Organization Settings → Contexts → clear-eas-release**.
3. Choose **Add Environment Variable**.
4. Set the name to `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`.
5. Paste the complete raw JSON text as the value and save it.
6. Keep the existing context restricted to the CLEAR project and authorized maintainers. Do not create a public context.

CircleCI injects context variables only into authorized jobs at runtime. The release script parses the JSON in memory, never prints it, exchanges it for a short-lived OAuth token, reads Play state, and deletes its temporary Play inspection edit. The new JSON key is not committed to Git. <https://circleci.com/docs/guides/security/contexts/>

Once the variable is saved, no local development environment is needed. Tell me that the CircleCI variable has been saved; I can verify the merged release configuration and create the `clear-v1.6.0` tag remotely on GitHub. That tag will start the automated validation/build/submission path.


## Upload certificate verification

The approved Google Play **Upload key certificate** SHA-256 fingerprint is stored in mobile/android-upload-certificate.sha256:

C7:16:9C:09:29:34:8A:37:71:A9:61:31:5F:EC:28:86:7C:8A:2D:B4:F1:25:8D:C1:DB:2C:F8:B2:3F:41:C1:A5

The fingerprint is a public certificate identifier, not a private key. Before submission, the EAS workflow downloads the exact AAB and verifies its signature block and certificate fingerprint against this value. The Google Play App Signing certificate is different; compare against the **Upload key certificate**, not the App Signing certificate.

Do not rotate or regenerate the EAS keystore as part of an ordinary release. If the downloaded AAB certificate does not match, the pipeline stops before submission.

## Live version-code and duplicate-build checks

For every tagged release, CircleCI:

1. Authenticates to the Android Publisher API using the restricted service-account secret.
2. Creates a temporary inspection edit and reads all Play tracks, uploaded app bundles and uploaded APKs for the CLEAR package.
3. Calculates the highest uploaded versionCode, then deletes the temporary edit without committing it.
4. Queries the EAS production profile remote versionCode.
5. Refuses to build when the EAS remote counter is behind the highest Play code. It never resets or lowers the EAS counter automatically.
6. Queries EAS for Android production/store builds with the exact release commit SHA. If a build is already queued, running or finished for the tag's source commit, the pipeline stops instead of creating a duplicate AAB.
7. Queries the recent history of the exact EAS release workflow, opens each run's full details, and blocks if any earlier run references the same source SHA. CircleCI serializes release-dispatch jobs so a repeated tag event cannot race the first EAS dispatch.
8. Validates the EAS workflow configuration before dispatching it from the mobile project directory.

The production EAS profile has autoIncrement: true, so a successful new build increments its remote version counter. The android.versionCode in mobile/app.json is only a source fallback while remote version sourcing is active; it is not the release authority.

The previously reported Play versionCode 17 is historical only. The earlier read-only APK build's code 18 was not uploaded to Google Play and is not a Play release. Neither value is used as a live assumption.

## Running the release

After the automation PR is merged and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_B64 has been added to the clear-eas-release context, verify that the release tag has not already been created.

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
- If the Play service-account credential is missing, invalid, or lacks app access, version reconciliation fails closed.
- If the EAS remote version is behind the Play maximum, the build is blocked. Reconcile the counter deliberately before retrying; never lower it.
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
- Live Google Play version reader: scripts/ci/read-google-play-version-codes.mjs
- Static v1.6.0 release safety gate: scripts/ci/android-v16-release-gate.mjs
- EAS build and automatic Internal submission: .eas/workflows/clear-v16-play-internal-aab.yml
- AAB metadata verifier: scripts/verify-android-play-aab.mjs
- AAB Upload key certificate verifier: scripts/verify-android-upload-certificate.mjs
- Approved public Upload key fingerprint: android-upload-certificate.sha256
- EAS build and Play submit profiles: eas.json

**Release rule:** one approved release tag runs CI → live Play/EAS version checks → signed AAB build → AAB metadata and Upload-key verification → Google Play Internal Testing submission. Public Production publishing is never automatic.
