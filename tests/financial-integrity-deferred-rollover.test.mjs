import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  deferredGeneralFundPoolName,
  groupDeferredRolloverPools,
  resolveDeferredFundDestinations,
} from '../lib/financial/deferred-rollover-mapping.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('deferred rollover consolidates mapped source pools without losing centavos', () => {
  const result = groupDeferredRolloverPools(
    [
      { name: 'Activities Fund', cents: 12501 },
      { name: 'Operations Fund', cents: 9500 },
      { name: 'Scholarship Fund', cents: 2500 },
    ],
    [
      { sourceFund: 'Activities Fund', destinationFund: 'Activities Fund' },
      { sourceFund: 'Operations Fund', destinationFund: 'General Fund' },
      { sourceFund: 'Scholarship Fund', destinationFund: 'General Fund' },
    ],
  );

  assert.equal(result.totalCents, 24501);
  assert.deepEqual(result.destinations, [
    {
      destinationFund: 'Activities Fund',
      amountCents: 12501,
      splits: [{ name: 'Activities Fund', cents: 12501 }],
    },
    {
      destinationFund: 'General Fund',
      amountCents: 12000,
      splits: [
        { name: 'Operations Fund', cents: 9500 },
        { name: 'Scholarship Fund', cents: 2500 },
      ],
    },
  ]);
});

test('unmatched source funds consolidate into a source-period General Fund fallback', () => {
  const fallback = deferredGeneralFundPoolName('1st Sem', 'A.Y. 2026 - 2027');
  assert.equal(fallback, 'General Fund (1st Sem, A.Y. 2026 - 2027)');

  const plan = resolveDeferredFundDestinations(
    ['Emergency/Calamity Fund', 'Sports & Cultural Fund', 'Legacy Membership Fund'],
    [
      { name: 'Emergency/Calamity Fund', cents: 3000 },
      { name: 'Sports & Cultural Fund', cents: 12550 },
      { name: 'Legacy Membership Fund', cents: 2500 },
    ],
    ['Emergency/Calamity Fund'],
    fallback,
  );
  assert.equal(plan.fallbackRequired, true);
  assert.deepEqual(plan.fallbackSources, ['Sports & Cultural Fund', 'Legacy Membership Fund']);
  assert.deepEqual(plan.mappings, [
    { sourceFund: 'Emergency/Calamity Fund', destinationFund: 'Emergency/Calamity Fund' },
    { sourceFund: 'Sports & Cultural Fund', destinationFund: fallback },
    { sourceFund: 'Legacy Membership Fund', destinationFund: fallback },
  ]);

  const grouped = groupDeferredRolloverPools(
    [
      { name: 'Emergency/Calamity Fund', cents: 3000 },
      { name: 'Sports & Cultural Fund', cents: 12550 },
      { name: 'Legacy Membership Fund', cents: 2500 },
    ],
    plan.mappings,
  );
  assert.equal(grouped.totalCents, 18050);
  assert.deepEqual(grouped.destinations, [
    {
      destinationFund: 'Emergency/Calamity Fund',
      amountCents: 3000,
      splits: [{ name: 'Emergency/Calamity Fund', cents: 3000 }],
    },
    {
      destinationFund: fallback,
      amountCents: 15050,
      splits: [
        { name: 'Legacy Membership Fund', cents: 2500 },
        { name: 'Sports & Cultural Fund', cents: 12550 },
      ],
    },
  ]);
});

test('empty source ledger produces a harmless empty preview plan', () => {
  const plan = resolveDeferredFundDestinations(
    [],
    [],
    [],
    deferredGeneralFundPoolName('1st Sem', 'A.Y. 2026 - 2027'),
  );
  assert.equal(plan.fallbackRequired, false);
  assert.deepEqual(plan.fallbackSources, []);
  assert.deepEqual(plan.mappings, []);
});

test('zero-balance unmatched funds still request the fallback pool for future historical arrears', () => {
  const fallback = deferredGeneralFundPoolName('2nd Sem', 'A.Y. 2026 - 2027');
  const plan = resolveDeferredFundDestinations(
    ['Emergency/Calamity Fund', 'Old Activity Fund'],
    [],
    ['Emergency/Calamity Fund'],
    fallback,
  );
  assert.equal(plan.fallbackRequired, true);
  assert.deepEqual(plan.fallbackSources, ['Old Activity Fund']);
  assert.deepEqual(plan.mappings, []);
});

