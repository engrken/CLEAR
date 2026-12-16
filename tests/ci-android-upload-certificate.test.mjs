import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeFingerprint,
  findAabSignerEntries,
} from '../mobile/scripts/verify-android-upload-certificate.mjs';

const approved = 'C7:16:9C:09:29:34:8A:37:71:A9:61:31:5F:EC:28:86:7C:8A:2D:B4:F1:25:8D:C1:DB:2C:F8:B2:3F:41:C1:A5';

test('normalizes the approved SHA-256 upload certificate fingerprint', () => {
  assert.equal(normalizeFingerprint(approved), approved.replaceAll(':', ''));
});

test('rejects malformed or wrong-length fingerprints', () => {
  assert.throws(() => normalizeFingerprint('not-a-fingerprint'), /64 hexadecimal/);
});

test('finds the single AAB signer block and matching signature file', () => {
  const result = findAabSignerEntries([
    'META-INF/MANIFEST.MF',
    'META-INF/CLEAR.RSA',
    'META-INF/CLEAR.SF',
    'base/manifest/AndroidManifest.xml',
  ].join('\n'));
  assert.equal(result.signatureBlock, 'META-INF/CLEAR.RSA');
  assert.equal(result.signatureFile, 'META-INF/CLEAR.SF');
});

test('rejects multiple signing certificate blocks', () => {
  assert.throws(() => findAabSignerEntries([
    'META-INF/CLEAR.RSA', 'META-INF/CLEAR.SF',
    'META-INF/SECOND.RSA', 'META-INF/SECOND.SF',
  ].join('\n')), /exactly one/);
});

test('rejects a signer block without its signature file', () => {
  assert.throws(() => findAabSignerEntries('META-INF/CLEAR.RSA'), /matching META-INF/);
});
