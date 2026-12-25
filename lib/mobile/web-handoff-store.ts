import 'server-only';
import { hashWebHandoffTicket } from '@/lib/mobile/web-handoff-ticket.mjs';
import { effectiveTabs, isOrganizationActive } from '@/lib/roles';
import { maintenanceForTenant } from '@/lib/maintenance/service';
import {
  findPublicMobileWebHandoffCandidate,
  withGlobalAdminContextTransaction,
  withOrganizationContextTransaction,
} from '@/lib/tenant-context';
import { GLOBAL_WEB_PATHS, isAllowedOfficerHandoffDestination } from '@/lib/mobile/web-handoff-issue';

const GLOBAL_ALLOWED_TABS = [
  'tab-overview', 'tab-students', 'tab-clearance', 'tab-payment',
  'tab-remittances', 'tab-penalties', 'tab-advances', 'tab-audit',
  'tab-collectibles', 'tab-reports', 'tab-void', 'tab-report',
  'tab-transfer', 'tab-users', 'tab-setup',
];

/**
 * Redeems and validates a one-time ticket inside the correct authorization
 * context. The exact ticket hash is used only for a read-only bootstrap; the
 * actual consume and source-session revalidation happen atomically under the
 * owning organization or Global Super Admin transaction.
 *
 * Invalid source sessions still burn the ticket, preserving the existing
 * consume-before-login behavior and preventing replay.
 */
export async function consumeWebHandoffTicket(ticket: string, signingKey: string) {
  const ticketHash = hashWebHandoffTicket(ticket, signingKey);
  const candidate = await findPublicMobileWebHandoffCandidate(ticketHash);
  if (!candidate || candidate.consumedAt || candidate.revokedAt ||
      candidate.expiresAt <= new Date()) return null;

  if (candidate.principalType === 'officer' && candidate.organizationId) {
    return withOrganizationContextTransaction(candidate.organizationId, async tx => {
      const now = new Date();
      // Lock the source session and its current tenant identity before locking
      // the handoff row. Issuance takes the same lock order, avoiding deadlocks.
      // Keep the same lock order as ticket issuance and the officer
      // mutation paths: Organization -> TenantUser -> MobileSession.
      const organizationLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Organization" WHERE "id" = ${candidate.organizationId} FOR SHARE
      `;
      const userLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "TenantUser"
        WHERE "id" = ${candidate.principalId} AND "organizationId" = ${candidate.organizationId}
        FOR SHARE
      `;
      const sessionLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "MobileSession"
        WHERE "id" = ${candidate.mobileSessionId}
          AND "organizationId" = ${candidate.organizationId}
          AND "tenantUserId" = ${candidate.principalId}
        FOR SHARE
      `;

      const claimed = await tx.mobileWebHandoff.updateMany({
        where: {
          id: candidate.id,
          ticketHash,
          principalType: 'officer',
          principalId: candidate.principalId,
          organizationId: candidate.organizationId,
          mobileSessionId: candidate.mobileSessionId,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1 || organizationLock.length !== 1 || userLock.length !== 1 || sessionLock.length !== 1) return null;

      const session = await tx.mobileSession.findFirst({
        where: {
          id: candidate.mobileSessionId,
          organizationId: candidate.organizationId,
          tenantUserId: candidate.principalId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        include: { TenantUser: true, Organization: true },
      });
      if (!session) return null;

      const officer = session.TenantUser;
      const organization = session.Organization;
      if (officer.status !== 'Active' ||
          officer.organizationId !== candidate.organizationId ||
          organization.id !== candidate.organizationId ||
          !isOrganizationActive(organization) ||
          !isAllowedOfficerHandoffDestination(candidate.destination, organization.subdomain)) {
        return null;
      }

      const maintenance = await maintenanceForTenant(organization.subdomain, tx);
      if (maintenance.mode === 'FULL') return null;

      return {
        id: officer.id,
        name: officer.fullName,
        email: officer.email,
        role: officer.role,
        organizationId: officer.organizationId,
        department: organization.subdomain,
        username: officer.username,
        allowedTabs: effectiveTabs(officer.role, officer.allowedTabs),
        handoffDestination: candidate.destination,
      };
    });
  }

  if (candidate.principalType === 'global' && candidate.organizationId === null &&
      GLOBAL_WEB_PATHS.has(candidate.destination) && candidate.globalMobileSession) {
    const globalSession = candidate.globalMobileSession;
    if (globalSession.globalAdminId !== candidate.principalId ||
        globalSession.id !== candidate.mobileSessionId ||
        globalSession.revokedAt || globalSession.expiresAt <= new Date()) return null;

    return withGlobalAdminContextTransaction({
      id: globalSession.globalAdminId,
      email: globalSession.adminEmail,
      sessionVersion: globalSession.globalAdminVersion,
    }, async tx => {
      const now = new Date();
      // Match issuance lock order: lock the global mobile session before the
      // one-time handoff row, then consume it atomically.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "GlobalMobileSession"
        WHERE "id" = ${globalSession.id}
          AND "globalAdminId" = ${globalSession.globalAdminId}
          AND lower("adminEmail") = lower(${globalSession.adminEmail})
          AND "globalAdminVersion" = ${globalSession.globalAdminVersion}
        FOR SHARE
      `;

      const claimed = await tx.mobileWebHandoff.updateMany({
        where: {
          id: candidate.id,
          ticketHash,
          principalType: 'global',
          principalId: globalSession.globalAdminId,
          organizationId: null,
          mobileSessionId: globalSession.id,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1 || locked.length !== 1) return null;

      const session = await tx.globalMobileSession.findFirst({
        where: {
          id: globalSession.id,
          globalAdminId: globalSession.globalAdminId,
          adminEmail: { equals: globalSession.adminEmail, mode: 'insensitive' },
          globalAdminVersion: globalSession.globalAdminVersion,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        select: {
          id: true, adminEmail: true, globalAdminId: true, globalAdminVersion: true,
        },
      });
      if (!session) return null;

      let identity: { id: string; email: string; fullName: string; sessionVersion: number };
      if (session.globalAdminId === 'bootstrap') {
        identity = {
          id: 'bootstrap',
          email: session.adminEmail,
          fullName: 'Primary Super Admin',
          sessionVersion: 1,
        };
      } else {
        const admin = await tx.globalSuperAdmin.findUnique({
          where: { id: session.globalAdminId },
          select: {
            id: true, email: true, fullName: true, status: true,
            sessionVersion: true, disabledAt: true, revokedAt: true,
          },
        });
        if (!admin || admin.status !== 'Active' || admin.disabledAt || admin.revokedAt ||
            admin.email.trim().toLowerCase() !== session.adminEmail.trim().toLowerCase() ||
            admin.sessionVersion !== session.globalAdminVersion) return null;
        identity = {
          id: admin.id,
          email: admin.email,
          fullName: admin.fullName,
          sessionVersion: admin.sessionVersion,
        };
      }

      return {
        id: identity.id,
        name: identity.fullName,
        email: identity.email,
        role: 'SuperAdmin',
        globalAdminId: identity.id,
        globalAdminVersion: identity.sessionVersion,
        handoffDestination: candidate.destination,
        organizationId: null,
        department: null,
        username: 'SuperAdmin',
        allowedTabs: GLOBAL_ALLOWED_TABS,
      };
    });
  }

  return null;
}
