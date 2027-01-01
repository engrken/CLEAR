// lib/super-admin.ts
import 'server-only';
import type { Prisma } from '@prisma/client';
import {
  withGlobalAdminContextTransaction,
  withGlobalAdminOtpContextTransaction,
  withGlobalAdminIdentityRegistryContextTransaction
} from '@/lib/tenant-context';
import { isBootstrapAdminEnabled, matchesConfiguredBootstrapEmail } from '@/lib/bootstrap-admin-policy';
import { lockAndCheckBootstrapAdminRevocation, withTransactionLocalGlobalAdminIdentityRegistryContext } from '@/lib/tenant-context-core';

// Environment-configured break-glass identity, with an explicit disable switch.
export function isConfiguredBootstrapAdminEmail(email?: string | null): boolean {
  return matchesConfiguredBootstrapEmail(email, process.env.SUPER_ADMIN_EMAIL);
}

export function isSuperAdminEmail(email?: string | null): boolean {
  return isConfiguredBootstrapAdminEmail(email) &&
    isBootstrapAdminEnabled(process.env.BOOTSTRAP_SUPER_ADMIN_ENABLED);
}

export const normalizeGlobalAdminEmail = (value: unknown) =>
  String(value ?? '').trim().toLowerCase();

export type GlobalIdentity = {
  id: string;
  email: string;
  fullName: string;
  sessionVersion: number;
  source: 'bootstrap' | 'database';
};

export async function findEligibleGlobalAdminInTransaction(
  tx: Prisma.TransactionClient,
  email: string
): Promise<GlobalIdentity | null> {
  const clean = normalizeGlobalAdminEmail(email);
  if (!clean) return null;
  if (isConfiguredBootstrapAdminEmail(clean)) {
    if (!isSuperAdminEmail(clean) || await lockAndCheckBootstrapAdminRevocation(tx, clean)) return null;
    return {
      id: 'bootstrap', email: clean, fullName: 'Primary Super Admin',
      sessionVersion: 1, source: 'bootstrap',
    };
  }

  const rows = await tx.$queryRawUnsafe<Array<{
    id: string;
    email: string;
    fullName: string;
    status: string;
    invitationExpiresAt: Date;
    sessionVersion: number;
  }>>(
    'SELECT "id", "email", "fullName", "status", "invitationExpiresAt", "sessionVersion" ' +
    'FROM "GlobalSuperAdmin" WHERE lower(btrim("email")) = $1 FOR SHARE',
    clean
  );
  const row = rows[0];
  if (!row || (row.status !== 'Active' && row.status !== 'Pending')) return null;
  if (row.status === 'Pending' && row.invitationExpiresAt <= new Date()) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    sessionVersion: row.sessionVersion,
    source: 'database'
  };
}

export async function findEligibleGlobalAdmin(email: string): Promise<GlobalIdentity | null> {
  const clean = normalizeGlobalAdminEmail(email);
  if (!clean) return null;
  return withGlobalAdminOtpContextTransaction(clean, tx =>
    findEligibleGlobalAdminInTransaction(tx, clean)
  );
}

export async function isGlobalSuperAdminEmail(email: string): Promise<boolean> {
  return (await findEligibleGlobalAdmin(email)) !== null;
}

/**
 * Minimal identity-registry lookup used only to prevent a reserved global
 * administrator email from being registered or promoted as a tenant officer.
 * It returns matching email strings only; it is not a general global-admin
 * data access capability and must not be used for tenant business queries.
 */
/**
 * Reserved-email lookup for a caller that already owns a transaction. This
 * keeps the identity-registry capability inside the same transaction as a
 * tenant officer create/update, avoiding a split preflight/write sequence.
 */
