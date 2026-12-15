import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const runGate = (path, phase = [], env = {}) => spawnSync(
  process.execPath,
  [path, ...phase],
  {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8',
    env: { ...process.env, ...env },
  },
);

test('retired v1.5 pre-APK gate rejects a source tree upgraded to v1.6.0', () => {
  const result = runGate('scripts/ci/android-v15-release-gate.mjs');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Android package identity\/versionCode has not been staged for v1\.5\.0/);
});

test('v1.5 production gate remains closed and still requires signed UAT and Play provenance', () => {
  const result = runGate('scripts/ci/android-v15-release-gate.mjs', ['--production'], {
    CLEAR_ANDROID_V15_UAT_APPROVED: 'false',
    CLEAR_ANDROID_V15_ROSTER_UAT_APPROVED: 'false',
    CLEAR_ANDROID_V15_PLAY_VERSIONCODE_CONFIRMED: 'false',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Android v1\.5\.0 production NOT RELEASE-READY/);
  assert.match(result.stderr, /Signed Android v1\.5\.0 device UAT has not been approved/);
  assert.match(result.stderr, /Google Play versionCode and upload signing are not verified/);
  assert.match(result.stderr, /Native roster write UAT against authorized isolated data is not approved/);
});

test('v1.6 pre-APK policy gate accepts the staged read-only Android candidate', () => {
  const result = runGate('scripts/ci/android-v16-release-gate.mjs');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Android v1\.6\.0 pre-apk static safety gate PASSED/);
  assert.doesNotMatch(result.stdout, /financial.*enabled/i);
});

test('v1.6 production gate still requires signed Android, Play provenance and separate roster acceptance', () => {
  const result = runGate('scripts/ci/android-v16-release-gate.mjs', ['--production'], {
    CLEAR_ANDROID_V16_UAT_APPROVED: 'false',
    CLEAR_ANDROID_V16_ROSTER_UAT_APPROVED: 'false',
    CLEAR_ANDROID_V16_PLAY_VERSIONCODE_CONFIRMED: 'false',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Android v1\.6\.0 production NOT RELEASE-READY/);
  assert.match(result.stderr, /Signed Android v1\.6\.0 device UAT has not been approved/);
  assert.match(result.stderr, /Google Play versionCode and upload signing are not verified/);
  assert.match(result.stderr, /Native roster write UAT against authorized isolated data is not approved/);
});
