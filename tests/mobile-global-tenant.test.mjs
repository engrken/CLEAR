// Regression checks for the web-equivalent Global Superadmin tenant scope.
// No database credentials, student records or financial writes are needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const roots = [
  'dashboard',
  'students',
  'ledger',
  'remittances',
];

test('global tenant authorization mirrors web superadmin bypass', () => {
  const web = source('lib/permissions.ts');
  assert.match(web, /if \(isSuper\) \{/);
  assert.match(web, /allowedTabs: \[\.\.\.ALL_TABS\]/);
  const mobile = source('lib/mobile/global-tenant.ts');
  assert.match(mobile, /requireGlobalMobileAdmin\(req\)/);
  assert.match(mobile, /withGlobalAdminMobileTenantContextTransaction/);
  assert.doesNotMatch(mobile, /isOrganizationActive/);
  assert.doesNotMatch(mobile, /requireMobileOfficer/);
});

test('global tenant API is read-only, authenticated and does not write money', () => {
  for (const name of roots) {
    const route = source(`app/api/mobile/global/orgs/[org]/${name}/route.ts`);
    assert.match(route, /withGlobalMobileTenantContext\(req, slug/);
    assert.match(route, /export const GET = handler/);
    assert.doesNotMatch(route, /export const (POST|PATCH|PUT|DELETE)/);
    assert.doesNotMatch(route, /recordPayment|verifyRemittance|invalidateRemittance/);
  }
  const page = source('app/api/mobile/global/orgs/[org]/ledger/page/route.ts');
  assert.match(page, /withGlobalMobileTenantContext\(req, slug/);
  assert.match(page, /listLedgerPage\(org,[\s\S]*transaction/);
});

test('global bearer tokens are never silently exchanged for tenant officer sessions', () => {
  const mobile = source('lib/mobile/global-tenant.ts');
  assert.doesNotMatch(mobile, /createMobileSession|MobileSession\.create/);
  const api = source('mobile/src/api/http.ts');
  for (const name of ['getGlobalTenantDashboard', 'listGlobalTenantStudents', 'listGlobalTenantLedger', 'listGlobalTenantRemittances']) {
    assert.ok(api.includes(name + ':'), 'Missing global tenant endpoint ' + name);
  }
  assert.match(api, /\/global\/orgs\//);
  const root = source('mobile/src/app/_layout.tsx');
  assert.match(root, /global\/tenant\/\[org\]/);
  assert.match(root, /guard=\{!!globalSession && !session\}/);
  const config = source('mobile/src/api/config.ts');
  assert.match(config, /PAYMENT_WRITES_ENABLED\s*=\s*false/);
});

test('global mobile tenant reads retain admin, session and organization scope through the query', () => {
  const context = source('lib/tenant-context.ts');
  assert.match(context, /withGlobalAdminContextTransaction\(principal, async transaction/);
  assert.match(context, /FROM "GlobalMobileSession"/);
  assert.match(context, /"globalAdminId"/);
  assert.match(context, /"adminEmail"/);
  assert.match(context, /"globalAdminVersion"/);
  assert.match(context, /"revokedAt" IS NULL/);
  assert.match(context, /"expiresAt" > CURRENT_TIMESTAMP/);
  assert.match(context, /FOR SHARE/);
  assert.match(context, /FROM "Organization"/);
  assert.match(context, /withTransactionLocalTenantContext/);
  assert.match(context, /TENANT_CONTEXT_SETTING_NAMES\.organization/);

  const globalTenant = source('lib/mobile/global-tenant.ts');
  assert.doesNotMatch(globalTenant, /requireGlobalMobileTenant/);
  assert.match(globalTenant, /session\.id/);
  assert.match(globalTenant, /GlobalMobileSessionContextError/);
  assert.match(globalTenant, /GlobalMobileOrganizationContextError/);

  for (const name of roots) {
    const route = source(`app/api/mobile/global/orgs/[org]/${name}/route.ts`);
    assert.match(route, /withGlobalMobileTenantContext\(req, slug/);
    assert.doesNotMatch(route, /requireGlobalMobileTenant\(req, slug\)/);
  }
});

test('all global mobile tenant data reads use the supplied transaction client', () => {
  const data = source('lib/mobile/data.ts');
  assert.match(data, /withMobileOrganizationReadTransaction/);
  assert.match(data, /dashboardSummary\([\s\S]*transaction\?: Prisma\.TransactionClient/);
  assert.match(data, /listLedger\([\s\S]*transaction\?: Prisma\.TransactionClient/);
  assert.match(data, /listStudents\([\s\S]*transaction\?: Prisma\.TransactionClient/);
  assert.match(data, /organizationId: org\.id/);

  const ledgerPage = source('lib/mobile/ledger-page.ts');
  assert.match(ledgerPage, /transaction\?: Prisma\.TransactionClient/);
  assert.match(ledgerPage, /withOrganizationContextTransaction\(org\.id, readLedgerSources\)/);
  assert.doesNotMatch(ledgerPage, /prisma\.(collection|onlineRemittance|penalty|cashAdvance|cashierRemittance)\.findMany/);
  assert.match(ledgerPage, /tx\.collection\.findMany/);
  assert.match(ledgerPage, /tx\.onlineRemittance\.findMany/);
  assert.match(ledgerPage, /tx\.penalty\.findMany/);
  assert.match(ledgerPage, /tx\.cashAdvance\.findMany/);
  assert.match(ledgerPage, /tx\.cashierRemittance\.findMany/);

  const proofs = source('app/api/mobile/global/orgs/[org]/remittances/route.ts');
  assert.match(proofs, /transaction\.onlineRemittance\.findMany/);
  assert.match(proofs, /organizationId: org\.id/);
  assert.match(proofs, /status: 'Pending Verification'/);
});

test('global tenant activity reconstructs legacy rounded hours in exact centavos', () => {
  const data = source('lib/mobile/data.ts');
  const helper = source('lib/mobile/ledger-precision.ts');
  assert.match(data, /legacyPenaltyAssessedCentavos\(p\.hoursLate, p\.ratePerHour\)/);
  assert.match(data, /p\.penaltyType === 'LATE_FEE'/);
  assert.match(data, /ledgerCentavos\('penalty', 'fineAmount', p\.fineAmount\)/);
  assert.doesNotMatch(data, /toCentavos\(p\.assessedAmount \?\? Number\(p\.hoursLate\)/);
  assert.match(helper, /Math\.round\(minuteCount \* rateCents \/ 60\)/);
  assert.equal(String(4.4333 * 50), '221.665');
  assert.equal(Math.round(266 * 5000 / 60), 22167);
});


test('every Global Mobile organization endpoint is read-only and passes one verified transaction through its full query', () => {
  const cases = [
    ['dashboard', /dashboardSummary\(org, transaction\)/],
    ['students', /listStudents\(org, query, false, false, transaction\)/],
    ['ledger', /listLedger\(org, \{ limit: 100 \}, transaction\)/],
    ['ledger/page', /listLedgerPage\(org, \{ limit: value, cursor: query\.get\('cursor'\), scope \}, transaction\)/],
    ['remittances', /transaction\.onlineRemittance\.findMany\(/],
  ];

  for (const [name, query] of cases) {
    const route = source('app/api/mobile/global/orgs/[org]/' + name + '/route.ts');
    assert.match(route, /export const GET = handler/);
    assert.match(route, /export const OPTIONS = preflight/);
    assert.match(route, /withGlobalMobileTenantContext\(req, slug,/);
    assert.match(route, query, name + ' must query through the supplied tenant transaction');
    assert.doesNotMatch(route, /export const (POST|PATCH|PUT|DELETE)/);
    assert.doesNotMatch(route, /\bprisma\./);
  }

  const remittances = source('app/api/mobile/global/orgs/[org]/remittances/route.ts');
  assert.match(remittances, /organizationId: org\.id/);
  assert.match(remittances, /academicYear: org\.activeAy/);
  assert.match(remittances, /term: org\.activeTerm/);
  assert.match(remittances, /status: 'Pending Verification'/);

  const overview = source('app/api/mobile/global/overview/route.ts');
  assert.match(overview, /withGlobalMobileAdminReadContext\(req, async \(_identity, tx\)/);
  assert.match(overview, /tx\.organization\.findMany/);
  assert.match(overview, /tx\.globalSuperAdmin\.groupBy/);
  assert.match(overview, /tx\.tenantUser\.groupBy/);
  assert.doesNotMatch(overview, /requireGlobalMobileAdmin|withGlobalAdminContextTransaction|\bprisma\./);
});

test('Global Mobile tenant resolver rejects stale session identity and binds the requested organization before data reads', () => {
  const helper = source('lib/mobile/global-tenant.ts');
  const context = source('lib/tenant-context.ts');

  assert.match(helper, /const \{ identity, session, normalized \} = await resolveGlobalMobilePrincipal\(req, slug\)/);
  assert.match(helper, /sessionVersion: identity\.sessionVersion/);
  assert.match(helper, /session\.id/);
  assert.match(helper, /withGlobalAdminMobileTenantContextTransaction\(/);
  assert.match(helper, /withGlobalMobileAdminReadContext/);
  assert.match(helper, /withGlobalAdminMobileSessionContextTransaction/);

  const start = context.indexOf('export function withGlobalAdminMobileSessionContextTransaction');
  const end = context.indexOf('\n}', start);
  assert.ok(start >= 0 && end > start, 'Global Mobile session transaction must remain explicit');
  const scope = context.slice(start, end);
  assert.ok(scope.includes('globalAdminVersion'));
  assert.ok(scope.includes('principal.sessionVersion'));
  assert.match(scope, /"revokedAt" IS NULL/);
  assert.match(scope, /"expiresAt" > CURRENT_TIMESTAMP/);
  assert.match(scope, /FROM "GlobalMobileSession"[\s\S]*?FOR SHARE/);
});

test('Global Mobile overview holds the exact bearer session through all global data reads', () => {
  const overview = source('app/api/mobile/global/overview/route.ts');
  const helper = source('lib/mobile/global-tenant.ts');
  const context = source('lib/tenant-context.ts');

  assert.match(overview, /withGlobalMobileAdminReadContext\(req, async \(_identity, tx\)/);
  assert.match(overview, /tx\.organization\.findMany/);
  assert.match(overview, /tx\.globalSuperAdmin\.groupBy/);
  assert.match(overview, /tx\.tenantUser\.groupBy/);
  assert.doesNotMatch(overview, /requireGlobalMobileAdmin|withGlobalAdminContextTransaction|\bprisma\./);

  assert.match(helper, /withGlobalMobileAdminReadContext/);
  assert.match(helper, /withGlobalAdminMobileSessionContextTransaction/);
  assert.match(helper, /session\.id/);
  assert.match(context, /export function withGlobalAdminMobileSessionContextTransaction/);
  assert.ok(context.includes('globalAdminVersion'));
  assert.ok(context.includes('principal.sessionVersion'));
  assert.match(context, /"revokedAt" IS NULL/);
  assert.match(context, /"expiresAt" > CURRENT_TIMESTAMP/);
  assert.match(context, /FROM "GlobalMobileSession"[\s\S]*?FOR SHARE/);
});
