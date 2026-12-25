// lib/super-admin.ts
import 'server-only';
import {
  findPublicGlobalAdminIdentityCandidate,
  findPublicGlobalAdminSessionCandidate,
  findPublicReservedGlobalAdminEmails
} from '@/lib/super-admin-identity-context';
import { isBootstrapAdminEnabled, matchesConfiguredBootstrapEmail } from '@/lib/bootstrap-admin-policy';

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

const isValidGlobalAdminEmail = (email: string) =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export type GlobalIdentity = {
  id: string;
  email: string;
  fullName: string;
  sessionVersion: number;
  source: 'bootstrap' | 'database';
};

export async function findEligibleGlobalAdmin(email: string):
  Promise<GlobalIdentity | null> {
  const clean = normalizeGlobalAdminEmail(email);
  if (!isValidGlobalAdminEmail(clean)) return null;
  if (isConfiguredBootstrapAdminEmail(clean)) {
    if (!isSuperAdminEmail(clean)) return null;
    return {
      id: 'bootstrap', email: clean, fullName: 'Primary Super Admin',
      sessionVersion: 1, source: 'bootstrap',
    };
  }
  const row = await findPublicGlobalAdminIdentityCandidate(clean);
  if (!row || (row.status !== 'Active' && row.status !== 'Pending')) return null;
  if (row.status === 'Pending' && row.invitationExpiresAt <= new Date()) return null;
  return { id: row.id, email: row.email, fullName: row.fullName,
    sessionVersion: row.sessionVersion, source: 'database' };
}

export async function isGlobalSuperAdminEmail(email: string): Promise<boolean> {
  return (await findEligibleGlobalAdmin(email)) !== null;
}

/**
 * Minimal identity-registry lookup used only to prevent a reserved global
 * administrator email from being registered or promoted as a tenant officer.
 * It returns matching email strings only; each candidate is selected through
 * the exact transaction-local email selector, never by directory enumeration.
 */
export async function findReservedGlobalAdminEmails(values: readonly unknown[]): Promise<Set<string>> {
  const emails = [...new Set(values.map(normalizeGlobalAdminEmail).filter(Boolean))];
  if (emails.length === 0) return new Set();
  const reserved = new Set(emails.filter(isConfiguredBootstrapAdminEmail));
  const rows = await findPublicReservedGlobalAdminEmails(emails);
  for (const email of rows) reserved.add(normalizeGlobalAdminEmail(email));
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
  if (!isValidGlobalAdminEmail(email) ||
      String(user.role || '').replace(/[\s_-]/g, '').toLowerCase() !== 'superadmin') return null;
  if (isConfiguredBootstrapAdminEmail(email)) {
    if (!isSuperAdminEmail(email)) return null;
    if (user.globalAdminId && user.globalAdminId !== 'bootstrap') return null;
    return { id: 'bootstrap', email, fullName: 'Primary Super Admin',
      sessionVersion: 1, source: 'bootstrap' };
  }
  const id = typeof user.globalAdminId === 'string' ? user.globalAdminId.trim() : '';
  const sessionVersion = user.globalAdminVersion;
  if (!id || typeof sessionVersion !== 'number' || !Number.isSafeInteger(sessionVersion)) return null;
  const row = await findPublicGlobalAdminSessionCandidate({ id, email, sessionVersion });
  if (!row) return null;
  return { id: row.id, email: row.email, fullName: row.fullName,
    sessionVersion: row.sessionVersion, source: 'database' };
}
