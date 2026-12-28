import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('CLEAR web and database validation workflows use the Vercel Node 24 runtime', () => {
  const release = read('.github/workflows/clear-github-release-checks.yml');
  const webJob = release.split('\n  mobile:\n')[0];
  assert.match(webJob, /node-version:\s*'24'/);
  const mobileJob = release.split('\n  mobile:\n')[1] ?? '';
  assert.match(mobileJob, /node-version:\s*'22'/,
    'The separately maintained Expo/mobile toolchain remains on Node 22.');

  for (const workflow of [
    '.github/workflows/financial-actions-integration.yml',
    '.github/workflows/student-clearance-runtime.yml',
    '.github/workflows/prisma-migration-rehearsal.yml',
  ]) {
    const source = read(workflow);
    assert.match(source, /node-version:\s*'24'/, workflow + ' must use Node 24.');
    assert.doesNotMatch(source, /node-version:\s*'22'/, workflow + ' must not use Node 22.');
  }

  const timeChecks = read('.github/workflows/manila-time-checks.yml');
  const timeVersions = [...timeChecks.matchAll(/node-version:\s*'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(timeVersions, ['24', '24', '24'],
    'Type/time, isolated Next.js build and migration rehearsal jobs must all use Node 24.');
});
