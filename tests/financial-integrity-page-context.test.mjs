import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const schema = readFileSync('prisma/schema.prisma', 'utf8');
const models = [...schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)]
  .filter(([, , body]) => /^\s+organizationId\s+String(?!\?)/m.test(body))
  .map(([, name]) => name[0].toLowerCase() + name.slice(1));
const unscoped = new RegExp(`\\bprisma\\s*\\.\\s*(?:${models.join('|')})\\b|\\(\\s*prisma\\s*[,)]`);

// Department and clearance pages must reach tenant tables through the
// transaction client supplied by withOrganizationContextTransaction.
test('department pages do not query tenant tables on the global client', () => {
  const offenders = ['app/department', 'app/clearance'].flatMap(root =>
    readdirSync(root, { recursive: true })
      .filter(name => String(name).endsWith('page.tsx'))
      .map(name => `${root}/${String(name).replaceAll('\\', '/')}`))
    .filter(path => unscoped.test(readFileSync(path, 'utf8')));
  assert.deepEqual(offenders, []);
});

test('no page opens one context transaction inside another', () => {
  for (const file of ['advances/page.tsx', 'liquidations/page.tsx']) {
    const source = readFileSync(new URL(`../app/department/[department]/(protected)/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /tx =>\s*withOrganizationContextTransaction/);
  }
});
