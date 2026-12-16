#!/usr/bin/env node
/**
 * Verify that a downloaded AAB is signed by the approved Google Play Upload key.
 * OpenSSL and unzip are used; no JDK installation is required.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function normalizeFingerprint(value) {
  const normalized = String(value ?? '').replace(/[^a-f0-9]/gi, '').toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(normalized)) {
    throw new Error('SHA-256 upload certificate fingerprint must contain exactly 64 hexadecimal characters.');
  }
  return normalized;
}

export function findAabSignerEntries(zipListing) {
  const entries = String(zipListing).split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  const blocks = entries.filter(value => /^META-INF\/[^/]+\.(?:RSA|DSA|EC)$/i.test(value));
  if (blocks.length !== 1) {
    throw new Error('Expected exactly one AAB signing certificate block; found ' + blocks.length + '.');
  }
  const signatureBlock = blocks[0];
  const signatureFile = signatureBlock.replace(/\.(?:RSA|DSA|EC)$/i, '.SF');
  if (!entries.includes(signatureFile)) {
    throw new Error('AAB signature block has no matching META-INF .SF signature file.');
  }
  return { signatureBlock, signatureFile };
}

export function verifyAndroidUploadCertificate(aabPath, expectedFingerprint) {
  const expected = normalizeFingerprint(expectedFingerprint);
  if (!/\.aab$/i.test(String(aabPath ?? ''))) throw new Error('Downloaded artifact path must end in .aab.');

  const temp = mkdtempSync(join(tmpdir(), 'clear-aab-signature-'));
  try {
    const listing = execFileSync('unzip', ['-Z1', aabPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const { signatureBlock, signatureFile } = findAabSignerEntries(listing);
    const blockPath = join(temp, 'signer.p7');
    const sfPath = join(temp, 'signer.sf');
    const certsPath = join(temp, 'certificates.pem');
    const signerPath = join(temp, 'signer.pem');

    writeFileSync(blockPath, execFileSync('unzip', ['-p', aabPath, signatureBlock], { encoding: 'buffer' }));
    writeFileSync(sfPath, execFileSync('unzip', ['-p', aabPath, signatureFile], { encoding: 'buffer' }));
    execFileSync('openssl', [
      'smime', '-verify', '-binary', '-inform', 'DER', '-in', blockPath,
      '-content', sfPath, '-noverify', '-out', join(temp, 'verified-sf.bin'),
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    execFileSync('openssl', [
      'pkcs7', '-inform', 'DER', '-in', blockPath, '-print_certs', '-out', certsPath,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const certText = readFileSync(certsPath, 'utf8');
    const firstCertificate = certText.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/);
    if (!firstCertificate) throw new Error('AAB signing block did not contain an X.509 certificate.');
    writeFileSync(signerPath, firstCertificate[0] + '\n');
    const fingerprintOutput = execFileSync('openssl', [
      'x509', '-in', signerPath, '-noout', '-fingerprint', '-sha256',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const match = fingerprintOutput.match(/(?:SHA256\s+Fingerprint|sha256\s+Fingerprint)\s*=\s*([A-Fa-f0-9:]+)/i);
    if (!match) throw new Error('OpenSSL did not return the AAB signer SHA-256 fingerprint.');
    const actual = normalizeFingerprint(match[1]);
    if (actual !== expected) throw new Error('AAB signing certificate does not match the approved Google Play Upload key.');
    return { fingerprint: actual, signatureBlock, signatureFile };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , aabPath, expected] = process.argv;
    if (!aabPath || !expected) throw new Error('Usage: node verify-android-upload-certificate.mjs <aab-path> <approved-sha256-fingerprint>');
    const result = verifyAndroidUploadCertificate(aabPath, expected);
    console.log('PASS: Android App Bundle signature and Google Play Upload key certificate verified.');
    console.log('SHA-256: ' + result.fingerprint.match(/.{2}/g).join(':'));
  } catch (error) {
    console.error('AAB upload certificate verification FAILED: ' + error.message);
    process.exitCode = 1;
  }
}
