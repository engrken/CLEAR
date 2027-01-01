import 'server-only';
import { withOrganizationContextTransaction, withGlobalAdminContextTransaction } from '@/lib/tenant-context';
import {
  findWebHandoffTicketBootstrap,
  findGlobalHandoffSessionBootstrap,
  type WebHandoffBootstrapRecord
} from '@/lib/mobile/web-handoff-store';
import { withMobileOfficerContextInTransaction, type MobileOfficerContext } from '@/lib/mobile/session';
import {
  GLOBAL_WEB_PATHS,
  isAllowedOfficerHandoffDestination,
  isWebHandoffEnabled,
  requiredTabForOfficerHandoffPath
} from '@/lib/mobile/web-handoff-issue';
import { effectiveTabs, isOrganizationActive } from '@/lib/roles';
import { maintenanceForTenant } from '@/lib/maintenance/service';

const GLOBAL_TABS = [
  'tab-overview', 'tab-students', 'tab-clearance', 'tab-payment', 'tab-remittances',
  'tab-penalties', 'tab-advances', 'tab-audit', 'tab-collectibles', 'tab-reports',
  'tab-void', 'tab-report', 'tab-transfer', 'tab-users', 'tab-setup'
];

/** Redeem first, then establish the web session. Invalid attempts burn a valid one-time ticket. */
export async function redeemWebHandoff(ticket: string) {
  if (!isWebHandoffEnabled()) return null;
  const secret = process.env.MOBILE_WEB_HANDOFF_SECRET;
  if (!secret || secret.length < 32) return null;

  let bootstrap: WebHandoffBootstrapRecord | null;
  try {
    bootstrap = await findWebHandoffTicketBootstrap(ticket, secret);
  } catch {
    return null;
  }
  if (!bootstrap || bootstrap.expiresAt <= new Date()) return null;

  if (bootstrap.principalType === 'officer' && bootstrap.organizationId) {
    const result = await withOrganizationContextTransaction(
      bootstrap.organizationId,
      async tx => {
        const session = await tx.mobileSession.findFirst({
          where: {
            id: bootstrap.mobileSessionId,
            organizationId: bootstrap.organizationId!,
            tenantUserId: bootstrap.principalId,
            revokedAt: null,
            expiresAt: { gt: new Date() }
          },
          include: { TenantUser: true, Organization: true }
        });
        if (!session) return null;

        const user = session.TenantUser;
        const organization = session.Organization;
        if (
          session.id !== bootstrap.mobileSessionId ||
          session.tenantUserId !== bootstrap.principalId ||
          session.organizationId !== bootstrap.organizationId ||
          user.id !== bootstrap.principalId ||
          user.organizationId !== bootstrap.organizationId ||
          user.status !== 'Active' ||
          !isOrganizationActive(organization)
        ) return null;

        const base = '/department/' + organization.subdomain;
        const webPath = bootstrap.destination === base
          ? ''
          : bootstrap.destination.startsWith(base + '/')
            ? bootstrap.destination.slice(base.length)
            : null;
        if (webPath === null ||
            !isAllowedOfficerHandoffDestination(bootstrap.destination, organization.subdomain)) {
          return null;
        }
        const requiredTab = requiredTabForOfficerHandoffPath(webPath);
        if (!requiredTab) return null;

        const context: MobileOfficerContext = {
          officer: user,
          org: organization,
          session: { id: session.id, expiresAt: session.expiresAt }
        };

        return withMobileOfficerContextInTransaction(tx, context, requiredTab, async scopedTx => {
          const currentTicket = await scopedTx.mobileWebHandoff.findFirst({
            where: {
              id: bootstrap.id,
              ticketHash: bootstrap.ticketHash,
              principalType: 'officer',
              principalId: bootstrap.principalId,
              organizationId: bootstrap.organizationId,
              mobileSessionId: bootstrap.mobileSessionId,
              destination: bootstrap.destination,
              consumedAt: null,
              revokedAt: null,
              expiresAt: { gt: new Date() }
            },
            select: { id: true }
          });
          if (!currentTicket) return null;

          const consumed = await scopedTx.mobileWebHandoff.updateMany({
            where: {
              id: currentTicket.id,
              ticketHash: bootstrap.ticketHash,
              principalType: 'officer',
              principalId: bootstrap.principalId,
              organizationId: bootstrap.organizationId,
              mobileSessionId: bootstrap.mobileSessionId,
              destination: bootstrap.destination,
              consumedAt: null,
              revokedAt: null,
              expiresAt: { gt: new Date() }
            },
            data: { consumedAt: new Date() }
          });
          if (consumed.count !== 1) return null;
          await scopedTx.systemLog.create({
            data: {
              organizationId: organization.id,
              user: user.email,
              action: 'MOBILE_WEB_HANDOFF_REDEEMED',
              details: `ticketId=${bootstrap.id}; mobileSessionId=${bootstrap.mobileSessionId}; destination=${bootstrap.destination}`
            }
          });

          return {
            id: user.id,
            name: user.fullName,
            email: user.email,
            role: user.role,
            organizationId: user.organizationId,
            department: organization.subdomain,
            username: user.username,
            allowedTabs: effectiveTabs(user.role, user.allowedTabs),
            handoffDestination: bootstrap.destination
          };
        });
      }
    ).catch(() => null);

    if (!result) return null;
    // Maintenance evaluation is a control-plane read and occurs after the
    // ticket/session transaction commits. A FULL window still burns the ticket.
    const maintenance = await maintenanceForTenant(result.department);
    if (maintenance.mode === 'FULL') return null;
    return result;
  }

  if (
    bootstrap.principalType === 'global' &&
    bootstrap.organizationId === null &&
    GLOBAL_WEB_PATHS.has(bootstrap.destination)
  ) {
    const sessionBootstrap = await findGlobalHandoffSessionBootstrap(bootstrap.mobileSessionId);
    if (
      !sessionBootstrap ||
      sessionBootstrap.revokedAt ||
      sessionBootstrap.expiresAt <= new Date() ||
      sessionBootstrap.globalAdminId !== bootstrap.principalId
    ) return null;

    const principal = {
      id: sessionBootstrap.globalAdminId,
      email: sessionBootstrap.adminEmail,
      sessionVersion: sessionBootstrap.globalAdminVersion
    };

    return withGlobalAdminContextTransaction(principal, async tx => {
      const lockedSession = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        'SELECT "id" FROM "GlobalMobileSession" WHERE "id" = $1 AND "globalAdminId" = $2 ' +
        'AND lower(btrim("adminEmail")) = $3 AND "globalAdminVersion" = $4 ' +
        'AND "revokedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP FOR SHARE',
        bootstrap.mobileSessionId,
        principal.id,
        principal.email,
        principal.sessionVersion
      );
      if (lockedSession.length !== 1) return null;

      const [currentSession, currentTicket] = await Promise.all([
        tx.globalMobileSession.findFirst({
          where: {
            id: bootstrap.mobileSessionId,
            globalAdminId: principal.id,
            adminEmail: { equals: principal.email, mode: 'insensitive' },
            globalAdminVersion: principal.sessionVersion,
            revokedAt: null,
            expiresAt: { gt: new Date() }
          },
          select: { id: true, adminEmail: true, globalAdminId: true, globalAdminVersion: true }
        }),
        tx.mobileWebHandoff.findFirst({
          where: {
            id: bootstrap.id,
            ticketHash: bootstrap.ticketHash,
            principalType: 'global',
            principalId: bootstrap.principalId,
            organizationId: null,
            mobileSessionId: bootstrap.mobileSessionId,
            destination: bootstrap.destination,
            consumedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() }
          },
          select: { id: true }
        })
      ]);

      if (
        !currentSession ||
        currentSession.globalAdminId !== bootstrap.principalId ||
        currentSession.globalAdminVersion !== sessionBootstrap.globalAdminVersion ||
        !currentTicket
      ) return null;

      const consumed = await tx.mobileWebHandoff.updateMany({
        where: {
          id: currentTicket.id,
          ticketHash: bootstrap.ticketHash,
          principalType: 'global',
          principalId: bootstrap.principalId,
          organizationId: null,
          mobileSessionId: bootstrap.mobileSessionId,
          destination: bootstrap.destination,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() }
        },
        data: { consumedAt: new Date() }
      });
      if (consumed.count !== 1) return null;

      let identity: { id: string; name: string; email: string; version: number };
      if (principal.id === 'bootstrap') {
        identity = {
          id: 'bootstrap',
          name: 'Primary Super Admin',
          email: currentSession.adminEmail,
          version: 1
        };
      } else {
        const admin = await tx.globalSuperAdmin.findFirst({
          where: {
            id: principal.id,
            email: { equals: principal.email, mode: 'insensitive' },
            status: 'Active',
            sessionVersion: principal.sessionVersion
          },
          select: { id: true, email: true, fullName: true, sessionVersion: true }
        });
        if (!admin) return null;
        identity = {
          id: admin.id,
          name: admin.fullName,
          email: admin.email,
          version: admin.sessionVersion
        };
      }

      await tx.globalAdminAudit.create({
        data: {
          actorEmail: identity.email,
          targetEmail: identity.email,
          action: 'MOBILE_WEB_HANDOFF_REDEEMED',
          details: `ticketId=${bootstrap.id}; globalMobileSessionId=${bootstrap.mobileSessionId}; destination=${bootstrap.destination}`
        }
      });

      return {
        id: identity.id,
        name: identity.name,
        email: identity.email,
        role: 'SuperAdmin',
        globalAdminId: identity.id,
        globalAdminVersion: identity.version,
        handoffDestination: bootstrap.destination,
        organizationId: null,
        department: null,
        username: 'SuperAdmin',
        allowedTabs: GLOBAL_TABS
      };
    }).catch(() => null);
  }

  return null;
}