export async function findReservedGlobalAdminEmailsInTransaction(
  transaction: Prisma.TransactionClient,
  values: readonly unknown[]
): Promise<Set<string>> {
  const emails = [...new Set(values.map(normalizeGlobalAdminEmail).filter(Boolean))];
  if (emails.length > 100) throw new Error('Too many Global Admin email candidates.');
  const reserved = new Set(emails.filter(isConfiguredBootstrapAdminEmail));
  if (emails.length === 0) return reserved;

  return withTransactionLocalGlobalAdminIdentityRegistryContext<Prisma.TransactionClient, Set<string>>(
    async callback => callback(transaction),
    emails,
    async scopedTransaction => {
      const globalAdmins = await scopedTransaction.globalSuperAdmin.findMany({
        where: { email: { in: emails } },
        select: { email: true },
      });
      const bootstrapRevocations = await scopedTransaction.globalAdminBootstrapRevocation.findMany({
        where: { email: { in: emails } },
        select: { email: true },
      });
      for (const row of globalAdmins) reserved.add(normalizeGlobalAdminEmail(row.email));
      for (const row of bootstrapRevocations) reserved.add(normalizeGlobalAdminEmail(row.email));
      return reserved;
    }
  );
}

export async function findReservedGlobalAdminEmails(values: readonly unknown[]): Promise<Set<string>> {
  const emails = [...new Set(values.map(normalizeGlobalAdminEmail).filter(Boolean))];
  if (emails.length === 0) return new Set();
  const reserved = new Set(emails.filter(isConfiguredBootstrapAdminEmail));
  const { globalAdmins, bootstrapRevocations } = await withGlobalAdminIdentityRegistryContextTransaction(
    emails,
    async tx => {
      const globalAdmins = await tx.globalSuperAdmin.findMany({
        where: { email: { in: emails } },
        select: { email: true },
      });
      const bootstrapRevocations = await tx.globalAdminBootstrapRevocation.findMany({
        where: { email: { in: emails } },
        select: { email: true },
      });
      return { globalAdmins, bootstrapRevocations };
    }
  );
  for (const row of globalAdmins) reserved.add(normalizeGlobalAdminEmail(row.email));
  for (const row of bootstrapRevocations) reserved.add(normalizeGlobalAdminEmail(row.email));
  return reserved;
}

export async function isReservedGlobalAdminEmail(email: unknown): Promise<boolean> {
  const clean = normalizeGlobalAdminEmail(email);
  if (!clean) return false;
  return (await findReservedGlobalAdminEmails([clean])).has(clean);
}

/** DB membership is revalidated on EVERY privileged request, not trusted from JWT alone. */
export async function verifyGlobalAdminSession(user: {
  email?: string | null; role?: string | null;
  globalAdminId?: string | null; globalAdminVersion?: number | null;
}): Promise<GlobalIdentity | null> {
  const email = normalizeGlobalAdminEmail(user.email);
  if (!email || String(user.role || '').replace(/[\s_-]/g, '').toLowerCase() !== 'superadmin') return null;
  if (isConfiguredBootstrapAdminEmail(email)) {
    if (!isSuperAdminEmail(email)) return null;
    if (user.globalAdminId && user.globalAdminId !== 'bootstrap') return null;
    try {
      const revoked = await withGlobalAdminOtpContextTransaction(email, tx =>
        lockAndCheckBootstrapAdminRevocation(tx, email)
      );
      if (revoked) return null;
    } catch {
      return null;
    }
    return {
      id: 'bootstrap', email, fullName: 'Primary Super Admin',
      sessionVersion: 1, source: 'bootstrap',
    };
  }
  if (!user.globalAdminId || !Number.isSafeInteger(user.globalAdminVersion)) return null;

  try {
    return await withGlobalAdminContextTransaction({
      id: user.globalAdminId,
      email,
      sessionVersion: user.globalAdminVersion as number
    }, async tx => {
      const row = await tx.globalSuperAdmin.findUnique({
        where: { id: user.globalAdminId! },
        select: { id: true, email: true, fullName: true, status: true, sessionVersion: true },
      });
      if (!row || normalizeGlobalAdminEmail(row.email) !== email || row.status !== 'Active' ||
          row.sessionVersion !== user.globalAdminVersion) return null;
      return {
        id: row.id,
        email: row.email,
        fullName: row.fullName,
        sessionVersion: row.sessionVersion,
        source: 'database',
      };
    });
  } catch {
    return null;
  }
}
