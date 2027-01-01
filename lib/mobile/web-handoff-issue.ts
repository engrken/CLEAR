import 'server-only';
import { ApiFailure } from '@/lib/mobile/http';
import { withMobileOfficerContextTransaction, type MobileOfficerContext } from '@/lib/mobile/session';
import { withGlobalAdminContextTransaction, type GlobalAdminTransactionPrincipal } from '@/lib/tenant-context';
import { createWebHandoffTicket } from '@/lib/mobile/web-handoff-ticket.mjs';

const WEB_ORIGIN = 'https://clearsys.vercel.app';
export const WEB_HANDOFF_REQUEST_BODY_LIMIT = 4 * 1024;
const HANDOFF_ISSUE_WINDOW_MS = 60_000;
const HANDOFF_ISSUE_WINDOW_LIMIT = 5;
export const GLOBAL_WEB_PATHS = new Set(['/dashboard/provisions', '/dashboard/provisions/maintenance']);

export const OFFICER_WEB_PATHS = new Set([
  '/summary', '/students', '/clearance', '/collections', '/collections/history',
  '/remittances', '/penalties', '/advances', '/liquidations', '/collectibles',
  '/reports', '/void', '/realign', '/users', '/setup',
  '/arrears-reconciliation', '/cashier-remittance'
]);

const OFFICER_PATH_TABS: Readonly<Record<string, string>> = Object.freeze({
  '': 'tab-overview',
  '/summary': 'tab-report',
  '/students': 'tab-students',
  '/clearance': 'tab-clearance',
  '/collections': 'tab-payment',
  '/collections/history': 'tab-payment',
  '/remittances': 'tab-remittances',
  '/penalties': 'tab-penalties',
  '/advances': 'tab-advances',
  '/liquidations': 'tab-audit',
  '/collectibles': 'tab-collectibles',
  '/reports': 'tab-reports',
  '/void': 'tab-void',
  '/realign': 'tab-transfer',
  '/users': 'tab-users',
  '/setup': 'tab-setup',
  '/arrears-reconciliation': 'tab-reports',
  '/cashier-remittance': 'tab-payment'
});

/** Return the exact page permission for a fixed officer destination. */
export function requiredTabForOfficerHandoffPath(webPath: string): string | null {
  return Object.prototype.hasOwnProperty.call(OFFICER_PATH_TABS, webPath)
    ? OFFICER_PATH_TABS[webPath]
    : null;
}

/** Route destinations are fixed, tenant-scoped, and cannot contain query strings. */
export function isAllowedOfficerHandoffDestination(destination: string, slug: string): boolean {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return false;
  const base = '/department/' + slug;
  if (destination === base) return true;
  if (!destination.startsWith(base + '/')) return false;
  const webPath = destination.slice(base.length);
  return OFFICER_WEB_PATHS.has(webPath) && requiredTabForOfficerHandoffPath(webPath) !== null;
}

export function isWebHandoffEnabled() {
  return process.env.MOBILE_WEB_HANDOFF_ENABLED === 'true' &&
    process.env.VERCEL_ENV === 'production' &&
    process.env.VERCEL_GIT_COMMIT_REF === 'main';
}

type OfficerHandoffInput = {
  kind: 'OFFICER';
  context: MobileOfficerContext;
  destination: string;
  requiredTab: string;
};

type GlobalHandoffInput = {
  kind: 'GLOBAL';
  principal: GlobalAdminTransactionPrincipal;
  sessionId: string;
  destination: string;
};

