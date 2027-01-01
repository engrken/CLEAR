// /lib/mobile/session.ts
//
// Mobile bearer sessions are bootstrapped only by their one-time token hash.
// After that narrow lookup, the session, tenant officer, organization, role and
// tab grant are revalidated within an organization-context transaction.

import crypto from 'node:crypto';
import type { Organization, Prisma, TenantUser } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withOrganizationContextTransaction } from '@/lib/tenant-context';
import { TENANT_CONTEXT_SETTING_NAMES, withTransactionLocalTenantContext } from '@/lib/tenant-context-core';
import { hasTabAccess, isOrganizationActive, normalizeDepartmentSlug } from '@/lib/roles';
import { ApiFailure } from '@/lib/mobile/http';

export const MOBILE_SESSION_DAYS = 7;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') || '';
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(header.trim());
  return match ? match[1] : null;
}

export async function createMobileSession(user: TenantUser, org: Organization, userAgent: string | null) {
  if (user.organizationId !== org.id) {
    throw new ApiFailure(403, 'forbidden', 'Officer organization membership is inconsistent.');
  }
  const token = 'clr_' + crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + MOBILE_SESSION_DAYS * 24 * 60 * 60 * 1000);
  await withOrganizationContextTransaction(org.id, async tx => {
    const [currentOrg, currentUser] = await Promise.all([
      tx.organization.findUnique({ where: { id: org.id }, select: { id: true, status: true } }),
      tx.tenantUser.findFirst({
        where: { id: user.id, organizationId: org.id, status: 'Active' },
        select: { id: true },
      }),
    ]);
    if (!currentOrg || !isOrganizationActive(currentOrg) || !currentUser) {
      throw new ApiFailure(403, 'forbidden', 'Active organization membership is required to create a mobile session.');
    }
    await tx.mobileSession.create({
      data: {
        id: crypto.randomUUID(),
        tokenHash: hashToken(token),
        tenantUserId: user.id,
        organizationId: org.id,
        expiresAt,
        userAgent: userAgent ? userAgent.slice(0, 200) : null,
      },
    });
  });
  return { token, expiresAt };
}

export type MobileOfficerContext = {
  officer: TenantUser;
  org: Organization;
  session: { id: string; expiresAt: Date };
};

/**
 * Run tenant-owned mobile API data work only after revalidating the exact
 * bearer-session row, officer membership, organization lifecycle and tab grant
 * in the same transaction as the protected reads/writes. The joined rows are
 * held FOR SHARE through commit so revocation/status changes have a clear
 * ordering against an in-flight request.
 */
export function withMobileOfficerContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  context: MobileOfficerContext,
  requiredTabs: string | string[] | null,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  if (!context?.session?.id || !context.officer?.id || !context.org?.id ||
      !context.org?.subdomain) {
    throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
  }

  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    context.org.id,
    TENANT_CONTEXT_SETTING_NAMES.organization,
    async contextualTransaction => {
      const rows = await contextualTransaction.$queryRawUnsafe<Array<{
        officerRole: string;
        allowedTabs: string;
        organizationStatus: string;
        organizationSubdomain: string;
        organizationActiveAy: string;
        organizationActiveTerm: string;
      }>>(
        'SELECT officer_row."role" AS "officerRole", officer_row."allowedTabs" AS "allowedTabs", ' +
        'organization_row."status" AS "organizationStatus", organization_row."subdomain" AS "organizationSubdomain", ' +
        'organization_row."activeAy" AS "organizationActiveAy", organization_row."activeTerm" AS "organizationActiveTerm" ' +
        'FROM "MobileSession" AS session_row ' +
        'INNER JOIN "TenantUser" AS officer_row ON officer_row."id" = session_row."tenantUserId" ' +
        'AND officer_row."organizationId" = session_row."organizationId" ' +
        'INNER JOIN "Organization" AS organization_row ON organization_row."id" = session_row."organizationId" ' +
        'WHERE session_row."id" = $1 AND session_row."tenantUserId" = $2 AND session_row."organizationId" = $3 ' +
        'AND session_row."revokedAt" IS NULL AND session_row."expiresAt" > CURRENT_TIMESTAMP ' +
        'AND officer_row."status" = $4 FOR SHARE OF session_row, officer_row, organization_row',
        context.session.id,
        context.officer.id,
        context.org.id,
        'Active'
      );

      const current = rows[0];
      if (rows.length !== 1 || !current) {
        throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
      }
      if (!isOrganizationActive({ status: current.organizationStatus }) ||
          current.organizationSubdomain !== context.org.subdomain) {
        throw new ApiFailure(403, 'forbidden', 'This department is no longer active or no longer matches the signed-in organization.');
      }
      if (current.organizationActiveAy !== context.org.activeAy ||
          current.organizationActiveTerm !== context.org.activeTerm) {
        throw new ApiFailure(409, 'conflict', 'The active academic period changed. Refresh the finance review.');
      }

      const required = requiredTabs === null
        ? []
        : Array.isArray(requiredTabs) ? requiredTabs : [requiredTabs];
      if (required.length > 0 &&
          !required.some(tab => hasTabAccess(current.officerRole, current.allowedTabs, tab))) {
        throw new ApiFailure(403, 'forbidden', 'Your role no longer has access to this.');
      }

      return operation(contextualTransaction);
    }
  );
}

