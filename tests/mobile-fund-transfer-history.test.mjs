import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODULE_CATALOG } from '../mobile/src/lib/module-access.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('all-period fund movement history remains tenant-scoped and role-checked', () => {
  const route = read('app/api/mobile/orgs/[org]/realign-review/route.ts');
  assert.match(route, /requireMobileOfficer\(req,slug,'tab-transfer'\)/);
  assert.match(route, /q\.get\('scope'\)/);
  assert.match(route, /scopeRaw!=='active'&&scopeRaw!=='all'/);
  assert.match(route, /organizationId:org\.id/);
  assert.match(route, /academicYear:org\.activeAy,term:org\.activeTerm/);
  assert.match(route, /cursor\.scope!==scope/);
  assert.match(route, /cursor\.org!==org/);
  assert.match(route, /Number\(raw\)>40/);
  assert.match(route, /orderBy:\[\{timestamp:'desc'\},\{id:'desc'\}\]/);
  assert.match(route, /academicYear:true,term:true/);
  assert.match(route, /toCentavos\(row\.amount\)/);
  assert.match(route, /split\('\[\[CLEAR_ROLLOVER_V2:'/);
  assert.doesNotMatch(route, /prisma\.fundTransfer\.(create|update|upsert|delete)/);
  assert.doesNotMatch(route, /encodedBy/);
});

test('mobile transfer screen supports both scopes and cursor pagination without write actions', () => {
  const screen = read('mobile/src/app/(officer)/realign-review.tsx');
  const client = read('mobile/src/api/http.ts');
  const types = read('mobile/src/api/types.ts');
  assert.match(screen, /Current period/);
  assert.match(screen, /All periods/);
  assert.match(screen, /api\.getRealignmentReview\(session,undefined,scope\)/);
  assert.match(screen, /api\.getRealignmentReview\(session,cursor,scope\)/);
  assert.match(screen, /item\.academicYear/);
  assert.match(screen, /item\.term/);
  assert.match(screen, /Load more transfer records/);
  assert.match(client, /query:\{scope,cursor,limit:25\}/);
  assert.match(types, /scope:'active_period'\|'all_periods'/);
  assert.doesNotMatch(screen, /transferFunds\(|carryOverPreviousPeriod\(|reverseRollover\(/);
});

test('new web workflows are visible but clearly web-only and remain behind server grants', () => {
  const arrears = MODULE_CATALOG.find(row => row.tab === 'tab-reports')?.webLinks?.find(row => row.id === 'arrears-reconciliation');
  const cashier = MODULE_CATALOG.find(row => row.tab === 'tab-payment')?.webLinks?.find(row => row.id === 'cashier-safekeeping');
  assert.equal(MODULE_CATALOG.find(row => row.webLinks?.some(link => link.id === 'arrears-reconciliation'))?.tab, 'tab-reports');
  assert.equal(arrears?.availability, 'web-only');
  assert.equal(arrears?.webPath, '/arrears-reconciliation');
  assert.equal(MODULE_CATALOG.find(row => row.webLinks?.some(link => link.id === 'cashier-safekeeping'))?.tab, 'tab-payment');
  assert.equal(cashier?.availability, 'web-only');
  assert.equal(cashier?.webPath, '/cashier-remittance');
  const ui = read('mobile/src/app/(officer)/more.tsx');
  assert.match(ui, /grantedModules\(session\.officer\.allowedTabs\)/);
  assert.match(ui, /link\.id/);
  assert.match(ui, /link\.webPath/);
  assert.match(ui, /openDepartmentModule\(session\.org\.subdomain, m\.webPath!\)/);
  const config = read('mobile/src/api/config.ts');
  const mobileLinks = read('mobile/src/lib/links.ts');
  const serverHandoff = read('lib/mobile/web-handoff-issue.ts');
  assert.match(config, /PAYMENT_WRITES_ENABLED = false/);
  assert.match(config, /REMITTANCE_WRITES_ENABLED = false/);
  assert.match(config, /MOBILE_BUSINESS_WRITES_ENABLED = false/);
  assert.match(mobileLinks, /'\/arrears-reconciliation', '\/cashier-remittance'/);
  assert.ok(serverHandoff.includes("'/arrears-reconciliation'"));
  assert.ok(serverHandoff.includes("'/cashier-remittance'"));
});

test('module directory uses unique keys when one permission exposes multiple routes', () => {
  const keys = MODULE_CATALOG.map(row => row.id ?? row.tab);
  assert.equal(new Set(keys).size, keys.length);
});

test('release metadata is staged as v1.6.0 without guessing a Play versionCode', () => {
  const app = JSON.parse(read('mobile/app.json'));
  const pkg = JSON.parse(read('mobile/package.json'));
  const lock = JSON.parse(read('mobile/package-lock.json'));
  const eas = JSON.parse(read('mobile/eas.json'));
  assert.equal(app.expo.version, '1.6.0');
  assert.equal(app.expo.android.package, 'com.rupertbulquerin.clear');
  assert.equal(pkg.version, '1.6.0');
  assert.equal(lock.version, '1.6.0');
  assert.equal(lock.packages[''].version, '1.6.0');
  assert.equal(eas.cli.appVersionSource, 'remote');
  assert.equal(eas.build['v16-uat'].android.buildType, 'apk');
  assert.equal(eas.build['v16-uat'].distribution, 'internal');
  assert.equal(eas.build.production.android.buildType, 'app-bundle');
  assert.equal(app.expo.android.versionCode, 16);
});
