import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateAndroidPlayAab } from '../mobile/scripts/verify-android-play-aab.mjs';
import { assertNoDuplicatePlayInternalWorkflowRun } from '../scripts/ci/check-eas-workflow-duplicate.mjs';

const buildId = '2ce35d4a-5fe9-43db-903a-81387adcf275';
const gitSha = '8bab11d15aa1aae3c2af0662f376329f070af311';

function fixture(overrides = {}) {
  return {
    id: buildId,
    status: 'FINISHED',
    platform: 'ANDROID',
    buildProfile: 'production',
    distribution: 'STORE',
    appIdentifier: 'com.rupertbulquerin.clear',
    appVersion: '1.6.0',
    appBuildVersion: '19',
    gitCommitHash: gitSha,
    artifacts: { buildUrl: 'https://expo.dev/artifacts/eas/clear-v16-internal.aab' },
    ...overrides,
  };
}

function validate(overrides = {}, extra = {}) {
  return validateAndroidPlayAab(fixture(overrides), {
    expectedBuildId: buildId,
    expectedGitSha: gitSha,
    minimumVersionCode: 19,
    ...extra,
  });
}

test('accepts the exact finished production/store AAB at the computed minimum versionCode', () => {
  const result = validate();
  assert.equal(result.buildId, buildId);
  assert.equal(result.versionCode, 19);
  assert.equal(result.profile, 'production');
});

test('accepts a downloaded local AAB path for artifact-level signature checks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clear-aab-test-'));
  const file = join(dir, 'candidate.aab');
  writeFileSync(file, 'unit-test-placeholder');
  try {
    const result = validate({ artifacts: {} }, { artifactPath: file });
    assert.equal(result.versionCode, 19);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects a build that has not finished', () => {
  assert.throws(() => validate({ status: 'IN_PROGRESS' }), /not FINISHED/);
});

test('rejects APK artifacts', () => {
  assert.throws(() => validate({
    artifacts: { buildUrl: 'https://expo.dev/artifacts/eas/clear-v16.apk' },
  }), /not an Android App Bundle/);
});

test('rejects an AAB below the computed EAS and last-confirmed-Play version floor', () => {
  assert.throws(() => validate({ appBuildVersion: '18' }), /below the minimum/);
});

test('rejects a different source commit', () => {
  assert.throws(() => validate({
    gitCommitHash: '144b8e6c3292c75fb160f79c04a818188d902c31',
  }), /source commit/);
});

test('rejects the wrong EAS build profile', () => {
  assert.throws(() => validate({ buildProfile: 'live-readonly-internal' }), /profile/);
});

test('rejects the wrong Android package', () => {
  assert.throws(() => validate({ appIdentifier: 'com.example.other' }), /application ID/);
});


test('rejects an invalid minimum versionCode', () => {
  assert.throws(() => validate({}, { minimumVersionCode: 0 }), /Minimum Android versionCode is missing or invalid/);
});



const playInternalWorkflowFile = 'clear-v16-play-internal-aab.yml';
const otherRunSha = '144b8e6c3292c75fb160f79c04a818188d902c31';

test('checks project-wide EAS run summaries without requiring a workflow registry entry', () => {
  const runs = [
    {
      id: 'legacy-id-format-is-not-used-for-another-GraphQL-lookup',
      workflowFileName: playInternalWorkflowFile,
      gitCommitHash: otherRunSha,
    },
    {
      id: 'read-only-workflow',
      workflowFileName: 'clear-v16-readonly-apk.yml',
      gitCommitHash: gitSha,
    },
  ];
  assert.equal(assertNoDuplicatePlayInternalWorkflowRun(runs, gitSha), 1);
});

test('rejects a prior Play Internal workflow run for the exact release commit', () => {
  const runs = [{
    id: 'matching-run',
    workflowFileName: playInternalWorkflowFile,
    gitCommitHash: gitSha,
  }];
  assert.throws(
    () => assertNoDuplicatePlayInternalWorkflowRun(runs, gitSha),
    /already exists for this release commit/
  );
});

test('fails closed when a matching Play Internal run has no readable full source SHA', () => {
  const runs = [{
    id: 'uninspectable-run',
    workflowFileName: playInternalWorkflowFile,
    gitCommitHash: null,
  }];
  assert.throws(
    () => assertNoDuplicatePlayInternalWorkflowRun(runs, gitSha),
    /no readable full source SHA; refusing release/
  );
});

test('rejects an unexpected EAS workflow-runs response shape', () => {
  assert.throws(
    () => assertNoDuplicatePlayInternalWorkflowRun({ data: { items: [] } }, gitSha),
    /response shape was unexpected/
  );
});

test('rejects an invalid expected release commit SHA', () => {
  assert.throws(
    () => assertNoDuplicatePlayInternalWorkflowRun([], 'not-a-commit-sha'),
    /full 40-character Git commit hash/
  );
});

test('fails closed when an EAS run record omits its workflow filename', () => {
  assert.throws(
    () => assertNoDuplicatePlayInternalWorkflowRun([{ gitCommitHash: otherRunSha }], gitSha),
    /missing workflowFileName; refusing release/
  );
});

test('accepts the documented wrapped EAS workflow-runs response array', () => {
  const payload = {
    data: {
      runs: [{
        id: 'wrapped-run',
        workflowFileName: playInternalWorkflowFile,
        gitCommitHash: otherRunSha,
      }],
    },
  };
  assert.equal(assertNoDuplicatePlayInternalWorkflowRun(payload, gitSha), 1);
});
