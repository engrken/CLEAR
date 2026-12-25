// Global administrator mobile sessions, deliberately isolated from tenant officers.
// Never infer global privileges from a MobileSession or a client-supplied role.
import 'server-only';
import crypto from 'node:crypto';
import { findPublicGlobalMobileSessionCandidate, GlobalAdminPrincipalContextError, withGlobalAdminContextTransaction, type GlobalAdminTransactionPrincipal } from '@/lib/tenant-context';

import { ApiFailure } from '@/lib/mobile/http';
import type { GlobalIdentity } from '@/lib/super-admin';

const SIX_HOURS = 6 * 60 * 60 * 1000;
const SESSION_ENDED = 'Your global administrator session has ended. Sign in again.';
const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');


function principalFromIdentity(identity: GlobalIdentity): GlobalAdminTransactionPrincipal {
  return { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion };
}

function principalFromSession(record: { globalAdminId: string; adminEmail: string; globalAdminVersion: number }): GlobalAdminTransactionPrincipal {
  return { id: record.globalAdminId, email: record.adminEmail, sessionVersion: record.globalAdminVersion };
}

function bearerToken(req: Request) {
  const match = /^Bearer\s+(clrg_[A-Za-z0-9_-]{30,160})$/.exec(
    (req.headers.get('authorization') || '').trim()
  );
  return match?.[1] ?? null;
}

export async function createGlobalMobileSession(identity: GlobalIdentity, agent: string | null) {
  // Only identities already verified using the canonical web OTP can reach here.
  const token = 'clrg_' + crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SIX_HOURS);
  await withGlobalAdminContextTransaction(principalFromIdentity(identity), tx =>
    tx.globalMobileSession.create({
      data: {
        tokenHash: hashToken(token),
        adminEmail: identity.email,
        globalAdminId: identity.id,
        globalAdminVersion: identity.sessionVersion,
        expiresAt,
        userAgent: agent?.slice(0, 200) ?? null,
      },
    })
  );
  return { token, expiresAt };
}

export async function requireGlobalMobileAdmin(req: Request) {
  const token = bearerToken(req);
  if (!token) throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);

  // The bearer token is hashed before an exact, read-only bootstrap query.
  // Candidate discovery is not authorization: the source session and global
  // registry principal are both revalidated again inside the global context.
  const bootstrap = await findPublicGlobalMobileSessionCandidate(hashToken(token));
  if (!bootstrap || bootstrap.revokedAt || bootstrap.expiresAt <= new Date()) {
    throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
  }

  let result: {
    identity: GlobalIdentity;
    session: { id: string; expiresAt: Date };
  } | null;
  try {
    result = await withGlobalAdminContextTransaction(
      principalFromSession(bootstrap),
      async tx => {
        // withGlobalAdminContextTransaction locks/revalidates GlobalSuperAdmin
        // first. Lock the corresponding bearer session second, matching
        // revocation and handoff flows and preventing a concurrent revoke from
        // racing the session authorization/last-used update.
        const rows = await tx.$queryRaw<Array<{
          id: string;
          adminEmail: string;
          globalAdminId: string;
          globalAdminVersion: number;
          expiresAt: Date;
          lastUsedAt: Date;
          revokedAt: Date | null;
        }>>`
          SELECT "id", "adminEmail", "globalAdminId", "globalAdminVersion",
                 "expiresAt", "lastUsedAt", "revokedAt"
          FROM "GlobalMobileSession"
          WHERE "id" = ${bootstrap.id}
            AND "globalAdminId" = ${bootstrap.globalAdminId}
            AND lower("adminEmail") = lower(${bootstrap.adminEmail})
            AND "globalAdminVersion" = ${bootstrap.globalAdminVersion}
          FOR NO KEY UPDATE
        `;
        const record = rows[0];
        const now = new Date();
        if (!record || record.revokedAt || record.expiresAt <= now) return null;

        let identity: GlobalIdentity;
        if (record.globalAdminId === 'bootstrap') {
          identity = {
            id: 'bootstrap',
            email: record.adminEmail,
            fullName: 'Primary Super Admin',
            sessionVersion: 1,
            source: 'bootstrap',
          };
        } else {
          const admin = await tx.globalSuperAdmin.findUnique({
            where: { id: record.globalAdminId },
            select: { id: true, email: true, fullName: true, sessionVersion: true, status: true },
          });
          if (!admin || admin.status !== 'Active' ||
              admin.email.trim().toLowerCase() !== record.adminEmail.trim().toLowerCase() ||
              admin.sessionVersion !== record.globalAdminVersion) return null;
          identity = {
            id: admin.id,
            email: admin.email,
            fullName: admin.fullName,
            sessionVersion: admin.sessionVersion,
            source: 'database',
          };
        }

        if (now.getTime() - record.lastUsedAt.getTime() > 5 * 60 * 1000) {
          await tx.globalMobileSession.updateMany({
            where: {
              id: record.id,
              revokedAt: null,
              globalAdminId: record.globalAdminId,
              globalAdminVersion: record.globalAdminVersion,
            },
            data: { lastUsedAt: now },
          });
        }
        return { identity, session: { id: record.id, expiresAt: record.expiresAt } };
      }
    );
  } catch (error) {
    if (error instanceof GlobalAdminPrincipalContextError) {
      throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
    }
    throw error;
  }
  if (!result) throw new ApiFailure(401, 'unauthorized', SESSION_ENDED);
  return result;
}

export async function revokeGlobalMobileSession(
  id: string,
  principal: GlobalAdminTransactionPrincipal
) {
  await withGlobalAdminContextTransaction(principal, tx =>
    tx.globalMobileSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  );
}
