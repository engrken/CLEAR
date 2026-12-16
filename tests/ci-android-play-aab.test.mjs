import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const verifier = join(root, 'scripts/ci/verify-android-play-aab.mjs');
const buildId = '2ce35d4a-5fe9-43db-903a-81387adcf275';
const gitSha = '8bab11d15aa1aae3c2af0662f376329f070af311';

function verify(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clear-play-aab-'));
  const file = join(dir, 'build.json');
  const build = {
    id: buildId,
    status: 'FINISHED',
    platform: 'ANDROID',
    buildProfile: 'production',
    distribution: 'STORE',
    appIdentifier: 'com.rupertbulquerin.clear',
    appVersion: '1.6.0',
    appBuildVersion: '18',
    gitCommitHash: gitSha,
    artifacts: {
      buildUrl: 'https://expo.dev/artifacts/eas/clear-v16-internal.aab'
    },
    ...overrides
  };
  writeFileSync(file, JSON.stringify(build));
  try {
    return execFileSync(process.execPath, [verifier, file, buildId, gitSha, '17'], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('accepts the exact finished CLEAR 1.6.0 production AAB with a new Play versionCode', () => {
  assert.match(verify(), /PASS: exact EAS build verified/);
});

test('rejects builds that have not finished', () => {
  assert.throws(() => verify({ status: 'IN_PROGRESS' }), { status: 1 });
});

test('rejects APK artifacts', () => {
  assert.throws(() => verify({
    artifacts: { buildUrl: 'https://expo.dev/artifacts/eas/clear-v16.apk' }
  }), { status: 1 });
});

test('rejects a build code already used in Google Play', () => {
  assert.throws(() => verify({ appBuildVersion: '17' }), { status: 1 });
});

test('rejects a build from a different source commit', () => {
  assert.throws(() => verify({ gitCommitHash: '144b8e6c3292c75fb160f79c04a818188d902c31' }), { status: 1 });
});

test('rejects the wrong EAS build profile', () => {
  assert.throws(() => verify({ buildProfile: 'live-readonly-internal' }), { status: 1 });
});
