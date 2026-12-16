// Offline verifier for the official CLEAR v1.6.0 Play Internal read-only release.
// Does not contact Expo, Google Play, Vercel, or Production and never starts a build.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = (p) => readFileSync(resolve(root, p), 'utf8');
const eas = JSON.parse(load('eas.json'));
const app = JSON.parse(load('app.json')).expo;
const profile = eas.build?.['play-internal-readonly'];
const submit = eas.submit?.['play-internal-readonly']?.android;
const canonical = 'https://clearsys.vercel.app/api/mobile';

assert.equal(app.version, '1.6.0', 'Expected user-facing app version 1.6.0');
assert.equal(app.android.package, 'com.rupertbulquerin.clear', 'Google Play application ID must not change');
assert.equal(app.owner, 'rupert2133s-team', 'Expo owner must not change');
assert.equal(eas.cli?.appVersionSource, 'remote', 'EAS remote version source must remain authoritative');

assert.ok(profile, 'Dedicated Play read-only AAB profile is required');
assert.equal(profile.distribution, 'store', 'Play release must use store distribution');
assert.equal(profile.environment, 'production', 'Play release must use the Production environment');
assert.equal(profile.android?.buildType, 'app-bundle', 'Google Play submission requires an AAB');
assert.equal(profile.autoIncrement, true, 'Remote Android versionCode must auto-increment');
assert.equal(profile.env?.EXPO_PUBLIC_API_URL, canonical, 'The app must use the canonical Production API');
assert.equal(profile.env?.EXPO_PUBLIC_CLEAR_TENANT_OPERATIONS, 'false', 'Tenant operations must remain disabled');
assert.equal(profile.env?.EXPO_PUBLIC_CLEAR_STUDENT_ROSTER_WRITES, 'false', 'Student roster writes must remain disabled');
assert.equal(profile.env?.EXPO_PUBLIC_CLEAR_RELEASE_KIND, 'live-readonly-internal', 'Release kind must invoke the runtime read-only guard');

assert.equal(submit?.track, 'internal', 'Only the Google Play Internal testing track is allowed');
assert.equal(submit?.releaseStatus, 'completed', 'Internal testers need an active, completed internal-track release');
assert.equal(eas.submit?.production?.android?.releaseStatus, 'draft', 'Do not alter the separate production submit profile');

const config = load('src/api/config.ts');
assert.match(config, /export const PAYMENT_WRITES_ENABLED = false;/);
assert.match(config, /export const REMITTANCE_WRITES_ENABLED = false;/);
assert.match(config, /export const MOBILE_BUSINESS_WRITES_ENABLED = false;/);
assert.match(config, /STUDENT_ROSTER_WRITES_ENABLED = process\.env\.EXPO_PUBLIC_CLEAR_STUDENT_ROSTER_WRITES === 'true'/);
assert.match(config, /releaseKind === 'live-readonly-internal'/);
assert.match(config, /apiUrl !== PROD_URL/);
assert.match(config, /TENANT_OPERATIONS_ENABLED !== false/);

const workflow = load('.eas/workflows/clear-v16-play-internal.yml');
assert.match(workflow, /workflow_dispatch:/, 'Play release must be manually dispatched');
assert.doesNotMatch(workflow, /^\s+(?:push|pull_request|schedule):/m, 'No automatic store releases');
assert.match(workflow, /SUBMIT_CLEAR_V16_TO_PLAY_INTERNAL/, 'Require explicit workflow confirmation');
assert.match(workflow, /profile: play-internal-readonly/, 'Build the dedicated read-only store profile');
assert.match(workflow, /type: require-approval/, 'Require human approval after inspecting the AAB');
assert.match(workflow, /type: submit/, 'Use Expo Submit for Google Play');
assert.match(workflow, /params:\s*\n\s+profile: play-internal-readonly/, 'Submit the approved build with the dedicated Play profile');
assert.match(workflow, /build_id:.*needs\.build_android\.outputs\.build_id/, 'Submit the same AAB that passed the approval gate');

const circle = readFileSync(resolve(root, '../.circleci/config.yml'), 'utf8');
assert.match(circle, /trigger_android_play_internal/, 'CircleCI must expose the manual Play release trigger');
assert.doesNotMatch(circle, /trigger_android_readonly_apk/, 'The CircleCI APK release trigger must be retired');
assert.match(circle, /play_highest_version_code/, 'Require current highest Play versionCode input');
assert.match(circle, /play_internal_service_account_ready/, 'Require Google Play service-account readiness confirmation');
assert.match(circle, /build:version:get/, 'Check EAS remote version before dispatch');
assert.match(circle, /clear-v16-play-internal\.yml/, 'Dispatch the Play AAB workflow');
assert.match(circle, /context: clear-eas-release/, 'Use the restricted Expo token context');

console.log('PASS: CLEAR v1.6.0 Play Internal release uses a signed read-only Production AAB, approved internal-track submission, and pre-build version/credential gates.');
