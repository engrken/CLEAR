import test from 'node:test';
import assert from 'node:assert/strict';
import { hashGlobalAdminAuditRecord, verifyGlobalAdminAuditChain } from '../lib/global-admin-audit-core.ts';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('global administrator audit SHA-256 chain validates ordered records and detects edits or gaps', () => {
  const first = {
    id: 'audit-1', sequenceNumber: 1n, previousHash: null, actorEmail: 'owner@example.invalid',
    targetEmail: 'admin@example.invalid', action: 'INVITE_GLOBAL_ADMIN', details: null,
    createdAt: new Date('2026-12-25T10:00:00.000Z')
  };
  const firstHash = hashGlobalAdminAuditRecord(first);
  const second = {
    id: 'audit-2', sequenceNumber: 2n, previousHash: firstHash, actorEmail: 'owner@example.invalid',
    targetEmail: 'admin@example.invalid', action: 'ACTIVATE_GLOBAL_ADMIN', details: 'Verified by OTP',
    createdAt: new Date('2026-12-25T10:01:00.000Z')
  };
  const secondHash = hashGlobalAdminAuditRecord(second);
  const records = [
    { ...first, entryHash: firstHash },
    { ...second, entryHash: secondHash }
  ];
  assert.equal(verifyGlobalAdminAuditChain(records), true);
  assert.equal(verifyGlobalAdminAuditChain([]), true);
  assert.equal(
    verifyGlobalAdminAuditChain([records[0]]),
    true,
    "a valid prefix cannot prove the latest tail was not truncated without an external anchor"
  );
  assert.equal(verifyGlobalAdminAuditChain([records[1]]), false);
  assert.equal(verifyGlobalAdminAuditChain([{ ...records[0], action: 'REVOKE_GLOBAL_ADMIN' }, records[1]]), false);
  assert.equal(verifyGlobalAdminAuditChain([{ ...records[0], entryHash: '0'.repeat(64) }]), false);
});

test('all global administrator event writers use the integrity-checked appender', () => {
  const actions = read('../app/dashboard/provisions/super-admin-actions.ts');
  const otp = read('../lib/super-admin-otp.ts');
  const appender = read('../lib/global-admin-audit.ts');
  assert.match(actions, /appendGlobalAdminAudit\(tx/);
  assert.match(otp, /appendGlobalAdminAudit\(tx/);
  assert.doesNotMatch(actions, /globalAdminAudit\.create/);
  assert.doesNotMatch(otp, /globalAdminAudit\.create/);
  assert.match(appender, /pg_advisory_xact_lock/);
  assert.match(appender, /verifyGlobalAdminAuditChain\(existing\)/);
});

test('audit storage has a backfilled sequence, immutable database triggers and visible integrity status', () => {
  const schema = read('../prisma/schema.prisma');
  const migration = read('../prisma/migrations/20261225000200_global_admin_audit_integrity/migration.sql');
  const page = read('../app/dashboard/provisions/security-audit/page.tsx');
  assert.match(schema, /sequenceNumber\s+BigInt\s+@unique/);
  assert.match(schema, /entryHash\s+String\s+@unique/);
  assert.match(migration, /WITH RECURSIVE ordered AS/);
  assert.ok(migration.includes("AS $audit$"), "the audit INSERT trigger function uses its explicit dollar-quote delimiter");
  assert.ok(migration.includes("$audit$;"), "the audit INSERT trigger function closes its explicit dollar-quote delimiter");
  assert.match(migration, /pg_advisory_xact_lock\(202612250001::bigint\)/);
  assert.match(migration, /Older application instances omit these new columns/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON "GlobalAdminAudit"/);
  assert.match(migration, /BEFORE TRUNCATE ON "GlobalAdminAudit"/);
  assert.match(migration, /REVOKE UPDATE, DELETE, TRUNCATE/);
  assert.match(page, /verifyGlobalAdminAuditChain\(integrityRows\)/);
  assert.match(page, /Tail truncation is not detectable/);
  assert.match(page, /orderBy: \{ sequenceNumber: 'desc' \}/);
  assert.match(page, /AUDIT INTEGRITY FAILURE/);
});
