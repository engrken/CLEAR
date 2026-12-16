import test from 'node:test';
import assert from 'node:assert/strict';
import { collectVersionCodes } from '../scripts/ci/read-google-play-version-codes.mjs';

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