test('existing source-period fallback is reused without replacing its balance', () => {
  const expected = deferredGeneralFundPoolName('1st Sem', 'A.Y. 2026 - 2027');
  const plan = resolveDeferredFundDestinations(
    ['Legacy Fund'],
    [{ name: 'Legacy Fund', cents: 12345 }],
    [expected.toUpperCase()],
    expected,
  );
  assert.equal(plan.fallbackRequired, true);
  assert.equal(plan.fallbackFundName, expected.toUpperCase());
  assert.deepEqual(plan.mappings, [{ sourceFund: 'Legacy Fund', destinationFund: expected.toUpperCase() }]);
});

test('deferred rollover rejects duplicate, missing, unknown and invalid mappings', () => {
  const sources = [
    { name: 'General Fund', cents: 10000 },
    { name: 'Activity Fund', cents: 2500 },
  ];

  assert.throws(() => groupDeferredRolloverPools(sources, [
    { sourceFund: 'General Fund', destinationFund: 'General Fund' },
    { sourceFund: 'General Fund', destinationFund: 'Activity Fund' },
  ]), /mapped more than once/);

  assert.throws(() => groupDeferredRolloverPools(sources, [
    { sourceFund: 'General Fund', destinationFund: 'General Fund' },
  ]), /every positive source fund exactly once/i);

  assert.throws(() => groupDeferredRolloverPools(sources, [
    { sourceFund: 'Not a source pool', destinationFund: 'General Fund' },
    { sourceFund: 'Activity Fund', destinationFund: 'Activity Fund' },
  ]), /mapping is invalid/);

  assert.throws(() => groupDeferredRolloverPools([
    { name: 'General Fund', cents: 0 },
  ], [{ sourceFund: 'General Fund', destinationFund: 'General Fund' }]), /positive whole-cent/);

  assert.throws(() => groupDeferredRolloverPools(sources, []), /must be mapped/);
});

