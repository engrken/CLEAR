import 'server-only';
import { createWebHandoffTicket } from '@/lib/mobile/web-handoff-ticket.mjs';
import {
  withGlobalAdminContextTransaction,
  withOrganizationContextTransaction,
  type GlobalAdminTransactionPrincipal,
} from '@/lib/tenant-context';
import { isOrganizationActive } from '@/lib/roles';

const WEB_ORIGIN = 'https://clearsys.vercel.app';
export const GLOBAL_WEB_PATHS = new Set(['/dashboard/provisions', '/dashboard/provisions/maintenance']);

export const OFFICER_WEB_PATHS = new Set(["/summary","/students","/clearance","/collections","/collections/history","/remittances","/penalties","/advances","/liquidations","/collectibles","/reports","/void","/realign","/users","/setup","/arrears-reconciliation","/cashier-remittance"]);

/** Route destinations are fixed, tenant-scoped, and cannot contain query strings. */
export function isAllowedOfficerHandoffDestination(destination: string, slug: string): boolean {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return false;
  const base = `/department/${slug}`;
  return destination === base || (destination.startsWith(base + '/') &&
    OFFICER_WEB_PATHS.has(destination.slice(base.length)));
}

/** Handoff remains disabled except for the explicitly gated Production/main rollout. */
export function isWebHandoffEnabled() {
  return process.env.MOBILE_WEB_HANDOFF_ENABLED === 'true' &&
    process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main';
}

type OfficerWebHandoffInput = {
  principalType: 'officer';
  principalId: string;
  organizationId: string;
  mobileSessionId: string;
  destination: string;
};

type GlobalWebHandoffInput = {
  principalType: 'global';
  principalId: string;
  organizationId: null;
  mobileSessionId: string;
  destination: string;
  globalAdminPrincipal: GlobalAdminTransactionPrincipal;
};

/**
 * Creates or revokes officer tickets only after the mobile session, officer and
 * Organization are revalidated inside the same organization-context transaction.
 */
