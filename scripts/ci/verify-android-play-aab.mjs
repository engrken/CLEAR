#!/usr/bin/env node
/**
 * Fail-closed pre-submit validation for the exact EAS Android AAB.
 * Does not submit or upload the artifact.
 */
import { readFileSync } from 'node:fs';

const [jsonPath, expectedBuildId, expectedGitSha, highestPlayCodeRaw] = process.argv.slice(2);
const fail = message => {
  console.error(`Google Play Internal submission preflight FAILED: ${message}`);
  process.exit(1);
};

if (!jsonPath || !expectedBuildId || !expectedGitSha || !highestPlayCodeRaw) {
  fail('Usage: node verify-android-play-aab.mjs <build-json> <build-id> <expected-git-sha> <highest-play-version-code>');
}
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(expectedBuildId)) {
  fail('Build ID must be a UUID.');
}
if (!/^[0-9a-f]{40}$/i.test(expectedGitSha)) {
  fail('Expected source commit must be a full 40-character Git SHA.');
}
const highestPlayCode = Number(highestPlayCodeRaw);
if (!Number.isSafeInteger(highestPlayCode) || highestPlayCode < 1) {
  fail('Highest Play-uploaded versionCode must be a positive integer.');
}

let raw;
try {
  raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
} catch {
  fail('EAS build:view did not return valid JSON.');
}
const build = raw?.build ?? raw?.data?.build ?? raw;
if (!build || typeof build !== 'object') fail('EAS build record is missing.');

const status = String(build.status ?? '').toLowerCase();
const platform = String(build.platform ?? '').toLowerCase();
const profile = String(build.buildProfile ?? build.build_profile ?? '');
const distribution = String(build.distribution ?? '').toLowerCase();
const appIdentifier = build.appIdentifier ?? build.app_identifier ?? build.applicationIdentifier;
const appVersion = String(build.appVersion ?? build.app_version ?? '');
const versionCode = Number(build.appBuildVersion ?? build.app_build_version ?? build.versionCode);
const gitSha = String(build.gitCommitHash ?? build.git_commit_hash ?? '').toLowerCase();
const buildId = String(build.id ?? build.buildId ?? build.build_id ?? '');
const artifacts = build.artifacts ?? {};
const artifactUrl = artifacts.applicationArchiveUrl ?? artifacts.buildUrl ?? artifacts.build_url;

const checks = [
  [buildId.toLowerCase() === expectedBuildId.toLowerCase(), 'EAS returned a different build ID.'],
  [status === 'finished', 'Build is not FINISHED.'],
  [platform === 'android', 'Build platform is not Android.'],
  [profile === 'production', 'Build profile is not production.'],
  [distribution === 'store', 'Build distribution is not store.'],
  [appIdentifier === 'com.rupertbulquerin.clear', 'Android application ID does not match CLEAR.'],
  [appVersion === '1.6.0', 'App version is not 1.6.0.'],
  [/^[1-9][0-9]*$/.test(String(versionCode)) && Number.isSafeInteger(versionCode), 'Android versionCode is missing or invalid.'],
  [Number.isSafeInteger(versionCode) && versionCode > highestPlayCode, 'AAB versionCode is not greater than the latest version uploaded to Google Play.'],
  [gitSha === expectedGitSha.toLowerCase(), 'AAB source commit does not match the expected commit.'],
  [typeof artifactUrl === 'string' && /^https:\/\//i.test(artifactUrl), 'EAS application archive URL is missing or not HTTPS.'],
  [/\.aab(?:$|[?#])/i.test(String(artifactUrl ?? '')), 'EAS artifact is not an Android App Bundle (.aab).'],
];
for (const [ok, message] of checks) if (!ok) fail(message);

console.log('PASS: exact EAS build verified for CLEAR Android 1.6.0 Google Play Internal Testing.');
console.log(`Build ID: ${buildId}`);
console.log(`Version code: ${versionCode} (latest uploaded Play code: ${highestPlayCode})`);
console.log(`Source commit: ${gitSha}`);
console.log('Package: com.rupertbulquerin.clear');
console.log('Profile: production | Distribution: store | Platform: Android | Artifact: AAB');
