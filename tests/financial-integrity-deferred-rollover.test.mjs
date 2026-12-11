import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupDeferredRolloverPools } from '../lib/financial/deferred-rollover-mapping.ts';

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
  assert.match(action, /groupDeferredRolloverPools\(sourceBalances, normalizedMappings\)/);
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
  assert.match(reverse, /currentCents < requiredCents/);
  assert.match(reverse, /referenceId: \{ in: transferRows\.map\(row => row\.id\) \}/);
  assert.match(reverse, /for \(const transfer of transferRows\)/);
  assert.match(reverse, /if \(!deferred\) \{/);
  assert.match(reverse, /activeAy: closure\.sourceAY/);
  assert.match(reverse, /Prisma\.TransactionIsolationLevel\.Serializable/);
});

test('Realign UI requires identically named fund pools for an active immediate successor', () => {
  const page = read('app/department/[department]/(protected)/realign/page.tsx');
  const client = read('app/department/[department]/(protected)/realign/RealignManager.tsx');
  assert.match(page, /organization\.activeAy === nextPeriod\.ay/);
  assert.match(page, /organization\.activeTerm === nextPeriod\.term/);
  assert.match(client, /deferredRolloverAvailable/);
  assert.match(client, /carryOverPreviousPeriod/);
  assert.match(client, /destinationForSource/);
  assert.match(client, /identically named destination fund/);
  assert.match(client, /missingDestinationFunds/);
  assert.doesNotMatch(client, /setDeferredMappings/);
  assert.match(client, /destinationGroups/);
  assert.match(client, /existing destination fee configuration, collections, expenses and opening balances are not replaced/i);
  const action = read('app/department/[department]/(protected)/realign/actions.ts');
  assert.match(action, /Create an identically named/);
  assert.match(action, /Every designated pool must continue, even when its remaining balance is zero/);
});

test('Setup shows a grouped rollover and Vercel skips a preview for this accounting patch branch', () => {
  const setup = read('app/department/[department]/(protected)/setup/page.tsx');
  const config = JSON.parse(read('vercel.json'));
  assert.match(setup, /metadata\?\.groupId \|\| transfer\.id/);
  assert.match(setup, /fullyReversed/);
  assert.equal(config.git.deploymentEnabled['feat/clear-deferred-semester-rollover-20261211'], false);
  assert.equal(config.git.deploymentEnabled['feat/clear-dual-term-collection-20261211'], false);
});
