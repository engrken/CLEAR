import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext
} from '@/lib/tenant-context-core';

const READ_ONLY_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000
} as const;

const normalizeEmail = (value: unknown) => String(value ?? '').trim().toLowerCase();
const validEmail = (value: string) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export type PublicGlobalAdminIdentityCandidate = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  invitationExpiresAt: Date;
  sessionVersion: number;
};

/**
 * Read-only exact-email discovery for a Global Super Admin. The email selector
 * is transaction-local so future RLS can compare it directly with the existing
 * GlobalSuperAdmin.email column; it is never a caller-controlled SQL fragment.
 */
export async function findPublicGlobalAdminIdentityCandidate(
  email: string
): Promise<PublicGlobalAdminIdentityCandidate | null> {
  const normalizedEmail = normalizeEmail(email);
  if (!validEmail(normalizedEmail)) {
    throw new Error('A valid Global Super Admin email selector is required.');
  }

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, PublicGlobalAdminIdentityCandidate | null>(
      async callback => callback(transaction),
      normalizedEmail,
      TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmail,
      scopedTransaction => scopedTransaction.globalSuperAdmin.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          invitationExpiresAt: true,
          sessionVersion: true
        }
      })
    );
  }, READ_ONLY_OPTIONS);
}

export type PublicGlobalAdminSessionCandidate = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  sessionVersion: number;
};

/** Read-only bootstrap that selects one active session principal by ID, email and version. */
export async function findPublicGlobalAdminSessionCandidate(input: {
  id: string;
  email: string;
  sessionVersion: number;
}): Promise<PublicGlobalAdminSessionCandidate | null> {
  const id = typeof input?.id === 'string' ? input.id.trim() : '';
  const email = normalizeEmail(input?.email);
  const version = input?.sessionVersion;
  if (!id || id.length > 255 || !validEmail(email) ||
      !Number.isSafeInteger(version) || version < 1) {
    throw new Error('A valid Global Super Admin session selector is required.');
  }

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, PublicGlobalAdminSessionCandidate | null>(
      async callback => callback(transaction),
      id,
      TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminSessionId,
      idTx => withTransactionLocalTenantContext<Prisma.TransactionClient, PublicGlobalAdminSessionCandidate | null>(
        async callback => callback(idTx),
        String(version),
        TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminSessionVersion,
        versionTx => withTransactionLocalTenantContext<Prisma.TransactionClient, PublicGlobalAdminSessionCandidate | null>(
          async callback => callback(versionTx),
          email,
          TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmail,
          scopedTransaction => scopedTransaction.globalSuperAdmin.findFirst({
            where: { id, email, status: 'Active', sessionVersion: version },
            select: { id: true, email: true, fullName: true, status: true, sessionVersion: true }
          })
        )
      )
    );
  }, READ_ONLY_OPTIONS);
}

/**
 * Checks only the exact normalized addresses supplied by the caller. Each row
 * lookup is separately bound to the transaction-local email selector and no
 * GlobalSuperAdmin directory enumeration is exposed.
 */
export async function findPublicReservedGlobalAdminEmails(
  emails: readonly string[]
): Promise<string[]> {
  const normalizedEmails = [...new Set(emails.map(normalizeEmail).filter(validEmail))];
  if (normalizedEmails.length === 0) return [];

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const reserved: string[] = [];
    // Keep the transaction-local JSON selector comfortably below PostgreSQL's
    // per-setting size limits while avoiding one query per roster email.
    for (let offset = 0; offset < normalizedEmails.length; offset += 20) {
      const batch = normalizedEmails.slice(offset, offset + 20);
      const batchSelector = JSON.stringify(batch);
      const rows = await withTransactionLocalTenantContext<Prisma.TransactionClient, Array<{ email: string }>>(
        async callback => callback(transaction),
        batchSelector,
        TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmailList,
        scopedTransaction => scopedTransaction.globalSuperAdmin.findMany({
          where: { email: { in: batch } },
          select: { email: true }
        })
      );
      for (const row of rows) reserved.push(normalizeEmail(row.email));
    }
    return reserved;
  }, READ_ONLY_OPTIONS);
}
