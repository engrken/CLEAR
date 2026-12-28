import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { test } from 'node:test';

const expectedConstraints = ["Enrollment_organizationId_studentId_fkey","Collection_organizationId_studentId_fkey","ExpenseItem_organizationId_auditId_fkey","MobileSession_organizationId_tenantUserId_fkey","OfficerPagePresence_organizationId_tenantUserId_fkey","ArrearPaymentLink_organizationId_receiptId_fkey","PenaltySettlementEvent_organizationId_penaltyRecordId_fkey","PenaltySettlementEvent_organizationId_receiptId_fkey"];
const expectedUniqueIndexes = [
  'Student_organizationId_id_key',
  'Collection_organizationId_id_key',
  'Audit_organizationId_auditId_key',
  'Penalty_organizationId_id_key',
  'TenantUser_organizationId_id_key'
];

function requireDisposableDatabase() {
  assert.equal(process.env.CI, 'true', 'CI-only test.');
  assert.equal(process.env.CLEAR_CI_TENANT_FK_TEST_ENABLED, '1', 'Explicit isolated-test gate is required.');
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required.');
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.pathname.replace(/^\//, ''), 'clear_ci', 'Refusing to run outside the explicitly isolated clear_ci disposable database.');
}

test('CLEAR tenant composite foreign keys are installed and reject cross-organization references', {
  skip: process.env.CLEAR_CI_TENANT_FK_TEST_ENABLED !== '1'
}, async () => {
  requireDisposableDatabase();
  const prisma = new PrismaClient();
  const ids = {
    orgA: 'tenantfk_' + randomUUID().replace(/-/g, ''),
    orgB: 'tenantfk_' + randomUUID().replace(/-/g, ''),
    studentB: 'tenantfk_' + randomUUID().replace(/-/g, ''),
    tenantUserB: 'tenantfk_' + randomUUID().replace(/-/g, ''),
    enrollment: 'tenantfk_' + randomUUID().replace(/-/g, ''),
    session: 'tenantfk_' + randomUUID().replace(/-/g, '')
  };
  try {
    const fks = await prisma.$queryRawUnsafe(
      "SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'f' AND conname = ANY($1::text[])",
      expectedConstraints
    );
    assert.deepEqual(new Set(fks.map(x => x.conname)), new Set(expectedConstraints), 'All composite foreign keys must be installed.');
    const indexes = await prisma.$queryRawUnsafe(
      "SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname = ANY($1::text[])",
      expectedUniqueIndexes
    );
    assert.deepEqual(new Set(indexes.map(x => x.indexname)), new Set(expectedUniqueIndexes), 'All composite parent unique indexes must be installed.');

    await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('INSERT INTO "Organization" ("id","subdomain","name") VALUES ($1,$2,$3),($4,$5,$6)',
        ids.orgA, ids.orgA, 'CI tenant FK fixture A', ids.orgB, ids.orgB, 'CI tenant FK fixture B');
      await tx.$executeRawUnsafe('INSERT INTO "Student" ("id","organizationId","studentId","fullName","yearLevel") VALUES ($1,$2,$3,$4,$5)',
        ids.studentB, ids.orgB, 'STUDENT-FK-B', 'Synthetic FK Student', '1');
      await tx.$executeRawUnsafe('INSERT INTO "TenantUser" ("id","organizationId","userId","fullName","username","email","role","allowedTabs","status","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())',
        ids.tenantUserB, ids.orgB, 'user-' + ids.tenantUserB, 'Synthetic FK Officer', 'user-' + ids.tenantUserB, ids.tenantUserB + '@example.invalid', 'Admin', 'dashboard', 'Active');

      const checks = [
        { table: 'Enrollment', columns: '"id","organizationId","studentId"', values: "('" + ids.enrollment + "','" + ids.orgA + "','" + ids.studentB + "')" },
        { table: 'MobileSession', columns: '"id","tokenHash","tenantUserId","organizationId","expiresAt"', values: "('" + ids.session + "','" + ids.session + "','" + ids.tenantUserB + "','" + ids.orgA + "',NOW() + INTERVAL '1 hour')" }
      ];
      const blocks = checks.map(item =>
        "BEGIN INSERT INTO \"" + item.table + "\" (" + item.columns + ") VALUES " + item.values +
        "; RAISE EXCEPTION 'cross-organization insert unexpectedly succeeded'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;"
      );
      for (const body of blocks) await tx.$executeRawUnsafe('DO $$ ' + body + ' $$');
      await tx.$executeRawUnsafe('DELETE FROM "Organization" WHERE "id" IN ($1,$2)', ids.orgA, ids.orgB);
    });
  } finally {
    await prisma.$disconnect();
  }
});
