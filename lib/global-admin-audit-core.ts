import { createHash } from "node:crypto";

export type GlobalAdminAuditRecord = {
  id: string;
  sequenceNumber: bigint;
  previousHash: string | null;
  entryHash: string;
  actorEmail: string;
  targetEmail: string;
  action: string;
  details: string | null;
  createdAt: Date;
};

export type GlobalAdminAuditHashInput = Omit<GlobalAdminAuditRecord, "entryHash">;

function encodeField(value: string | bigint | Date | null): string {
  if (value === null) return "-1:";
  const rendered = value instanceof Date
    ? value.toISOString()
    : typeof value === "bigint" ? value.toString() : value;
  return Buffer.byteLength(rendered, "utf8") + ":" + rendered;
}

export function hashGlobalAdminAuditRecord(record: GlobalAdminAuditHashInput): string {
  const canonical = [
    record.id,
    record.sequenceNumber,
    record.previousHash,
    record.actorEmail,
    record.targetEmail,
    record.action,
    record.details,
    record.createdAt
  ].map(encodeField).join("");
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function verifyGlobalAdminAuditChain(records: readonly GlobalAdminAuditRecord[]): boolean {
  let expectedSequence = 1n;
  let expectedPreviousHash: string | null = null;
  try {
    for (const record of records) {
      if (record.sequenceNumber !== expectedSequence || record.previousHash !== expectedPreviousHash) {
        return false;
      }
      if (!/^[a-f0-9]{64}$/.test(record.entryHash) ||
          hashGlobalAdminAuditRecord(record) !== record.entryHash) {
        return false;
      }
      expectedSequence += 1n;
      expectedPreviousHash = record.entryHash;
    }
    return true;
  } catch {
    return false;
  }
}