export async function issueWebHandoff(input: OfficerHandoffInput | GlobalHandoffInput) {
  if (!isWebHandoffEnabled()) throw new Error('Web handoff is disabled.');
  const key = process.env.MOBILE_WEB_HANDOFF_SECRET;
  if (!key || key.length < 32) throw new Error('Web handoff signing key is not configured.');

  const { ticketHash, expiresAt, ticket } = createWebHandoffTicket(key);

  if (input.kind === 'OFFICER') {
    const { context, destination, requiredTab } = input;
    if (!isAllowedOfficerHandoffDestination(destination, context.org.subdomain)) {
      throw new Error('Invalid tenant destination.');
    }
    if (requiredTab !== requiredTabForOfficerHandoffPath(
      destination === '/department/' + context.org.subdomain
        ? ''
        : destination.slice(('/department/' + context.org.subdomain).length)
    )) {
      throw new Error('The requested browser module does not match its required permission.');
    }

    await withMobileOfficerContextTransaction(context, requiredTab, async tx => {
      // Serialize concurrent ticket issues for the same source session so two
      // simultaneous taps cannot leave multiple outstanding tickets active.
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        'web-handoff:officer:' + context.session.id
      );
      const now = new Date();
      const recentIssueCount = await tx.mobileWebHandoff.count({
        where: {
          principalType: 'officer',
          principalId: context.officer.id,
          organizationId: context.org.id,
          mobileSessionId: context.session.id,
          createdAt: { gt: new Date(Date.now() - HANDOFF_ISSUE_WINDOW_MS) }
        }
      });
      if (recentIssueCount >= HANDOFF_ISSUE_WINDOW_LIMIT) {
        throw new ApiFailure(429, 'rate_limited', 'Secure browser sign-in requests are temporarily limited. Try again shortly.');
      }
      const currentSession = await tx.mobileSession.findFirst({
        where: {
          id: context.session.id,
          organizationId: context.org.id,
          tenantUserId: context.officer.id,
          revokedAt: null,
          expiresAt: { gt: now }
        },
        select: { id: true }
      });
      if (!currentSession) throw new Error('The source mobile officer session has ended.');

      await tx.mobileWebHandoff.updateMany({
        where: {
          principalType: 'officer',
          principalId: context.officer.id,
          organizationId: context.org.id,
          mobileSessionId: context.session.id,
          consumedAt: null,
          revokedAt: null
        },
        data: { revokedAt: now }
      });
      const created = await tx.mobileWebHandoff.create({
        data: {
          ticketHash,
          expiresAt,
          principalType: 'officer',
          principalId: context.officer.id,
          organizationId: context.org.id,
          mobileSessionId: context.session.id,
          destination
        }
      });
      await tx.systemLog.create({
        data: {
          organizationId: context.org.id,
          user: context.officer.email,
          action: 'MOBILE_WEB_HANDOFF_ISSUED',
          details: `ticketId=${created.id}; mobileSessionId=${context.session.id}; destination=${destination}`
        }
      });
    });
  } else {
    if (!GLOBAL_WEB_PATHS.has(input.destination)) {
      throw new Error('Invalid global destination.');
    }
    if (input.principal.id.length === 0 || input.sessionId.length === 0) {
      throw new Error('A verified Global Administrator session is required.');
    }

    await withGlobalAdminContextTransaction(input.principal, async tx => {
      // Serialize concurrent ticket issues for the same global mobile session.
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        'web-handoff:global:' + input.sessionId
      );
      const now = new Date();
      const recentIssueCount = await tx.mobileWebHandoff.count({
        where: {
          principalType: 'global',
          principalId: input.principal.id,
          organizationId: null,
          mobileSessionId: input.sessionId,
          createdAt: { gt: new Date(Date.now() - HANDOFF_ISSUE_WINDOW_MS) }
        }
      });
      if (recentIssueCount >= HANDOFF_ISSUE_WINDOW_LIMIT) {
        throw new ApiFailure(429, 'rate_limited', 'Secure browser sign-in requests are temporarily limited. Try again shortly.');
      }
      const lockedSession = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "GlobalMobileSession"
        WHERE "id" = ${input.sessionId}
          AND "globalAdminId" = ${input.principal.id}
          AND lower(btrim("adminEmail")) = ${input.principal.email}
          AND "globalAdminVersion" = ${input.principal.sessionVersion}
          AND "revokedAt" IS NULL
          AND "expiresAt" > CURRENT_TIMESTAMP
        FOR SHARE
      `;
      if (lockedSession.length !== 1) throw new Error('The source Global Administrator session has ended.');

      const session = await tx.globalMobileSession.findFirst({
        where: {
          id: input.sessionId,
          globalAdminId: input.principal.id,
          adminEmail: { equals: input.principal.email, mode: 'insensitive' },
          globalAdminVersion: input.principal.sessionVersion,
          revokedAt: null,
          expiresAt: { gt: now }
        },
        select: { id: true }
      });
      if (!session) throw new Error('The source Global Administrator session has ended.');

      await tx.mobileWebHandoff.updateMany({
        where: {
          principalType: 'global',
          principalId: input.principal.id,
          organizationId: null,
          mobileSessionId: input.sessionId,
          consumedAt: null,
          revokedAt: null
        },
        data: { revokedAt: now }
      });
      const created = await tx.mobileWebHandoff.create({
        data: {
          ticketHash,
          expiresAt,
          principalType: 'global',
          principalId: input.principal.id,
          organizationId: null,
          mobileSessionId: input.sessionId,
          destination: input.destination
        }
      });
      await tx.globalAdminAudit.create({
        data: {
          actorEmail: input.principal.email,
          targetEmail: input.principal.email,
          action: 'MOBILE_WEB_HANDOFF_ISSUED',
          details: `ticketId=${created.id}; globalMobileSessionId=${input.sessionId}; destination=${input.destination}`
        }
      });
    });
  }

  return { url: WEB_ORIGIN + '/auth/mobile-handoff?ticket=' + encodeURIComponent(ticket) };
}
