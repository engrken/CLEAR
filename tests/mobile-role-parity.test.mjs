import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESET_ROLE_TABS, parseAllowedTabs } from '../lib/role-permissions.ts';
import { MODULE_CATALOG, grantedModules } from '../mobile/src/lib/module-access.ts';

const source = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('mobile lists every module tab defined in the canonical web admin preset', () => {
  const catalog = MODULE_CATALOG.map((mod) => mod.tab);
  assert.equal(new Set(catalog).size, catalog.length, 'duplicate mobile permission key');
  assert.deepEqual([...catalog].sort(), [...PRESET_ROLE_TABS.admin].sort());
});

test('officer UI is filtered by the server supplied effective tab list', () => {
  assert.deepEqual(grantedModules(['tab-students']).map((mod) => mod.tab), ['tab-students']);
  assert.deepEqual(grantedModules([]), []);
  assert.ok(grantedModules(['tab-overview', 'tab-remittances']).every(
    (module) => ['tab-overview', 'tab-remittances'].includes(module.tab)
  ));
  assert.equal(grantedModules(['not-a-tab']).length, 0);
});

test('custom permissions are sanitized exactly as the web parser requires', () => {
  assert.deepEqual(parseAllowedTabs('["tab-students","tab-students","tab-audit","bad"]'),
    ['tab-students', 'tab-audit']);
  assert.deepEqual(parseAllowedTabs('not json'), []);
  assert.deepEqual(parseAllowedTabs(null), []);
});

test('preset grants are not broadened by Android UI', () => {
  for (const role of ['treasurer', 'auditor', 'viewer']) {
    const modules = grantedModules(PRESET_ROLE_TABS[role]);
    assert.deepEqual(modules.map((mod) => mod.tab).sort(), [...PRESET_ROLE_TABS[role]].sort());
    assert.ok(modules.every((mod) => PRESET_ROLE_TABS.admin.includes(mod.tab)));
  }
});

test('department superadmin label is not converted to a global identity', () => {
  const serializer = source('lib/mobile/serialize.ts');
  assert.ok(serializer.includes("const role = String(user.role || 'viewer').trim().toLowerCase() || 'viewer';"));
  assert.match(serializer, /scope: 'department'/);
  assert.ok(serializer.includes('effectiveTabs(user.role, user.allowedTabs)'));
  const global = source('lib/mobile/global-session.ts');
  // Global authorization is issued only from a verified GlobalIdentity, then
  // persisted with its immutable administrator ID and session version. Each
  // bearer request revalidates those claims and the active DB row inside the
  // separate global-admin transaction; it never calls tenant role serialization.
  assert.match(global, /createGlobalMobileSession\(identity/);
  assert.match(global, /withGlobalAdminContextTransaction\(principalFromIdentity\(identity\)/);
  assert.match(global, /export async function requireGlobalMobileAdmin/);
  assert.match(global, /principalFromSession\(bootstrap\)/);
  assert.match(global, /record\.globalAdminId !== bootstrap\.globalAdminId/);
  assert.match(global, /record\.globalAdminVersion !== bootstrap\.globalAdminVersion/);
  assert.match(global, /admin\.sessionVersion !== record\.globalAdminVersion/);
  assert.match(global, /withGlobalAdminContextTransaction/);
});

test('mobile route guards are server enforced on the appropriate tab', () => {
  const cases = [
    ['app/api/mobile/orgs/[org]/dashboard/route.ts', 'tab-overview'],
    ['app/api/mobile/orgs/[org]/ledger/route.ts', 'tab-overview'],
    ['app/api/mobile/orgs/[org]/remittances/pending/route.ts', 'tab-remittances'],
    ['app/api/mobile/orgs/[org]/remittances/[id]/route.ts', 'tab-remittances'],
  ];
  for (const [path, tab] of cases) {
    assert.ok(source(path).includes(`requireMobileOfficer(req, slug, '${tab}')`), path);
  }
  const tabs = source('mobile/src/app/(officer)/_layout.tsx');
  for (const tab of ['tab-payment', 'tab-remittances', 'tab-students']) {
    assert.ok(tabs.includes(tab), tab);
  }
  assert.match(tabs, /Tabs\.Protected/);
  const root = source('mobile/src/app/_layout.tsx');
  assert.match(root, /tab-remittances/);
});

test('no Android role can enable financial writes by its permissions alone', () => {
  assert.match(source('mobile/src/api/config.ts'), /PAYMENT_WRITES_ENABLED\s*=\s*false/);
  const http = source('mobile/src/api/http.ts');
  assert.match(http, /recordPayment: \(s, p\) => \{\s*if \(!PAYMENT_WRITES_ENABLED\)/);
  assert.match(http, /verifyRemittance: \(s, id, p\) => REMITTANCE_WRITES_ENABLED/);
  assert.match(http, /invalidateRemittance: \(s, id\) => REMITTANCE_WRITES_ENABLED/);
});

test('JIECEP officer path explicitly offers the separate global OTP sign-in', () => {
  const portal = source('mobile/src/app/d/[dept]/index.tsx');
  const officerLogin = source('mobile/src/app/d/[dept]/sign-in.tsx');
  const officerSettings = source('mobile/src/app/(officer)/more.tsx');
  const globalPage = source('mobile/src/app/global/index.tsx');
  assert.match(portal, /router\.push\('\/global\/sign-in'\)/);
  assert.match(portal, /globalSession\s*\?/);
  assert.match(portal, /pathname: '\/global\/tenant\/\[org\]'/);
  assert.match(officerLogin, /Sign in as Global Superadmin/);
  assert.match(officerSettings, /Sign in as Global Administrator/);
  assert.match(globalPage, /Open tenant activity/);
});

test('every mobile global tenant route separately revalidates global admin and allows GET only', () => {
  const guard = source('lib/mobile/global-tenant.ts');
  assert.match(guard, /requireGlobalMobileAdmin\(req\)/);
  assert.match(guard, /withGlobalAdminMobileTenantContextTransaction/);
  assert.doesNotMatch(guard, /requireGlobalMobileTenant/);
  for (const name of ['dashboard', 'students', 'ledger', 'remittances']) {
    const route = source(`app/api/mobile/global/orgs/[org]/${name}/route.ts`);
    assert.match(route, /withGlobalMobileTenantContext\(req, slug,/);
    assert.doesNotMatch(route, /requireGlobalMobileTenant\(req, slug\)/);
    assert.match(route, /export const GET/);
    assert.doesNotMatch(route, /export const (?:POST|PUT|PATCH|DELETE)/);
  }
});
