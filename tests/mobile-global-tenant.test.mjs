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
  assert.match(mobile, /organization\.findUnique/);
  assert.doesNotMatch(mobile, /isOrganizationActive/);
  assert.doesNotMatch(mobile, /requireMobileOfficer/);
});

test('global tenant API is read-only, authenticated and does not write money', () => {
  for (const name of roots) {
    const route = source(`app/api/mobile/global/orgs/[org]/${name}/route.ts`);
    assert.match(route, /requireGlobalMobileTenant\(req, slug\)/, name);
    assert.match(route, /export const GET = handler/, name);
    assert.doesNotMatch(route, /export const (POST|PATCH|PUT|DELETE)/, name);
    assert.doesNotMatch(route, /recordPayment|verifyRemittance|invalidateRemittance/, name);
  }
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

test('tenant endpoints keep the tenant id in all data lookups', () => {
  const data = source('lib/mobile/data.ts');
  assert.match(data, /organizationId: org\.id/);
  const proofs = source('app/api/mobile/global/orgs/[org]/remittances/route.ts');
  assert.match(proofs, /organizationId: org\.id/);
  assert.match(proofs, /status: 'Pending Verification'/);
});

test('global tenant activity reconstructs legacy rounded hours in exact centavos', () => {
  const data = source('lib/mobile/data.ts');
  const helper = source('lib/mobile/ledger-precision.ts');
  // Original assessments are reconstructed only for duration-based penalties;
  // cash-only late fees without an original assessment cannot be inferred.
  assert.match(data, /legacyPenaltyAssessedCentavos\(p\.hoursLate, p\.ratePerHour\)/);
  assert.match(data, /p\.penaltyType === 'LATE_FEE'/);
  assert.match(data, /ledgerCentavos\('penalty', 'fineAmount', p\.fineAmount\)/);
  assert.doesNotMatch(data, /toCentavos\(p\.assessedAmount \?\? Number\(p\.hoursLate\)/);
  assert.match(helper, /Math\.round\(minuteCount \* rateCents \/ 60\)/);
  // A real historical 4dp hour representation of 266 whole minutes at ₱50/hr.
  // It is not a valid exact peso amount, so calculate from whole minutes instead.
  assert.equal(String(4.4333 * 50), '221.665');
  assert.equal(Math.round(266 * 5000 / 60), 22167);
});


test('global mobile tenant data reads retain global principal and target organization in one transaction', () => {
  const context = source('lib/tenant-context.ts');
  const data = source('lib/mobile/data.ts');
  const ledgerPage = source('lib/mobile/ledger-page.ts');
  assert.ok(context.includes('withGlobalAdminOrganizationContextTransaction'));
  assert.ok(context.includes('withGlobalAdminContextTransaction'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.organization'));
  for (const name of ['dashboard', 'students', 'ledger', 'ledger/page', 'remittances']) {
    const route = source(`app/api/mobile/global/orgs/[org]/${name}/route.ts`);
    assert.ok(route.includes('withGlobalAdminOrganizationContextTransaction'), name);
    assert.ok(route.includes('identity.sessionVersion'), name);
  }
  assert.ok(data.includes('dashboardSummary(org: Organization, transaction?: Prisma.TransactionClient)'));
  assert.ok(data.includes('listStudents(') && data.includes('includePrivateEmail = false, transaction?: Prisma.TransactionClient'));
  assert.ok(data.includes('listLedger(') && data.includes('transaction?: Prisma.TransactionClient'));
  assert.ok(ledgerPage.includes('transaction?: Prisma.TransactionClient'));
  assert.ok(ledgerPage.includes('tx.collection.findMany'));
  assert.ok(!ledgerPage.includes('prisma.collection.findMany'));
  assert.ok(!ledgerPage.includes('prisma.onlineRemittance.findMany'));
  assert.ok(!ledgerPage.includes('prisma.penalty.findMany'));
  assert.ok(!ledgerPage.includes('prisma.cashAdvance.findMany'));
  assert.ok(!ledgerPage.includes('prisma.cashierRemittance.findMany'));
});
