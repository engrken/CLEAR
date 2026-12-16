# CLEAR Android — Google Play Internal Testing Release Process

**Official distribution path:** CircleCI → Expo Workflow → signed Android App Bundle (.aab) → Google Play **Internal testing** → install/update through Google Play.

The supported release path for CLEAR Android is Google Play only. Do not use Expo APK artifacts for normal installation or distribution. The prior v1.6.0 APK workflow is historical and is no longer the CircleCI release target.

## Current release identity

- Expo project: `@rupert2133s-team/clear-mobile`
- EAS project ID: `cfbb6ff9-bf5b-4776-9ec6-0def41a11cb1`
- Android package: `com.rupertbulquerin.clear`
- User-facing app version: `1.6.0`
- Google Play track: `internal`
- Build profile: `play-internal-readonly`
- Output: signed Android App Bundle (`.aab`), not an installable APK
- Submit profile: `play-internal-readonly`
- Submit status: `completed` on the **Internal testing** track only
- Production API: `https://clearsys.vercel.app/api/mobile`
- Release kind: `live-readonly-internal`

The dedicated profile explicitly sets tenant operations and student-roster writes to false. Payment, remittance and generic mobile business writes remain hard-disabled in source; the server continues to enforce its own authorization. Do not use the general `production` profile for this release because it has a different student-roster permission contract.

## Version-code baseline — December 16, 2026

- The previous internal APK build completed successfully as app version `1.6.0`, Android versionCode `18`, from commit `8bab11d15aa1aae3c2af0662f376329f070af311`.
- That APK is **not uploaded to Google Play** and should not be sideloaded for this release process. It did consume EAS remote versionCode 18.
- The previously owner-confirmed Play upload baseline was versionName `1.5.0`, versionCode `17` (November 3, 2026). Recheck **all** Play tracks before each new upload; the prior value is not a permanent source of truth.
- The next AAB is expected to use code `19` if the EAS remote value is still `18` and Play's highest uploaded code is still `17`. This is an expectation, not a hard-coded version. The CircleCI preflight reads the current EAS remote value and requires it to be at least the highest Play code, the local app.json code, and the previously consumed EAS code 18. It refuses to dispatch when the counter is behind.
- EAS uses `cli.appVersionSource=remote` and the Play profile has `autoIncrement=true`. Do not manually reset or lower the counter.

## One-time credentials and account setup

### Expo robot and CircleCI

1. Use the dedicated Expo robot user with the Developer role on `rupert2133s-team` and access to the `clear-mobile` project.
2. In CircleCI Organization Settings → Contexts, use the context named `clear-eas-release`.
3. Store the robot token as `EXPO_TOKEN` in that context. Never add the token to Git, a command argument, a build log, or chat.
4. Restrict context access to the CLEAR project and authorized maintainers.

### Google Play submission service account

Expo Submit needs a Google service-account JSON key assigned to this Android application. This is separate from `EXPO_TOKEN`.

1. Confirm the app `com.rupertbulquerin.clear` exists in Google Play Console.
2. Create or select a Google service account with only the Play Console permissions needed to manage releases on this app's **Internal testing** track.
3. Upload the JSON key in the Expo project dashboard: **Credentials → Android → com.rupertbulquerin.clear → Service credentials → Google service account key for Expo Submit**.
4. Save and assign the key to this app. Do not put this JSON file or its private key in CircleCI, GitHub, or the repository.
5. Before the first release run, verify this credential is present. The CircleCI pipeline requires the explicit `play_internal_service_account_ready=true` confirmation and stops before EAS dispatch when it is false.

Expo Submit uses the service-account key stored by Expo; the non-interactive submit job cannot prompt for a missing key.

## Normal release procedure

