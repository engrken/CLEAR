import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { hashGlobalAdminAuditRecord, verifyGlobalAdminAuditChain } from "./global-admin-audit-core";

type AuditTransaction = Prisma.TransactionClient;
type AuditEventInput = {
  actorEmail: string;
  targetEmail: string;
  action: string;
  details?: string | null;
};

const AUDIT_LOCK_KEY = 202612250001n;

export async function appendGlobalAdminAudit(tx: AuditTransaction, event: AuditEventInput) {
  // Serialize writers so sequence allocation and chain linking are atomic.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${AUDIT_LOCK_KEY}::bigint)`;

  const existing = await tx.globalAdminAudit.findMany({
    orderBy: { sequenceNumber: "asc" },
    select: {
      id: true,
      sequenceNumber: true,
      previousHash: true,
      entryHash: true,
      actorEmail: true,
      targetEmail: true,
      action: true,
      details: true,
      createdAt: true
    }
  });
  if (!verifyGlobalAdminAuditChain(existing)) {
    throw new Error("Global administrator audit integrity verification failed; refusing to append.");
  }

  const latest = existing[existing.length - 1];
  const record = {
    id: randomUUID(),
    sequenceNumber: (latest?.sequenceNumber ?? 0n) + 1n,
    previousHash: latest?.entryHash ?? null,
    actorEmail: event.actorEmail,
    targetEmail: event.targetEmail,
    action: event.action,
    details: event.details ?? null,
    createdAt: new Date()
  };
  const entryHash = hashGlobalAdminAuditRecord(record);
  return tx.globalAdminAudit.create({ data: { ...record, entryHash } });
}
