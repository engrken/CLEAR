// /lib/mobile/session.ts
//
// Mobile bearer sessions are bootstrapped only by their one-time token hash.
// After that narrow lookup, the session, tenant officer, organization, role and
// tab grant are revalidated within an organization-context transaction.

import crypto from 'node:crypto';
import type { Organization, TenantUser } from '@prisma/client';
import { findPublicMobileSessionCandidate, withOrganizationContextTransaction } from '@/lib/tenant-context';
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
  const bootstrap = await findPublicMobileSessionCandidate(tokenHash);
  if (!bootstrap || bootstrap.revokedAt || bootstrap.expiresAt <= new Date()) {
    throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
  }

  const resolution = await withOrganizationContextTransaction(
    bootstrap.organizationId,
    async (tx): Promise<MobileOfficerResolution> => {
      const now = new Date();
      // Mutations that disable an officer or organization also revoke sessions.
      // Keep the same lock hierarchy for authorization: Organization -> TenantUser
      // -> MobileSession. This serializes authentication against those changes
      // without upgrading a shared session lock when lastUsedAt is refreshed.
      const organizationLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Organization"
        WHERE "id" = ${bootstrap.organizationId} AND "status" = 'Active'
        FOR SHARE
      `;
      if (organizationLock.length !== 1) {
        return { ok: false, status: 403, code: 'forbidden', message: 'The department is no longer active.' };
      }
      const officerLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "TenantUser"
        WHERE "id" = ${bootstrap.tenantUserId}
          AND "organizationId" = ${bootstrap.organizationId}
          AND "status" = 'Active'
        FOR SHARE
      `;
      if (officerLock.length !== 1) {
        return { ok: false, status: 401, code: 'unauthorized', message: 'This officer account is no longer active.' };
      }
      const sessionLock = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "MobileSession"
        WHERE "id" = ${bootstrap.id}
          AND "tokenHash" = ${tokenHash}
          AND "organizationId" = ${bootstrap.organizationId}
          AND "tenantUserId" = ${bootstrap.tenantUserId}
          AND "revokedAt" IS NULL AND "expiresAt" > ${now}
        FOR NO KEY UPDATE
      `;
      if (sessionLock.length !== 1) {
        return { ok: false, status: 401, code: 'unauthorized', message: SESSION_ENDED };
      }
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
          data: { lastUsedAt: now },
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
