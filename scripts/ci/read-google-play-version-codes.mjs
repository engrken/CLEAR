#!/usr/bin/env node
/**
 * Read the highest versionCode currently present in Google Play for CLEAR.
 * Creates a temporary Android Publisher edit only to read current uploaded state.
 * The edit is always deleted and is never committed.
 */
import { createSign } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const PACKAGE_NAME = 'com.rupertbulquerin.clear';
const API_ROOT = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

function encodeBase64Url(value) {
  return Buffer.from(value).toString('base64url');
}

export function collectVersionCodes({ tracks = [], bundles = [], apks = [] } = {}) {
  const codes = [];
  const addCode = (raw, source) => {
    const value = String(raw ?? '');
    if (!/^[1-9][0-9]*$/.test(value)) {
      throw new Error('Google Play returned an invalid versionCode in ' + source + '.');
    }
    const code = Number(value);
    if (!Number.isSafeInteger(code) || code < 1) {
      throw new Error('Google Play returned an unsafe versionCode in ' + source + '.');
    }
    codes.push(code);
  };

  for (const track of tracks) {
    for (const release of track?.releases ?? []) {
      for (const versionCode of release?.versionCodes ?? []) {
        addCode(versionCode, 'track ' + (track?.track ?? 'unknown'));
      }
    }
  }
  for (const bundle of bundles) addCode(bundle?.versionCode, 'uploaded app bundle');
  for (const apk of apks) addCode(apk?.versionCode, 'uploaded APK');

  if (codes.length === 0) {
    throw new Error('Google Play returned no uploaded version codes; refusing to guess the next code.');
  }
  return {
    highestVersionCode: Math.max(...codes),
    uploadedVersionCount: codes.length,
    trackCount: tracks.length,
    bundleCount: bundles.length,
    apkCount: apks.length,
  };
}

function makeAssertion(serviceAccount, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (serviceAccount?.type !== 'service_account' ||
      typeof serviceAccount.client_email !== 'string' ||
      typeof serviceAccount.private_key !== 'string') {
    throw new Error('The Google Play service-account JSON is missing required service-account fields.');
  }
  const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = encodeBase64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const unsigned = header + '.' + payload;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return unsigned + '.' + signer.sign(serviceAccount.private_key).toString('base64url');
}

async function responseJson(response, action) {
  const body = await response.text();
  let parsed = {};
  if (body) {
    try { parsed = JSON.parse(body); } catch { /* Keep diagnostics generic. */ }
  }
  if (!response.ok) {
    const message = typeof parsed?.error?.message === 'string'
      ? parsed.error.message.slice(0, 240)
      : 'no further details';
    throw new Error(action + ' failed with HTTP ' + response.status + ': ' + message);
  }
  return parsed;
}

async function getAccessToken(serviceAccount) {
  const assertion = makeAssertion(serviceAccount);
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const token = await responseJson(response, 'Google OAuth token exchange');
  if (typeof token.access_token !== 'string' || token.access_token.length < 20) {
    throw new Error('Google OAuth did not return a usable access token.');
  }
  return token.access_token;
}

async function playApi(accessToken, path, method = 'GET', body) {
  const response = await fetch(API_ROOT + path, {
    method,
    headers: {
      authorization: 'Bearer ' + accessToken,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (method === 'DELETE' && response.status === 204) return {};
  return responseJson(response, 'Google Play ' + method + ' ' + path);
}

export function parseServiceAccountJson(serviceAccountJson) {
  if (typeof serviceAccountJson !== 'string' || serviceAccountJson.trim() === '') {
    throw new Error('Missing GOOGLE_PLAY_SERVICE_ACCOUNT_JSON in the restricted, manually approved release-operator context.');
  }
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(serviceAccountJson);
  } catch {
    throw new Error('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not valid raw JSON.');
  }
  if (serviceAccount?.type !== 'service_account' ||
      typeof serviceAccount.client_email !== 'string' ||
      typeof serviceAccount.private_key !== 'string') {
    throw new Error('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is missing required service-account fields.');
  }
  return serviceAccount;
}

export async function readGooglePlayVersionCodes(serviceAccountJson) {
  const serviceAccount = parseServiceAccountJson(serviceAccountJson);
  const token = await getAccessToken(serviceAccount);
  const appPath = '/applications/' + encodeURIComponent(PACKAGE_NAME);
  const edit = await playApi(token, appPath + '/edits', 'POST', {});
  if (typeof edit.id !== 'string' || edit.id.length === 0) {
    throw new Error('Google Play did not create a temporary inspection edit.');
  }

  let readResult;
  let primaryError;
  try {
    const editPath = appPath + '/edits/' + encodeURIComponent(edit.id);
    const results = await Promise.allSettled([
      playApi(token, editPath + '/tracks'),
      playApi(token, editPath + '/bundles'),
      playApi(token, editPath + '/apks'),
    ]);
    const rejected = results.find(result => result.status === 'rejected');
    if (rejected) throw rejected.reason;
    const [trackResult, bundleResult, apkResult] = results.map(result => result.value);
    readResult = collectVersionCodes({
      tracks: trackResult.tracks ?? [],
      bundles: bundleResult.bundles ?? [],
      apks: apkResult.apks ?? [],
    });
  } catch (error) {
    primaryError = error;
  }

  let cleanupError;
  try {
    await playApi(token, appPath + '/edits/' + encodeURIComponent(edit.id), 'DELETE');
  } catch (error) {
    cleanupError = error;
  }
  if (cleanupError) {
    throw new Error('Could not delete the temporary Google Play inspection edit (' + cleanupError.message + '). Stop and inspect Play Console before retrying.');
  }
  if (primaryError) throw primaryError;
  return { packageName: PACKAGE_NAME, ...readResult };
}

async function main() {
  const result = await readGooglePlayVersionCodes(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON);
  process.stdout.write(JSON.stringify(result) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Google Play version preflight failed: ' + error.message);
    process.exitCode = 1;
  });
}
