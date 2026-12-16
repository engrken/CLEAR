# CLEAR Android — Google Play Internal Testing release process

**Preferred distribution:** Google Play Store only. Do not ask the owner to sideload APKs or install Expo development builds.

The Android release is split into two separately authorized actions:

1. CircleCI → Expo Workflows builds a signed Android App Bundle (AAB) from the production profile. This step does **not** upload anything to Google Play.
2. After the AAB metadata and signing are reviewed, a second, explicitly triggered CircleCI pipeline submits that exact build to the **Google Play Internal Testing** track.

The production track is a separate later release decision. Neither workflow publishes to the public Production track.

## Release identity and build contract

- Repository: `engrken/CLEAR`, release branch: `main` only.
- Expo project: `@rupert2133s-team/clear-mobile`
- EAS project ID: `cfbb6ff9-bf5b-4776-9ec6-0def41a11cb1`
- Android package: `com.rupertbulquerin.clear`
- App version name: `1.6.0`
- EAS Android build profile: `production`
- Artifact: signed Android App Bundle (`.aab`), store distribution.
- Backend: `https://clearsys.vercel.app/api/mobile`
- Build environment: EAS `production`.
- Remote version source: `cli.appVersionSource=remote`; the production build profile auto-increments.
- Release kind: `v16-production`.

The existing production profile is intentionally retained. It is the AAB profile already checked by `scripts/ci/android-v16-release-gate.mjs`; do not substitute the `live-readonly-internal` profile, because that profile produces an APK and is not the Play Store release.

### Runtime permissions and financial boundary

The v1.6 production AAB profile sets:

- `EXPO_PUBLIC_CLEAR_TENANT_OPERATIONS=false`
- `EXPO_PUBLIC_CLEAR_STUDENT_ROSTER_WRITES=true`
- `EXPO_PUBLIC_CLEAR_RELEASE_KIND=v16-production`

Student roster create/update controls remain independently server-authorized and tenant-scoped; this flag does not bypass backend permission checks. The mobile app's payment, remittance and generic business write gates remain hard-disabled. Native tenant-management operations remain disabled in this profile. Financial posting and cashier workflows continue to use the authorized web application.

The separate `live-readonly-internal` profile is an APK-only legacy/manual UAT artifact. It is not the owner's normal release or installation path. The owner has chosen to install Android releases only through Google Play.

## One-time Expo and CircleCI credentials

The CircleCI secret and Google Play service credential are different things:

1. **Expo access token:** a dedicated Expo robot user's token is stored in CircleCI Organization Settings → Contexts → `clear-eas-release` as `EXPO_TOKEN`. Restrict the Context to the CLEAR project and authorized maintainers. Do not put the token in GitHub or command-line arguments.
2. **Google Play service account:** Expo Submit needs a Google service-account JSON key with access to this Android app in Google Play Console. In Expo project settings, open Credentials → Android → `com.rupertbulquerin.clear` → Service credentials and add/assign the key for Google Play submissions. Expo stores this credential; do not commit the JSON file or add it to the repository.
3. **Android upload keystore:** preserve the existing EAS-managed keystore. Before the Play AAB build, verify its SHA-256 certificate is still the approved Google Play **Upload key** certificate:
   `C7:16:9C:09:29:34:8A:37:71:A9:61:31:5F:EC:28:86:7C:8A:2D:B4:F1:25:8D:C1:DB:2C:F8:B2:3F:41:C1:A5`.

The Google Play App Signing certificate is a different certificate. Compare the EAS build upload certificate with the Play Console **Upload key certificate**, not the Play App Signing certificate. The CircleCI build parameter `confirm_play_upload_key_match` must remain false until the owner has checked that fingerprint. If the credential has changed or does not match, stop; do not regenerate/rotate keys during an ordinary release.

## Version-code reconciliation — required before every AAB build

1. In Google Play Console, inspect the highest Android `versionCode` uploaded to **any** track: Internal, Closed, Open and Production. Do not look only at Production.
2. From the mobile directory, inspect the EAS remote value for the same AAB profile:

   ```powershell
   npx eas-cli@28.4.1 build:version:get --platform android --profile production --json --non-interactive
   ```

3. The CircleCI preflight repeats this EAS query and compares it with the Play Console value supplied in `play_highest_version_code`. It refuses to build if the EAS remote value is behind Play.
4. Because `autoIncrement=true`, the next AAB build increments the current EAS production version. Do not reset or lower the remote counter. If it is behind the Play maximum, reconcile it deliberately through the approved EAS version command before trying again.
5. `mobile/app.json` currently contains a source `android.versionCode` value of 16. It is **not authoritative** while remote version sourcing is active.

The previously reported Play baseline was versionCode 17 (versionName 1.5.0, uploaded November 3, 2026). Treat that as historical only. Recheck Play Console immediately before a new build; never assume 17 is still the maximum.

The earlier v1.6.0 read-only APK build used the `live-readonly-internal` profile and produced code 18. It was **not uploaded to Google Play** and is not the Play release artifact. Query the `production` profile's remote version independently; do not infer it from the APK build.

## Stage A — build the AAB, with no Play upload

1. Merge the reviewed release automation to `main`.
2. Open the CLEAR CircleCI project and choose **Trigger Pipeline** on branch `main`.
3. Set:
   - `trigger_android_play_internal_aab = true`
   - `play_highest_version_code = <latest versionCode uploaded to any Google Play track>`
   - `confirm_play_upload_key_match = true` only after checking the EAS keystore fingerprint against the Play Upload key certificate.
   - Keep `trigger_android_readonly_apk` and `submit_android_play_internal` false.
