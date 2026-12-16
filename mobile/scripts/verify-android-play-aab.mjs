#!/usr/bin/env node
/**
 * Fail-closed validation of the exact Android AAB before Google Play submission.
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function validateAndroidPlayAab(build, {
  expectedBuildId,
  expectedGitSha,
  minimumVersionCode,
  artifactPath,
}) {
  const status = String(build?.status ?? '').toLowerCase();
  const platform = String(build?.platform ?? '').toLowerCase();
  const profile = String(build?.buildProfile ?? build?.build_profile ?? '');
  const distribution = String(build?.distribution ?? '').toLowerCase();
  const appIdentifier = build?.appIdentifier ?? build?.app_identifier ?? build?.applicationIdentifier;
  const appVersion = String(build?.appVersion ?? build?.app_version ?? '');
  const versionCode = Number(build?.appBuildVersion ?? build?.app_build_version ?? build?.versionCode);
  const gitSha = String(build?.gitCommitHash ?? build?.git_commit_hash ?? '').toLowerCase();
  const buildId = String(build?.id ?? build?.buildId ?? build?.build_id ?? '');
  const artifacts = build?.artifacts ?? {};
  const artifactUrl = artifacts.applicationArchiveUrl ?? artifacts.buildUrl ?? artifacts.build_url;
  const localAab = typeof artifactPath === 'string' && artifactPath.trim() !== ''
    ? artifactPath.trim()
    : null;

  const checks = [
    [buildId.toLowerCase() === expectedBuildId.toLowerCase(), 'EAS returned a different build ID.'],
    [status === 'finished', 'Build is not FINISHED.'],
    [platform === 'android', 'Build platform is not Android.'],
    [profile === 'production', 'Build profile is not production.'],
    [distribution === 'store', 'Build distribution is not store.'],
    [appIdentifier === 'com.rupertbulquerin.clear', 'Android application ID does not match CLEAR.'],
    [appVersion === '1.6.0', 'App version is not 1.6.0.'],
    [/^[1-9][0-9]*$/.test(String(versionCode)) && Number.isSafeInteger(versionCode), 'Android versionCode is missing or invalid.'],
    [Number.isSafeInteger(minimumVersionCode) && minimumVersionCode > 0, 'Minimum Android versionCode is missing or invalid.'],
    [Number.isSafeInteger(versionCode) && Number.isSafeInteger(minimumVersionCode) && versionCode >= minimumVersionCode, 'AAB versionCode is below the minimum computed from EAS remote versioning and the last confirmed Play baseline.'],
    [gitSha === expectedGitSha.toLowerCase(), 'AAB source commit does not match the tagged source commit.'],
    [localAab ? (existsSync(localAab) && /\.aab$/i.test(localAab)) : (typeof artifactUrl === 'string' && /^https:\/\//i.test(artifactUrl) && /\.aab(?:$|[?#])/i.test(artifactUrl)), 'AAB artifact is missing, not local, or not an Android App Bundle.'],
  ];
  const failed = checks.filter(([ok]) => !ok).map(([, message]) => message);
  if (failed.length) throw new Error(failed.join(' '));
  return { buildId, versionCode, gitSha, appIdentifier, appVersion, profile, distribution };
}

function main() {
  const [jsonPath, expectedBuildId, expectedGitSha, minimumVersionCodeRaw, artifactPath] = process.argv.slice(2);
  if (!jsonPath || !expectedBuildId || !expectedGitSha || !minimumVersionCodeRaw) {
    throw new Error('Usage: node verify-android-play-aab.mjs <build-json> <build-id> <expected-git-sha> <minimum-version-code> [downloaded-aab-path]');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(expectedBuildId)) {
    throw new Error('Build ID must be a UUID.');
  }
  if (!/^[0-9a-f]{40}$/i.test(expectedGitSha)) {
    throw new Error('Expected source commit must be a full 40-character Git SHA.');
  }
  const minimumVersionCode = Number(minimumVersionCodeRaw);
  if (!Number.isSafeInteger(minimumVersionCode) || minimumVersionCode < 1) {
    throw new Error('Minimum Android versionCode must be a positive integer.');
  }
  const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const build = raw?.build ?? raw?.data?.build ?? raw;
  const result = validateAndroidPlayAab(build, {
    expectedBuildId, expectedGitSha, minimumVersionCode, artifactPath,
  });
  console.log('PASS: exact EAS build verified for CLEAR Android 1.6.0 Google Play Internal Testing.');
  console.log('Build ID: ' + result.buildId);
  console.log('Version code: ' + result.versionCode + ' (minimum required for this release: ' + minimumVersionCode + ')');
  console.log('Source commit: ' + result.gitSha);
  console.log('Package: ' + result.appIdentifier);
  console.log('Profile: production | Distribution: store | Platform: Android | Artifact: AAB');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) {
    console.error('Google Play Internal submission preflight FAILED: ' + error.message);
    process.exitCode = 1;
  }
}
