import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIssuedReceipts } from '../app/department/[department]/(protected)/collections/history/receipt-grouping.ts';
import {
  canPageDefaultReceiptHistory,
  markCrossPeriodReceiptReuse,
  receiptGroupKey,
} from '../lib/receipts/receipt-history-paging.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const baseline = {
  ay: '', term: '', q: '', exactOr: '', status: 'all', category: '',
  description: '', paymentType: '', from: '', to: '', inconsistentOnly: false,
};
let nextId = 0;
const row = (orNumber, amount, overrides = {}) => ({
  id: String(++nextId), orNumber, studentId: 'synthetic-student',
  studentName: 'Synthetic Student', student: { studentId: 'SYN-0001' },
  academicYear: 'A.Y. 2026 - 2027', term: '1st Sem',
  date: '2026-10-20T00:00:00.000Z', timestamp: '2026-10-20T00:00:00.000Z',
  encodedBy: 'Synthetic', category: 'Membership', itemDescription: 'Package allocation',
  paymentType: 'Full Payment', status: 'Valid', amountPaid: amount, ...overrides,
});

test('receipt-group paging is eligible for all periods and any AY/term scope when unfiltered', () => {
  assert.equal(canPageDefaultReceiptHistory(baseline), true);
  assert.equal(canPageDefaultReceiptHistory({ ...baseline, ay: 'A.Y. 2026 - 2027', term: '1st Sem' }), true);
  assert.equal(canPageDefaultReceiptHistory({ ...baseline, term: '1st Sem' }), true);
  assert.equal(canPageDefaultReceiptHistory({ ...baseline, ay: 'A.Y. 2026 - 2027' }), true);
});

test('every receipt-level audit filter remains on the canonical full-group path', () => {
  const cases = [
    { q: 'student' }, { exactOr: 'OR-123' }, { status: 'voided' },
    { status: 'inconsistent' }, { category: 'fees' }, { description: 'laboratory' },
    { paymentType: 'cash' }, { from: '2026-11-01' }, { to: '2026-11-03' },
    { inconsistentOnly: true },
  ];
  for (const filter of cases) {
    assert.equal(canPageDefaultReceiptHistory({ ...baseline, ...filter }), false);
  }
  assert.equal(canPageDefaultReceiptHistory({ ...baseline, status: 'unknown' }), false);
});

test('receipt group identity includes academic year, term and normalized base OR', () => {
  assert.equal(receiptGroupKey('AY 1', '1st Sem', 'or-100-p02'),
    JSON.stringify(['AY 1', '1st Sem', 'OR-100']));
  assert.notEqual(receiptGroupKey('AY 1', '1st Sem', 'OR-100'),
    receiptGroupKey('AY 1', '2nd Sem', 'OR-100'));
  assert.notEqual(receiptGroupKey('AY 1', '1st Sem', 'OR-100'),
    receiptGroupKey('AY 2', '1st Sem', 'OR-100'));
});

test('page boundaries never split legacy or -P02/-P03 receipt allocations', () => {
  const rows = [];
  for (let i = 0; i < 31; i++) {
    const base = 'OR-' + String(i).padStart(5, '0');
    rows.push(row(base, 50), row(base + '-P02', 30), row(base + '-P03', 20));
  }
  const grouped = buildIssuedReceipts(rows);
  assert.equal(grouped.length, 31);
  const pages = [grouped.slice(0, 25), grouped.slice(25)];
  assert.equal(pages[0].length, 25);
  assert.equal(pages[1].length, 6);
  assert.ok(pages.flat().every(receipt =>
    receipt.count === 3 && receipt.total === 100 && receipt.status === 'Valid'));
});

test('tenant-wide collision result flags reuse even when the duplicate is outside this page', () => {
  const selected = buildIssuedReceipts([
    row('OR-700', 100, { academicYear: 'A.Y. 2026 - 2027', term: '1st Sem' }),
  ]);
  const result = markCrossPeriodReceiptReuse(selected, ['or-700-p02']);
  assert.equal(result[0].status, 'Inconsistent');
  assert.match(result[0].inconsistencyReason, /reused across academic periods/);
  assert.equal(selected[0].status, 'Valid', 'collision helper must not mutate the source');
});

test('same-page duplicate OR reuse does not duplicate the audit reason', () => {
  const selected = buildIssuedReceipts([
    row('OR-701', 100, { term: '1st Sem' }),
    row('OR-701', 50, { term: '2nd Sem' }),
  ]);
  const result = markCrossPeriodReceiptReuse(selected.slice(0, 1), ['OR-701']);
  assert.equal((result[0].inconsistencyReason.match(/reused across academic periods/g) ?? []).length, 1);
});

test('unsafe money and mixed-void allocations remain inconsistent after grouping', () => {
  const selected = buildIssuedReceipts([
    row('OR-800', 1.005),
    row('OR-801', 25, { status: 'Valid' }),
    row('OR-801-P02', 25, { status: 'Voided' }),
  ]);
  assert.equal(selected.find(receipt => receipt.orNumber === 'OR-800')?.status, 'Inconsistent');
  assert.equal(selected.find(receipt => receipt.orNumber === 'OR-800')?.total, null);
  assert.equal(selected.find(receipt => receipt.orNumber === 'OR-801')?.status, 'Inconsistent');
});

test('group query is tenant-scoped, receipt-aware, repeatable-read and checks complete allocation sets', () => {
  const query = read('app/department/[department]/(protected)/collections/history/paged-group-query.ts');
  assert.ok(query.includes("WHERE \"organizationId\" = ${organizationId}"));
  assert.match(query, /GROUP BY\s+"academicYear",\s+"term"/);
  assert.match(query, /COUNT\(\*\) OVER \(PARTITION BY base\)/);
  assert.match(query, /MAX\("timestamp"\)/);
  assert.match(query, /allocation_count/);
  assert.match(query, /expectedAllocationCounts/);
  assert.match(query, /RepeatableRead/);
  assert.match(query, /markCrossPeriodReceiptReuse/);
});

test('history page retains protected fallback and never paginates raw allocation lines', () => {
  const page = read('app/department/[department]/(protected)/collections/history/page.tsx');
  assert.match(page, /requireTabAccess\("tab-payment", slug\)/);
  assert.match(page, /const GROUP_PAGING_ENABLED = false/);
  assert.match(page, /GROUP_PAGING_ENABLED && canPageDefaultReceiptHistory/);
  assert.match(page, /loadDefaultReceiptGroups/);
  assert.match(page, /paged \?\? await/);
  assert.match(page, /buildIssuedReceipts\(allocationLines\)/);
  assert.match(page, /matched\.slice\(/);
  assert.doesNotMatch(page, /prisma\.\w+\.(create|update|upsert|delete|createMany|deleteMany|updateMany)\(/);
});
