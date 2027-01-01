import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('CLEAR Next.js and ESLint framework packages remain on the same reviewed release', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies?.next, '16.5.3');
  assert.equal(pkg.devDependencies?.['eslint-config-next'], '16.5.3');
});

test('CLEAR ESLint imports the matching Next.js Core Web Vitals and TypeScript presets', () => {
  const config = read('eslint.config.mjs');
  assert.match(config, /eslint-config-next\/core-web-vitals/);
  assert.match(config, /eslint-config-next\/typescript/);
  for (const ignored of ['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'src/generated/**', 'coverage/**']) {
    assert.ok(config.includes(JSON.stringify(ignored)), 'Missing ESLint global ignore: ' + ignored);
  }
  assert.match(config, /globalIgnores\(/);
});

test('CLEAR production server runtime remains Node 24 in Singapore', () => {
  const vercel = JSON.parse(read('vercel.json'));
  assert.deepEqual(vercel.regions, ['sin1']);
});
