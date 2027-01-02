import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('next Android 1.6.0 release candidate preserves identity and disabled financial writes', () => {
  const app = JSON.parse(read('mobile/app.json')).expo;
  assert.equal(app.android.package, 'com.rupertbulquerin.clear');
  assert.equal(app.version, '1.6.0');
  assert.equal(app.android.versionCode, 16);
  const config = read('mobile/src/api/config.ts');
  assert.match(config, /PAYMENT_WRITES_ENABLED = false/);
  assert.match(config, /MOBILE_BUSINESS_WRITES_ENABLED = false/);
});
test('student-only OTP and private response remain enforced before roster/finance access', () => {
  const web = read('app/department/[department]/clearance/page.tsx');
  const api = read('app/api/mobile/orgs/[org]/clearance/route.ts');
  const otp = read('lib/mobile/student-clearance-auth.ts');
  assert.match(web, /if \(!isOfficer && !\(sigParam && q\)\)/);
  assert.match(api, /requireMobileOfficer\(req, slug, 'tab-clearance'\)/);
  assert.match(api, /requireStudentClearanceSession\(req, org\)/);
  for (const field of ['studentName: null', 'outstandingCentavos: null', 'qrToken: null']) {
    assert.ok(api.includes(field), field);
  }
  assert.match(api, /qrToken: studentQrUrl/);
  assert.match(api, /result.isCleared && !closed/);
  assert.match(api, /withOrganizationContextTransaction\(org.id, tx => isAcademicPeriodClosed\(tx, org.id, org.activeAy, org.activeTerm\)\)/);
  assert.match(otp, /MAX_GUESSES = 5/);
  assert.match(otp, /OTP_TTL_MS = 5 \* 60_000/);
  assert.match(otp, /verificationToken\.deleteMany/);
});
test('signed certificates use official origin and no external QR generator', () => {
  const web = read('app/department/[department]/clearance/page.tsx');
  const resolver = read('lib/clearance-link-origin.ts');
  assert.doesNotMatch(web, /api\.qrserver\.com|chart\.googleapis\.com\/chart/);
  assert.doesNotMatch(web, /clearanceLinkOrigin\(\)/, 'officers verify student-owned QR instead of issuing one');
  const api = read('app/api/mobile/orgs/[org]/clearance/route.ts');
  assert.match(api, /publicBaseUrl\(req\) \+ '\/clearance\/verify\?token='/);
  assert.match(api, /qrToken: studentQrUrl/);
  assert.match(resolver, /PRODUCTION_ORIGIN = 'https:\/\/clearsys\.vercel\.app'/);
  assert.match(read('lib/clearance.ts'), /crypto\.timingSafeEqual/);
});
test('receipt reconciliation groups allocations before paging and never mutates source', () => {
  const page = read('app/department/[department]/(protected)/collections/history/page.tsx');
  const grouping = read('app/department/[department]/(protected)/collections/history/receipt-grouping.ts');
  assert.match(page, /requireTabAccess\("tab-payment", slug\)/);
  assert.match(page, /buildIssuedReceipts\(allocationLines\)/);
  assert.match(page, /filterIssuedReceipts\(grouped/);
  assert.match(page, /const total = matched.length/);
  assert.match(page, /matched\.slice\(/);
  assert.match(grouping, /reused across academic periods/);
  assert.match(grouping, /total: nonFinite \|\| unsafePrecision \|\| unsafeTotal \? null/);
  assert.doesNotMatch(page, /(?:prisma|tx)\.\w+\.(?:create|update|delete|upsert|createMany|updateMany|deleteMany)\(/);
});
test('Void Center SQL remains tenant-bound; mobile routes stay read-only', () => {
  const page = read('app/department/[department]/(protected)/void/page.tsx');
  assert.match(page, /requireTabAccess\('tab-void', slug\)/);
  assert.match(page, /organizationId: organization\.id/);
  assert.match(page, /withOrganizationContextTransaction\(organization\.id, tx => tx\.collection\.count\(\{ where \}\)\)/);
  assert.match(page, /student: \{ is: \{/);
  assert.match(read('lib/mobile/production-readonly.ts'), /never authorize financial or business mutations/);
});
test('historical student arrears use tenant-scoped canonical marker with double-check', () => {
  const src = read('lib/student-arrears.ts');
  assert.match(src, /status: studentId/);
  assert.match(src, /encodeURIComponent\(studentId\)/);
  assert.match(src, /decodeStudentDue\(due\.status\)/);
  assert.match(src, /organizationId, balanceDue: \{ gt: 0 \}/);
});


test('dual-term activation keeps the prior term open until manual carry-over', () => {
  const action = read('app/department/[department]/(protected)/realign/actions.ts');
  const collections = read('app/department/[department]/(protected)/collections/page.tsx');
  const arrears = read('lib/student-arrears.ts');
  const guard = read('lib/academic-period-guard.ts');
  assert.match(action, /activateNextPeriodForCollections/);
  assert.match(action, /status: "OpenForCollections"/);
  assert.match(action, /ACTIVATE_NEXT_PERIOD_FOR_COLLECTIONS/);
  assert.match(action, /reportPrepared !== true/);
  assert.match(action, /Manual source-period summary report was confirmed generated through Reports/);
  assert.match(collections, /academicPeriodTransition\.findMany/);
  assert.match(collections, /OpenForCollections/);
  assert.match(collections, /openPeriods/);
  assert.match(collections, /Accounting period for this payment/);
  assert.match(arrears, /previousClosure\?\.status === "OpenForCollections"/);
  assert.match(arrears, /previousClosure\?\.status === "Reopened"/);
  assert.match(guard, /status: "Closed"/);
});

test('fund carry-over retains matching designations and uses source-period General Fund for unmatched pools', () => {
  const manager = read('app/department/[department]/(protected)/realign/RealignManager.tsx');
  const action = read('app/department/[department]/(protected)/realign/actions.ts');
  const mapping = read('lib/financial/deferred-rollover-mapping.ts');
  const arrears = read('app/department/[department]/(protected)/collections/arrears/actions.ts');
  assert.match(manager, /resolveDeferredFundDestinations/);
  assert.match(manager, /General Fund fallback/);
  assert.match(action, /resolveDeferredFundDestinations/);
  assert.match(action, /deferredGeneralFundPoolName/);
  assert.match(action, /initialAllocation: 0/);
  assert.match(action, /fallbackPoolCreated/);
  assert.match(action, /sameNameMappings/);
  assert.match(mapping, /export function resolveDeferredFundDestinations/);
  assert.match(mapping, /deferredGeneralFundPoolName/);
  assert.match(arrears, /deferredGeneralFundPoolName/);
  assert.match(arrears, /positiveBalanceMapping/);
  assert.match(arrears, /zeroBalanceFallbackMapping/);
  assert.match(arrears, /RESTORE_HISTORICAL_FUND_POOL/);
  assert.match(arrears, /zeroBalanceSameNameMapping/);
  assert.match(arrears, /restoreZeroBalanceSameNamePool/);
  assert.match(arrears, /initialAllocation: 0, currentBalance: 0/);
});


test('closed-term package balances survive as student-linked historical obligations', () => {
  const closeout = read('app/department/[department]/(protected)/realign/actions.ts');
  const arrears = read('app/department/[department]/(protected)/collections/arrears/actions.ts');
  const debts = read('lib/student-arrears.ts');
  assert.match(closeout, /snapshotHistoricalPackageBalances/);
  assert.match(closeout, /enrollmentStatus: \{ equals: "Enrolled"/);
  assert.match(closeout, /Outstanding\\|SID:/);
  assert.match(closeout, /tx\.collectible\.createMany/);
  assert.match(arrears, /parseRolloverMetadata/);
  assert.match(arrears, /mappedDestinations/);
  assert.match(debts, /OpenForCollections/);
});

test('cashier and online remittance flows can target any configured open term', () => {
  const cashier = read('app/department/[department]/(protected)/collections/page.tsx');
  const publicClearance = read('app/department/[department]/clearance/page.tsx');
  const queue = read('app/department/[department]/(protected)/remittances/page.tsx');
  const submit = read('app/department/[department]/(protected)/remittances/actions.ts');
  assert.match(cashier, /name="period"/);
  assert.match(publicClearance, /name="collectionPeriod"/);
  assert.match(publicClearance, /academicYear: publicAY/);
  assert.match(queue, /name="period"/);
  assert.match(submit, /assertOpenCollectionPeriod\(tx, orgId, data\.ay, data\.term\)/);
  assert.match(submit, /selected term has been closed/);
});


test('regular financial writes are limited to the active term or explicitly open previous term', () => {
  const guard = read('lib/academic-period-guard.ts');
  const posting = read('lib/financial/authorized-payment.ts');
  const remittances = read('app/department/[department]/(protected)/remittances/actions.ts');
  const cash = read('app/department/[department]/(protected)/cashier-remittance/actions.ts');
  const realign = read('app/department/[department]/(protected)/realign/actions.ts');
  assert.match(guard, /export async function assertOpenCollectionPeriod/);
  assert.match(guard, /transition\?\.destinationAY === organization\.activeAy/);
  assert.match(guard, /transition\?\.destinationTerm === organization\.activeTerm/);
  assert.match(posting, /assertOpenCollectionPeriod\(tx, org\.id, ay, term\)/);
  assert.match(remittances, /assertOpenCollectionPeriod/);
  assert.match(cash, /assertOpenCollectionPeriod/);
  assert.match(realign, /Direct one-step term closure is disabled/);
});

test('current student account preserves closed-term historical obligations', () => {
  const view = read('app/department/[department]/clearance/page.tsx');
  const debts = read('lib/student-arrears.ts');
  const closeout = read('app/department/[department]/(protected)/realign/actions.ts');
  assert.match(view, /withOrganizationContextTransaction\(organization\.id, tx => listHistoricalDebts\(tx, organization\.id, ay, term\)\)/);
  assert.match(view, /historicalByStudent/);
  assert.match(debts, /OpenForCollections/);
  assert.match(closeout, /snapshotHistoricalPackageBalances/);
  assert.match(closeout, /encodeURIComponent\(student\.studentId\)/);
});