/** Reuse the already-open organization transaction when the handoff ticket and
 * source MobileSession must be checked and committed as one unit.
 */
export function withMobileOfficerContextTransaction<TResult>(
  context: MobileOfficerContext,
  requiredTabs: string | string[] | null,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  if (!context?.org?.id) {
    throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
  }
  return withOrganizationContextTransaction(context.org.id, transaction =>
    withMobileOfficerContextInTransaction(transaction, context, requiredTabs, operation)
  );
}

type MobileOfficerResolution =
  | { ok: true; context: MobileOfficerContext }
  | { ok: false; status: 401 | 403; code: 'unauthorized' | 'forbidden'; message: string };

const SESSION_ENDED = 'Your session has ended. Sign in again.';

/**
 * The token-hash lookup is a deliberately narrow bootstrap operation: it only
 * obtains the candidate organization and session IDs. Every tenant relation
 * and permission is then re-read under app.current_organization_id.
 *
 * RLS rollout must give this bootstrap lookup only the minimum SELECT needed
 * for token-hash authentication; it must not expose general tenant sessions.
 */
export async function requireMobileOfficer(
  req: Request,
  orgSlug: string,
  tabs: string | string[] | null
): Promise<MobileOfficerContext> {
  const token = bearerToken(req);
  if (!token) throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);

  const tokenHash = hashToken(token);
  const bootstrap = await prisma.mobileSession.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      organizationId: true,
      tenantUserId: true,
      revokedAt: true,
      expiresAt: true,
    },
  });
  if (!bootstrap || bootstrap.revokedAt || bootstrap.expiresAt <= new Date()) {
    throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
  }

  const resolution = await withOrganizationContextTransaction(
    bootstrap.organizationId,
    async (tx): Promise<MobileOfficerResolution> => {
      const session = await tx.mobileSession.findFirst({
        where: {
          id: bootstrap.id,
          tokenHash,
          organizationId: bootstrap.organizationId,
          tenantUserId: bootstrap.tenantUserId,
        },
        include: { TenantUser: true, Organization: true },
      });
      if (!session || session.revokedAt || session.expiresAt <= new Date()) {
        return { ok: false, status: 401, code: 'unauthorized', message: SESSION_ENDED };
      }

      const { TenantUser: officer, Organization: org } = session;
      if (officer.organizationId !== org.id || session.organizationId !== org.id ||
          session.tenantUserId !== officer.id || officer.id !== bootstrap.tenantUserId) {
        return {
          ok: false, status: 403, code: 'forbidden',
          message: 'Session tenant membership is inconsistent.',
        };
      }
      if (officer.status !== 'Active') {
        await tx.mobileSession.updateMany({
          where: { id: session.id, organizationId: org.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return {
          ok: false, status: 401, code: 'unauthorized',
          message: 'This officer account is no longer active.',
        };
      }
      if (!isOrganizationActive(org)) {
        return {
          ok: false, status: 403, code: 'forbidden',
          message: `This department is currently ${String(org.status).toLowerCase()} in CLEAR.`,
        };
      }
      if (org.subdomain !== normalizeDepartmentSlug(orgSlug)) {
        return {
          ok: false, status: 403, code: 'forbidden',
          message: 'This sign-in is for a different department.',
        };
      }

      const required = tabs === null ? [] : Array.isArray(tabs) ? tabs : [tabs];
      if (required.length > 0 && !required.some(tab => hasTabAccess(officer.role, officer.allowedTabs, tab))) {
        return {
          ok: false, status: 403, code: 'forbidden',
          message: 'Your role does not have access to this.',
        };
      }

      if (Date.now() - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
        await tx.mobileSession.updateMany({
          where: { id: session.id, organizationId: org.id, revokedAt: null },
          data: { lastUsedAt: new Date() },
        });
      }

      return {
        ok: true,
        context: { officer, org, session: { id: session.id, expiresAt: session.expiresAt } },
      };
    }
  );

  if (!resolution.ok) {
    throw new ApiFailure(resolution.status, resolution.code, resolution.message);
  }
  return resolution.context;
}

/** Like requireMobileOfficer but returns null instead of failing (for public endpoints). */
export async function optionalMobileOfficer(req: Request, orgSlug: string, tab: string) {
  try {
    return await requireMobileOfficer(req, orgSlug, tab);
  } catch {
    return null;
  }
}

export async function revokeMobileSession(
  sessionId: string,
  organizationId: string,
  tenantUserId: string
) {
  return withOrganizationContextTransaction(organizationId, async tx => {
    const changed = await tx.mobileSession.updateMany({
      where: {
        id: sessionId,
        organizationId,
        tenantUserId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    if (changed.count !== 1) throw new ApiFailure(404, 'not_found', 'Mobile session not found.');
  });
}
