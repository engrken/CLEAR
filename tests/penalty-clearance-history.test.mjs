import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toStudentPenaltyHistory } from '../lib/penalty-clearance-history-view.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('student penalty history exposes cash and service transactions without receipt or internal references', () => {
  const safe = toStudentPenaltyHistory([{
    penaltyId: 'PEN-PRIVATE-001',
    label: 'Late Laboratory Submission',
    penaltyType: 'SERVICE_ELIGIBLE',
    assessedDate: '2026-11-05T08:00:00.000Z',
    assessedAmount: 300,
    hoursLate: 2.5,
    academicYear: 'A.Y. 2026 - 2027',
    term: '1st Sem',
    currentStatus: 'Partially Served',
    transactions: [
      {
        date: '2026-11-07T09:00:00.000Z', method: 'CASH_PAYMENT',
        amount: 100, minutesRendered: 0, status: 'recorded',
        accountingAY: 'A.Y. 2026 - 2027', accountingTerm: '1st Sem',
        receiptNumber: 'OR-PRIVATE-1001', balanceBefore: 300, balanceAfter: 200,
        recordedBy: 'Treasurer Name', note: 'Private cashier note',
      },
      {
        date: '2026-11-08T10:30:00.000Z', method: 'COMMUNITY_SERVICE',
        amount: 50, minutesRendered: 60, status: 'recorded',
        accountingAY: 'A.Y. 2026 - 2027', accountingTerm: '1st Sem',
        balanceBefore: 200, balanceAfter: 150,
        recordedBy: 'Officer Name', note: 'Verified service note',
      },
      {
        date: '2026-11-09T11:00:00.000Z', method: 'CASH_REVERSAL',
        amount: -10, minutesRendered: 0, status: 'reversed',
        accountingAY: 'A.Y. 2026 - 2027', accountingTerm: '1st Sem',
        receiptNumber: 'OR-PRIVATE-1001', balanceBefore: 150, balanceAfter: 160,
      },
    ],
  }]);

  assert.equal(safe.length, 1);
  assert.equal(safe[0].label, 'Late Laboratory Submission');
  assert.equal(safe[0].hoursLate, 2.5);
  assert.deepEqual(safe[0].transactions.map(t => t.type), [
    'cash_payment', 'community_service', 'cash_reversal',
  ]);
  assert.deepEqual(safe[0].transactions.map(t => t.amountCentavos), [10000, 5000, -1000]);
  assert.equal(safe[0].transactions[1].minutesRendered, 60);
  assert.equal(safe[0].transactions[2].status, 'reversed');
  assert.deepEqual(
    safe[0].transactions.map(t => [t.academicYear, t.term]),
    [
      ['A.Y. 2026 - 2027', '1st Sem'],
      ['A.Y. 2026 - 2027', '1st Sem'],
      ['A.Y. 2026 - 2027', '1st Sem'],
    ],
  );

  const serialized = JSON.stringify(safe);
  assert.doesNotMatch(serialized, /PEN-PRIVATE-001|OR-PRIVATE-1001|Treasurer Name|Officer Name|Private cashier note|Verified service note|balanceBefore|balanceAfter|recordedBy/i);
});

test('clearance history loader and API keep tenant, student and OTP authorization boundaries', () => {
  const loader = read('lib/penalty-clearance-history.ts');
  const api = read('app/api/mobile/orgs/[org]/clearance/route.ts');
  const webAction = read('app/department/[department]/clearance/actions.ts');
  const webInquiry = read('app/department/[department]/clearance/StudentClearanceInquiry.tsx');
  const mobileScreen = read('mobile/src/app/d/[dept]/clearance.tsx');
  const mobileCard = read('mobile/src/components/ui/student.tsx');

  assert.ok(loader.includes('studentId: { equals: studentId, mode: "insensitive" }'));
  assert.ok(loader.includes('db.penaltySettlementEvent.findMany'));
  assert.ok(loader.includes('db.arrearPaymentLink.findMany'));
  assert.ok(loader.includes('action: "SETTLE_PENALTY_SERVICE"'));
  assert.match(loader, /unlinkedReceipts/);

  const officerBranch = api.indexOf('if (query) {');
  const officerAuthorize = api.indexOf("requireMobileOfficer(req, slug, 'tab-clearance')");
  const ownSession = api.indexOf('requireStudentClearanceSession(req, org)');
  const officerHistoryLoad = api.indexOf('const penaltyHistory = await withOrganizationContextTransaction');
  const historyLoad = api.indexOf('const privatePenaltyHistory = await withOrganizationContextTransaction');
  assert.ok(officerBranch >= 0 && officerBranch < officerAuthorize);
  assert.ok(officerAuthorize < officerHistoryLoad);
  assert.ok(officerHistoryLoad < ownSession);
  assert.ok(ownSession < historyLoad);
  assert.ok(api.includes('loadPenaltyClearanceHistory(org.id, result.student.id, result.student.studentId, tx)'));
  assert.ok(api.includes('penaltyHistory: toStudentPenaltyHistory(privatePenaltyHistory.penalties)'));
  assert.ok(api.includes('receiptNumber') && api.includes('balanceBeforeCentavos'));
  assert.ok(api.includes('privatePenaltyHistory.penalties'));

  assert.ok(webAction.includes('requireTabAccess("tab-clearance"'));
  assert.ok(webAction.includes('loadPenaltyClearanceHistory'));
  assert.ok(webInquiry.includes("Authorization: 'Bearer ' + auth.token"));
  assert.ok(webInquiry.includes('validPenaltyHistory(privateResult.penaltyHistory)'));
  assert.ok(webInquiry.includes('Penalty settlement history'));
  assert.ok(mobileScreen.includes('penaltyHistory={result.penaltyHistory}'));
  assert.ok(mobileCard.includes('Community service rendered'));
  assert.ok(mobileCard.includes('Unlinked penalty / fine receipts'));

  const publicVerifier = read('app/clearance/verify/page.tsx');
  assert.doesNotMatch(publicVerifier, /PenaltyHistory|loadPenaltyClearanceHistory|penaltyHistory/i);
});

test('clearance displays unlinked receipts only as evidence, never as an individual penalty settlement', () => {
  const web = read('app/department/[department]/clearance/ClearanceManager.tsx');
  const mobile = read('mobile/src/components/ui/student.tsx');
  assert.match(web, /do not identify a specific penalty/);
  assert.match(mobile, /do not identify a specific penalty/);
  assert.match(web, /Unlinked penalty \/ fine receipts/);
  assert.match(mobile, /Not linked to a specific penalty/);
});