4. CircleCI runs the existing `web`, `mobile`, `financial-security` and `student-auth-security` validations. The release job verifies the exact clean `main` HEAD, Expo access token, current EAS remote version, the Play version maximum and the v1.6 static release gate.
5. CircleCI dispatches `mobile/.eas/workflows/clear-v16-play-internal-aab.yml` using EAS CLI `28.4.1` and the exact tested `main` commit.
6. Expo Workflows builds the AAB using the existing `production` profile. The workflow contains only a build job. It does **not** submit to Google Play, create a Play release, or publish anything.

Do not trigger both the old APK pipeline and the Play AAB pipeline together. EAS uses a shared concurrency group to serialize Android builds and protect the remote version counter.

## Stage B — inspect the AAB before submission

From the completed EAS workflow/build details, record and verify:

- Build job status is `SUCCESS` / `FINISHED`.
- Android package is `com.rupertbulquerin.clear`.
- App version is `1.6.0`.
- Artifact is an AAB, not an APK.
- Build profile is `production`, distribution is `store`, and API URL is the pinned Production API.
- `appBuildVersion` is greater than the highest Play-uploaded versionCode.
- Git commit is the exact approved `main` source revision.
- Build signing certificate SHA-256 matches the approved Play Upload key fingerprint above.

A project fingerprint/hash is not an APK/AAB signing certificate fingerprint. Verify the artifact's signing information or the EAS Android credentials; do not mistake the Expo fingerprint hash for the upload certificate.

No new build is needed merely to inspect a completed artifact. Never dispatch another build while the first run's final status or artifact is unknown.

## Stage C — separately submit the verified build to Internal Testing

Only after the AAB is verified and the owner chooses to submit it:

1. Open CircleCI → Trigger Pipeline on `main`.
2. Set:
   - `submit_android_play_internal = true`
   - `android_aab_build_id = <exact verified EAS AAB build ID>`
   - `android_aab_expected_git_sha = <full 40-character Git SHA reported by that AAB build>`
   - `play_highest_version_code = <latest versionCode currently uploaded to any Play track>`
   - Keep `trigger_android_readonly_apk` and `trigger_android_play_internal_aab` false.
3. CircleCI reruns the four required validation jobs, verifies current clean `main`, obtains `eas build:view --json` for the selected ID and runs `scripts/ci/verify-android-play-aab.mjs`. This fails closed unless the exact build ID is FINISHED, Android, profile `production`, store distribution, package `com.rupertbulquerin.clear`, app version `1.6.0`, AAB artifact URL, expected source SHA, and versionCode greater than the latest Play-uploaded code.
4. Only after this metadata verifier passes does the job call `eas submit` with the dedicated `play-internal` submission profile.
5. The submission profile targets only `track: internal` with `releaseStatus: completed`. This makes the submitted version available on the Internal Testing track; it does not publish to the Production track.
6. Confirm the submission succeeded in Expo and Google Play Console. If Google Play rejects it, stop and review the exact console/Expo error; do not change signing keys or version codes speculatively.

The submission job requires the Google service-account key to have already been assigned to the Expo app's Android credentials. A working `EXPO_TOKEN` alone does not provide Google Play upload authorization.

## Install and test through Google Play only

1. In Google Play Console, open Testing → Internal testing and add the intended tester Google account(s).
2. Copy the Internal Testing opt-in link and open it while signed in to the same Google account on the phone.
3. Join the test, then install/update CLEAR from the Google Play Store page.
4. Check the installed app's versionName and versionCode in Android App Info.
5. Perform role/tenant isolation, OTP/authentication, navigation, biometric lock, student roster permission, financial read-only and error/offline regression checks. Use only approved test records; do not post or reconcile real financial transactions as part of UAT.
6. Record acceptance or defects before considering a Production rollout.

Do not ask the owner to enable unknown-app installation, sideload the Expo APK, install Expo Go, or use a development client.

## Production release remains separate

The Internal Testing submission is for controlled Google Play testing only. It does not approve public rollout. A later Production promotion requires the existing v1.6 production gate, successful Play-installed device UAT, version/signing verification and explicit owner approval. Keep the `submit.production` profile at `releaseStatus: draft`; never automatically publish to the Production track.

## Operational safeguards

- Normal Git pushes keep all Android release pipeline parameters false; no build or submission occurs automatically.
- Never put Expo tokens, Google service-account JSON, keystores, passwords or private keys in GitHub, CircleCI logs or ChatGPT.
- Before retrying a failed or ambiguous build/submission, inspect Expo and Play Console for an existing build/submission. Do not duplicate an AAB upload.
- CircleCI is the gated trigger and validation runner; Expo builds and signs the artifact; Expo Submit uploads the explicitly selected build; Google Play serves installations to testers.
- No Prisma migration, Neon database operation, Vercel Preview deployment or financial business write is part of this Android release workflow.

## Related files

- EAS profiles and submission targets: `mobile/eas.json`
- Build-only Play Internal workflow: `mobile/.eas/workflows/clear-v16-play-internal-aab.yml`
- Legacy APK workflow (not the owner's normal install path): `mobile/.eas/workflows/clear-v16-readonly-apk.yml`
- CircleCI build and submission gates: `.circleci/config.yml`
- Static release contract: `scripts/ci/android-v16-release-gate.mjs`
- Expo project identity: `mobile/app.json`

**Release rule:** build an AAB first, inspect it, then separately submit that exact build to Google Play Internal Testing. Production publication is always a separate approval.
