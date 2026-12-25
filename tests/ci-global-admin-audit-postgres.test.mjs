import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  hashGlobalAdminAuditRecord,
  verifyGlobalAdminAuditChain
} from "../lib/global-admin-audit-core.ts";

const expectedDatabaseUrl =
  "postgresql://clear_ci:clear_ci@127.0.0.1:5432/clear_security_ci?schema=public";

if (
  process.env.CI !== "true" ||
  process.env.CLEAR_AUDIT_TEST_ENABLED !== "1" ||
  process.env.DATABASE_URL !== expectedDatabaseUrl
) {
  throw new Error("REFUSING global-admin audit integration test outside its disposable PostgreSQL service.");
}

const prisma = new PrismaClient();

async function appendUsingApplicationHash(eventSuffix) {
  return prisma.$transaction(async tx => {
    await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(202612250001::bigint)");
    const previousRows = await tx.globalAdminAudit.findMany({
      orderBy: { sequenceNumber: "asc" },
      select: {
        id: true, sequenceNumber: true, previousHash: true, entryHash: true,
        actorEmail: true, targetEmail: true, action: true, details: true, createdAt: true
      }
    });
    assert.equal(verifyGlobalAdminAuditChain(previousRows), true);

    const latest = previousRows.at(-1);
    const record = {
      id: randomUUID(),
      sequenceNumber: (latest?.sequenceNumber ?? 0n) + 1n,
      previousHash: latest?.entryHash ?? null,
      actorEmail: "ci-security-owner@example.invalid",
      targetEmail: "ci-target-" + eventSuffix + "@example.invalid",
      action: "CI_AUDIT_APPEND_" + eventSuffix,
      details: "synthetic PostgreSQL hash parity check",
      createdAt: new Date()
    };
    const entryHash = hashGlobalAdminAuditRecord(record);
    return tx.globalAdminAudit.create({ data: { ...record, entryHash } });
  });
}

test("PostgreSQL audit trigger matches TypeScript SHA-256, serializes concurrent appends, and rejects mutation", {
  timeout: 60_000
}, async () => {
  try {
    const before = await prisma.globalAdminAudit.findMany({
      orderBy: { sequenceNumber: "asc" },
      select: {
        id: true, sequenceNumber: true, previousHash: true, entryHash: true,
        actorEmail: true, targetEmail: true, action: true, details: true, createdAt: true
      }
    });
    assert.equal(verifyGlobalAdminAuditChain(before), true, "migration backfill must start with a valid chain");

    const [first, second] = await Promise.all([
      appendUsingApplicationHash("parallel-a"),
      appendUsingApplicationHash("parallel-b")
    ]);
    const pair = [first.sequenceNumber, second.sequenceNumber].sort((a, b) => a < b ? -1 : 1);
    assert.equal(pair[1] - pair[0], 1n, "concurrent appends must receive consecutive sequence numbers");

    const legacyId = randomUUID();
    await prisma.$executeRawUnsafe(
      'INSERT INTO "GlobalAdminAudit" ("id", "actorEmail", "targetEmail", "action") VALUES ($1, $2, $3, $4)',
      legacyId,
      "ci-legacy-writer@example.invalid",
      "ci-legacy-target@example.invalid",
      "CI_AUDIT_LEGACY_INSERT"
    );

    const rows = await prisma.globalAdminAudit.findMany({
      orderBy: { sequenceNumber: "asc" },
      select: {
        id: true, sequenceNumber: true, previousHash: true, entryHash: true,
        actorEmail: true, targetEmail: true, action: true, details: true, createdAt: true
      }
    });
    assert.equal(verifyGlobalAdminAuditChain(rows), true, "concurrent and legacy inserts must preserve the full chain");

    const legacy = rows.find(row => row.id === legacyId);
    assert.ok(legacy, "the database trigger should accept a legacy insert that omits chain fields");
    const { entryHash: _entryHash, ...legacyHashInput } = legacy;
    assert.equal(legacy.entryHash, hashGlobalAdminAuditRecord(legacyHashInput));

    const target = rows.find(row => row.id === first.id);
    assert.ok(target);
    await assert.rejects(
      prisma.$executeRawUnsafe(
        'UPDATE "GlobalAdminAudit" SET "action" = $1 WHERE "id" = $2',
        "CI_AUDIT_TAMPERED",
        target.id
      ),
      "ordinary UPDATE must be rejected"
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('DELETE FROM "GlobalAdminAudit" WHERE "id" = $1', target.id),
      "ordinary DELETE must be rejected"
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('TRUNCATE TABLE "GlobalAdminAudit"'),
      "TRUNCATE must be rejected"
    );
  } finally {
    await prisma.$disconnect();
  }
});