test('deferred action requires immediate successor to be active and preserves destination setup', () => {
  const actionFile = read('app/department/[department]/(protected)/realign/actions.ts');
  const start = actionFile.indexOf('export async function carryOverPreviousPeriod');
  assert.ok(start >= 0, 'deferred close-out server action exists');
  const action = actionFile.slice(start);

  assert.match(action, /await serializable\(async tx =>/);
  assert.match(action, /orgState\.activeAy !== destAY \|\| orgState\.activeTerm !== destTerm/);
  assert.match(action, /destAY !== next\.ay \|\| destTerm !== next\.term/);
  assert.match(action, /sourceLedger\.activeRollover/);
  assert.match(action, /destinationLedger\.activeRollover/);
  assert.match(action, /pendingSourceRemittances/);
  assert.match(action, /sourceLedger\.unliquidated/);
  assert.match(action, /sourceLedger\.cashierBalance/);
  assert.match(action, /sourceLedger\.hasNegativeFunds/);
  assert.match(action, /groupDeferredRolloverPools\(sourceBalances, destinationPlan\.mappings\)/);
  assert.match(action, /await tx\.fund\.findMany/);
  assert.match(action, /destinationBalanceBeforeCents/);
  assert.match(action, /feePolicy: "deferred", copiedFeesJson: "\[\]"/);
  assert.doesNotMatch(action, /tx\.organization\.update\(/);
});

test('ledger books source debits and destination credits while exposing a grouped rollover reference', () => {
  const ledger = read('app/department/[department]/(protected)/realign/ledger.ts');
  assert.match(ledger, /groupId\?: string/);
  assert.match(ledger, /totalAmountCents\?: number/);
  assert.match(ledger, /destinationBalanceBeforeCents\?: number/);
  assert.match(ledger, /sameNameMappings\?:/);
  assert.match(ledger, /id: metadata\?\.groupId \|\| String\(transfer\.id\)/);
  assert.match(ledger, /amount: metadata\?\.totalAmountCents !== undefined/);
  assert.match(ledger, /for \(const split of metadata\.splits\)/);
  assert.match(ledger, /add\(destination, cents\)/);
});

test('group reversal is all-or-nothing and does not roll the active period backwards', () => {
  const actions = read('app/department/[department]/(protected)/setup/actions.ts');
  const start = actions.indexOf('export async function reverseRollover');
  assert.ok(start >= 0);
  const reverse = actions.slice(start);

  assert.match(reverse, /firstMetadata\?\.groupId/);
  assert.match(reverse, /closureRecord\?\.feePolicy === "deferred"/);
  assert.match(reverse, /deferred close-out record and rollover metadata do not agree/);
  assert.match(reverse, /formal period closure does not reconcile to the rollover transfer group/);
  assert.match(reverse, /metadata\.destinationBalanceBeforeCents/);
  assert.match(reverse, /tx\.arrearPaymentLink\.count/);
  assert.match(reverse, /historical-arrears receipts posted in the active term/);
  assert.match(reverse, /sameNameMappings/);
  assert.match(reverse, /isZeroDeferredMarker/);
  assert.match(reverse, /currentCents < requiredCents/);
  assert.match(reverse, /referenceId: \{ in: transferRows\.map\(row => row\.id\) \}/);
  assert.match(reverse, /for \(const transfer of transferRows\)/);
  assert.match(reverse, /if \(!deferred\) \{/);
  assert.match(reverse, /activeAy: closure\.sourceAY/);
  assert.match(reverse, /Prisma\.TransactionIsolationLevel\.Serializable/);
});

test('Realign UI previews matching pools and automatic previous-term General Fund fallback', () => {
  const page = read('app/department/[department]/(protected)/realign/page.tsx');
  const client = read('app/department/[department]/(protected)/realign/RealignManager.tsx');
  assert.match(page, /organization\.activeAy === nextPeriod\.ay/);
  assert.match(page, /organization\.activeTerm === nextPeriod\.term/);
  assert.match(client, /deferredRolloverAvailable/);
  assert.match(client, /carryOverPreviousPeriod/);
  assert.match(client, /resolveDeferredFundDestinations/);
  assert.match(client, /effectiveDestinationFunds/);
  assert.match(client, /PENALTY_FUND_NAME/);
  assert.match(client, /General Fund fallback/);
  assert.match(client, /destinationGroups/);
  assert.match(client, /Existing active-term\s+receipts, expenses, opening balances and collection fees are preserved/i);
  const action = read('app/department/[department]/(protected)/realign/actions.ts');
  assert.match(action, /resolveDeferredFundDestinations/);
  assert.match(action, /deferredGeneralFundPoolName/);
  assert.match(action, /initialAllocation: 0/);
  assert.match(action, /fallbackPoolCreated/);
  assert.match(action, /PENALTY_FUND_NAME/);
  assert.match(action, /fallbackDestinationBalanceBeforeCents/);
  assert.match(action, /sameNameMappings/);
  assert.match(action, /sourceTotalCents < 0/);
  assert.match(action, /amountCents: 0, splits: \[\]/);
  assert.match(client, /zeroValueMarker/);
  const policy = read('app/department/[department]/(protected)/setup/fund-policy.ts');
  assert.match(policy, /meta\.fallbackFundName/);
  assert.match(policy, /meta\.sameNameMappings/);
  const arrears = read('app/department/[department]/(protected)/collections/arrears/actions.ts');
  assert.match(arrears, /deferredGeneralFundPoolName/);
  assert.match(arrears, /zeroBalanceSameNameMapping/);
  assert.match(arrears, /restoreZeroBalanceSameNamePool/);
});

test('Setup shows a grouped rollover and Vercel skips a preview for this accounting patch branch', () => {
  const setup = read('app/department/[department]/(protected)/setup/page.tsx');
  const config = JSON.parse(read('vercel.json'));
  assert.match(setup, /metadata\?\.groupId \|\| transfer\.id/);
  assert.match(setup, /fullyReversed/);
  assert.equal(config.git.deploymentEnabled['feat/clear-deferred-semester-rollover-20261211'], false);
  assert.equal(config.git.deploymentEnabled['feat/clear-dual-term-collection-20261211'], false);
  assert.equal(config.git.deploymentEnabled['feat/clear-rollover-general-fund-fallback-20261211'], false);
});
