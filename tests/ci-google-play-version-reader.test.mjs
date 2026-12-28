import test from 'node:test';
import assert from 'node:assert/strict';
import { collectVersionCodes, parseServiceAccountJson } from '../scripts/ci/read-google-play-version-codes.mjs';

test('finds the highest uploaded versionCode across all Play tracks, bundles and APKs', () => {
  const result = collectVersionCodes({
    tracks: [
      { track: 'internal', releases: [{ versionCodes: ['31', '32'], status: 'completed' }] },
      { track: 'closed', releases: [{ versionCodes: ['28'], status: 'completed' }] },
      { track: 'production', releases: [{ versionCodes: ['30'], status: 'completed' }] },
      { track: 'open', releases: [] },
    ],
    bundles: [{ versionCode: 35 }, { versionCode: '34' }],
    apks: [{ versionCode: 33 }],
  });
  assert.equal(result.highestVersionCode, 35);
  assert.equal(result.uploadedVersionCount, 7);
  assert.equal(result.trackCount, 4);
  assert.equal(result.bundleCount, 2);
  assert.equal(result.apkCount, 1);
});

test('fails closed when Google Play returns no uploaded versions', () => {
  assert.throws(() => collectVersionCodes({ tracks: [{ track: 'internal', releases: [] }] }), /no uploaded version codes/);
});

test('fails closed on a malformed versionCode rather than guessing', () => {
  assert.throws(() => collectVersionCodes({
    tracks: [{ track: 'internal', releases: [{ versionCodes: ['0'] }] }],
    bundles: [{ versionCode: 25 }],
  }), /invalid versionCode/);
});

test('fails closed on unsafe integer version codes', () => {
  assert.throws(() => collectVersionCodes({ bundles: [{ versionCode: '9007199254740992' }] }), /unsafe versionCode/);
});

test('parses a raw Google service-account JSON secret for restricted manual release preflight', () => {
  const key = {
    type: 'service_account',
    client_email: 'clear-play-reader@example-project.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nunit-test-only\\n-----END PRIVATE KEY-----\\n',
  };
  assert.deepEqual(parseServiceAccountJson(JSON.stringify(key)), key);
});

test('rejects missing or malformed raw service-account JSON', () => {
  assert.throws(() => parseServiceAccountJson(''), /Missing GOOGLE_PLAY_SERVICE_ACCOUNT_JSON/);
  assert.throws(() => parseServiceAccountJson('{not-json'), /not valid raw JSON/);
});

test('rejects JSON that is not a Google service-account key', () => {
  assert.throws(() => parseServiceAccountJson(JSON.stringify({ client_email: 'x@example.com' })), /missing required service-account fields/);
});