1. Merge the reviewed release changes into GitHub `main`. Do not release from a feature branch.
2. In Google Play Console, inspect **Internal testing, Closed testing, Open testing and Production**. Record the highest Android versionCode already uploaded for this package.
3. In CircleCI, select **Trigger Pipeline** on branch `main` and enter:
   - `trigger_android_play_internal=true`
   - `play_highest_version_code=<highest code currently uploaded to any Play track>`
   - `play_internal_service_account_ready=true` only after verifying the Google service-account key is assigned to the Expo app.
4. CircleCI reruns the `web`, `mobile`, `financial-security`, and `student-auth-security` validation jobs. The mobile job also runs `node scripts/verify-play-internal-release.mjs`.
5. The release job verifies:
   - exact clean `main` checkout matching remote `main`;
   - the `EXPO_TOKEN` secret is available;
   - the service-account readiness confirmation is true;
   - the Play highest versionCode input is numeric;
   - current EAS remote versionCode is not behind the Play/local/previous-EAS baseline.
6. Only after those checks does CircleCI dispatch `.eas/workflows/clear-v16-play-internal.yml` on the exact main commit.
7. Expo builds a signed AAB with `play-internal-readonly`. The workflow then pauses at **Approve Google Play Internal Testing submission**.
8. Inspect the EAS build details before approving: app ID, version name/code, AAB artifact, Production API environment, release kind and signing certificate. Approve the workflow to submit that specific build to the Internal testing track. Reject it if any detail is wrong.
9. Wait for Google Play processing. In Play Console, configure the internal tester email list or Google Group and copy the opt-in link.
10. Testers open the opt-in link, join the internal test, then install/update CLEAR from the Google Play Store. No APK download or sideloading is required.

The workflow never submits to the public Production track. Its submit profile uses track `internal` and releaseStatus `completed`, making the approved release available on the internal test track after Play processing. It does not promote the build to production.

## Signing and credential safety

- Preserve the existing EAS Android upload keystore; do not generate, replace, delete or rotate it during this release.
- The previously verified EAS certificate SHA-256 matched the Google Play **Upload key** certificate:
  `C7:16:9C:09:29:34:8A:37:71:A9:61:31:5F:EC:28:86:7C:8A:2D:B4:F1:25:8D:C1:DB:2C:F8:B2:3F:41:C1:A5`.
- Verify the actual AAB build uses the same upload certificate before approving submission. Compare against the Google Play Upload key certificate, not the separate Play App Signing certificate.
- Never commit, display or share Expo tokens, Google service-account JSON, keystores, passwords or private keys.

## Failure and duplicate-build prevention

- A CircleCI validation/preflight failure must stop before EAS workflow dispatch.
- A successful workflow dispatch is not proof of a completed build or Play submission. Inspect each EAS job status.
- If the build succeeds but submission fails, do not start another build. Diagnose the submission/service-account issue and resubmit the **existing build ID** when possible.
- If the workflow is paused for approval, do not dispatch another run. Approve or reject the existing build.
- If status is ambiguous, inspect the Expo workflow run and Google Play Console before any retry. Auto-increment may consume a versionCode even when the final upload fails.
- Ordinary pushes and PRs do not build or submit. The CircleCI pipeline parameter defaults to false.
- The retired APK run and its artifact remain in Expo history for audit purposes; it is not the supported distribution route.

## Related implementation

- CircleCI pipeline: `.circleci/config.yml`
- Expo workflow: `mobile/.eas/workflows/clear-v16-play-internal.yml`
- EAS profiles: `mobile/eas.json`
- Offline profile verifier: `mobile/scripts/verify-play-internal-release.mjs`
- Expo app identity: `mobile/app.json`
- Expo dashboard: [clear-mobile](https://expo.dev/accounts/rupert2133s-team/projects/clear-mobile)
- CircleCI: [CLEAR project](https://app.circleci.com/)

**Operational rule:** Build a store-signed AAB, inspect it, explicitly approve its submission, and distribute only from Google Play Internal testing. Never sideload the internal APK for routine release testing.
