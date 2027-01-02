/**
 * Prevent drift between the authenticated web finance engine and the mobile
 * API's read-only mirror. Both must produce identical accounting outputs.
 *
 * The web action has an auth guard; mobile routes authorize bearer sessions
 * separately. The database-loading blocks intentionally have different
 * transaction wrappers: web uses withFinancialContextTransaction, while the
 * mobile helper receives a transaction client as its db argument. Compare the
 * shared accounting transformation after those reads have completed.
 *
 * The mobile response also exposes two extra read-only metadata fields.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function financeBody(raw, name) {
  // Windows checkouts use CRLF; compare logic, not line endings.
  const source = raw.replace(/\r\n/g, '\n');
  const start = source.indexOf(`export async function ${name}(`);
  assert.notEqual(start, -1, `Missing finance function ${name}`);

  // Start after each function's database-loading block. The web and mobile
  // entry points deliberately use different, independently authorized
  // transaction wrappers; those are tested separately from accounting parity.
  const bodyStart = source.indexOf('  const totalDeposited =', start);
  const end = source.indexOf('\n}\n', bodyStart);
  assert.ok(bodyStart > start && end > bodyStart, `Cannot extract finance engine ${name}`);

  return source.slice(bodyStart, end)
    // The web entry point opens its own authorized transaction for the ledger read.
    .replace(/withFinancialContextTransaction\(tx => (getPeriodLedger\([^()]*\)), financialTenantContextForOfficer\([^()]*\)\)/g, '$1')
    .replace(/getPeriodLedger\((?:db|tx|prisma),/g, 'getPeriodLedger(financeClient,')
    .split('\n')
    .filter(line => {
      const s = line.trim();
      return s && !s.startsWith('//') &&
        !s.startsWith('unpaidPackageStudents:') &&
        s !== 'periodLedger,';
    })
    .map(line => line.trim().replace(/\s+/g, ' '))
    .join('\n');
}

test('Mobile accounting math matches authenticated web finance engine exactly', () => {
  const web = readFileSync(path.join(root, 'app/department/[department]/actions.ts'), 'utf8');
  const mobile = readFileSync(path.join(root, 'lib/financials.ts'), 'utf8');
  assert.ok(mobile.includes("import { manilaDateInput } from '@/lib/clear-timezone';"),
    'Mobile period dates must use Philippine time, not UTC string splitting.');
  assert.ok(mobile.includes('db: Prisma.TransactionClient = prisma'),
    'Mobile financial calculations must accept the verified transaction client.');

  const webStart = web.indexOf('export async function getDepartmentFinancials(');
  const mobileStart = mobile.indexOf('export async function computeDepartmentFinancials(');
  assert.ok(webStart >= 0 && mobileStart >= 0, 'Both finance entry points must exist.');
  const webFunction = web.slice(webStart, web.indexOf('\n}\n', webStart));
  const mobileFunction = mobile.slice(mobileStart, mobile.indexOf('\n}\n', mobileStart));

  assert.match(webFunction, /withFinancialContextTransaction/,
    'Web finance reads must remain inside the verified organization transaction.');
  assert.match(webFunction, /financialTenantContextForOfficer/,
    'Web finance reads must revalidate the authenticated tenant authority.');
  assert.doesNotMatch(mobileFunction, /\bprisma\.(?:collection|audit|cashAdvance|collectible|fund|student|enrollment|collectionSetup|cashierRemittance)\./,
    'Mobile finance reads must use the supplied transaction client, not the root Prisma client.');

  assert.equal(
    financeBody(mobile, 'computeDepartmentFinancials'),
    financeBody(web, 'getDepartmentFinancials'),
    'Web accounting logic changed; update the mobile mirror and retest before merging.',
  );
});