export async function issueWebHandoff(input: OfficerWebHandoffInput | GlobalWebHandoffInput) {
  if (!isWebHandoffEnabled()) throw new Error('Web handoff is disabled.');
  const key = process.env.MOBILE_WEB_HANDOFF_SECRET;
  if (!key || key.length < 32) throw new Error('Web handoff signing key is not configured.');

  if (input.principalType === 'officer') {
    const slug = input.destination.match(/^\/department\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/|$)/)?.[1] || '';
    if (!isAllowedOfficerHandoffDestination(input.destination, slug)) {
      throw new Error('Invalid tenant destination.');
    }

    const { ticket, ticketHash, expiresAt } = createWebHandoffTicket(key);
    await withOrganizationContextTransaction(input.organizationId, async tx => {
      const now = new Date();
      // Follow the mutation path's lock order: Organization -> TenantUser ->
      // MobileSession. Locking only after the user row would deadlock against
      // deactivation/email-rotation transactions that revoke sessions.
      const organizationLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Organization" WHERE "id" = ${input.organizationId} FOR SHARE
      `;
      const userLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "TenantUser"
        WHERE "id" = ${input.principalId} AND "organizationId" = ${input.organizationId}
        FOR SHARE
      `;
      const sessionLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "MobileSession"
        WHERE "id" = ${input.mobileSessionId}
          AND "organizationId" = ${input.organizationId}
          AND "tenantUserId" = ${input.principalId}
        FOR UPDATE
      `;
      if (organizationLock.length !== 1 || userLock.length !== 1 || sessionLock.length !== 1) {
        throw new Error('The officer mobile session is no longer valid for this organization.');
      }
      const session = await tx.mobileSession.findFirst({
        where: {
          id: input.mobileSessionId,
          organizationId: input.organizationId,
          tenantUserId: input.principalId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        include: { TenantUser: true, Organization: true },
      });
      if (!session || session.TenantUser.status !== 'Active' ||
          session.TenantUser.organizationId !== session.Organization.id ||
          session.Organization.id !== input.organizationId ||
          !isOrganizationActive(session.Organization) ||
          !isAllowedOfficerHandoffDestination(input.destination, session.Organization.subdomain)) {
        throw new Error('The officer mobile session is no longer valid for this organization.');
      }

      await tx.mobileWebHandoff.updateMany({
        where: {
          mobileSessionId: session.id,
          principalType: 'officer',
          principalId: session.TenantUser.id,
          organizationId: session.Organization.id,
          consumedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      await tx.mobileWebHandoff.create({
        data: {
          ticketHash,
          expiresAt,
          principalType: 'officer',
          principalId: session.TenantUser.id,
          organizationId: session.Organization.id,
          mobileSessionId: session.id,
          destination: input.destination,
        },
      });
    });
    return { url: `${WEB_ORIGIN}/auth/mobile-handoff?ticket=${encodeURIComponent(ticket)}` };
  }

  if (!GLOBAL_WEB_PATHS.has(input.destination) ||
      input.globalAdminPrincipal.id !== input.principalId ||
      !input.globalAdminPrincipal.email.trim()) {
    throw new Error('Invalid global destination or administrator identity.');
  }

  const { ticket, ticketHash, expiresAt } = createWebHandoffTicket(key);
  await withGlobalAdminContextTransaction(input.globalAdminPrincipal, async tx => {
    const now = new Date();
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "GlobalMobileSession"
      WHERE "id" = ${input.mobileSessionId}
        AND "globalAdminId" = ${input.principalId}
        AND lower("adminEmail") = lower(${input.globalAdminPrincipal.email})
        AND "globalAdminVersion" = ${input.globalAdminPrincipal.sessionVersion}
        AND "revokedAt" IS NULL AND "expiresAt" > ${now}
      FOR UPDATE
    `;
    if (locked.length !== 1) throw new Error('The Global Super Admin mobile session is no longer valid.');
    const session = await tx.globalMobileSession.findFirst({
      where: {
        id: input.mobileSessionId,
        globalAdminId: input.principalId,
        adminEmail: { equals: input.globalAdminPrincipal.email, mode: 'insensitive' },
        globalAdminVersion: input.globalAdminPrincipal.sessionVersion,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: { id: true, adminEmail: true, globalAdminId: true, globalAdminVersion: true },
    });
    if (!session) throw new Error('The Global Super Admin mobile session is no longer valid.');

    if (input.principalId !== 'bootstrap') {
      const admin = await tx.globalSuperAdmin.findUnique({
        where: { id: input.principalId },
        select: { id: true, email: true, status: true, sessionVersion: true, disabledAt: true, revokedAt: true },
      });
      if (!admin || admin.status !== 'Active' || admin.disabledAt || admin.revokedAt ||
          admin.email.trim().toLowerCase() !== input.globalAdminPrincipal.email.trim().toLowerCase() ||
          admin.sessionVersion !== input.globalAdminPrincipal.sessionVersion) {
        throw new Error('The Global Super Admin identity is no longer active.');
      }
    } else if (input.globalAdminPrincipal.sessionVersion !== 1) {
      throw new Error('The configured Global Super Admin identity is invalid.');
    }

    await tx.mobileWebHandoff.updateMany({
      where: {
        mobileSessionId: session.id,
        principalType: 'global',
        principalId: session.globalAdminId,
        organizationId: null,
        consumedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
    await tx.mobileWebHandoff.create({
      data: {
        ticketHash,
        expiresAt,
        principalType: 'global',
        principalId: session.globalAdminId,
        organizationId: null,
        mobileSessionId: session.id,
        destination: input.destination,
      },
    });
  });

  return { url: `${WEB_ORIGIN}/auth/mobile-handoff?ticket=${encodeURIComponent(ticket)}` };
}
