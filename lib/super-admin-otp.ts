// lib/super-admin-otp.ts

import 'server-only';
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { sendEmail } from '@/lib/mailer';
import {
  findPublicGlobalAdminOtpIdentityCandidate,
  findPublicGlobalAdminOtpTokenCandidate,
  withPublicGlobalAdminOtpContextTransaction,
  withPublicGlobalAdminOtpThrottleContextInTransaction,
  withPublicGlobalAdminOtpTokenContextInTransaction
} from '@/lib/tenant-context';
import {
  isConfiguredBootstrapAdminEmail,
  isSuperAdminEmail,
  type GlobalIdentity
} from '@/lib/super-admin';

const TTL_MS = 5 * 60 * 1000;
const MAX_GUESSES = 5;
const LOCK_MS = 30 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;

export const SENT_MESSAGE =
  'If this email is authorized, a verification code has been sent. ' +
  'If you entered several wrong codes recently, wait 30 minutes before trying again.';
const FAIL = 'Invalid or expired verification code.';
const TOO_MANY = 'Too many incorrect attempts. Please wait 30 minutes and request a new code.';

// Preview verification emails must be visibly distinct from Production ones.
// Never put OTPs, recipients, signing secrets, hashes or internal email identity
// validation results in server logs or HTTP responses.
const isPreviewOtp = () => process.env.VERCEL_ENV === 'preview';
const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) {
    throw new Error('OTP signing secret must be configured with at least 32 characters.');
  }
  return key;
}

const hash = (code: string) =>
  crypto.createHmac('sha256', secret()).update('super-admin-otp:' + code).digest('hex');

const emailDigest = (email: string) =>
  crypto.createHmac('sha256', secret()).update('super-admin-otp-email:' + email).digest('hex');

const tokenIdentifier = (digest: string) => 'clear-global-admin:otp:' + digest;
const guessKey = (digest: string) => 'clear-global-admin:guess:' + digest;
const sendKey = (digest: string) => 'clear-global-admin:send:' + digest;

function safeEqual(a: string, b: string) {
  const A = Buffer.from(a, 'utf8');
  const B = Buffer.from(b, 'utf8');
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

async function findEligibleIdentity(email: string, digest: string): Promise<GlobalIdentity | null> {
  // The configured bootstrap identity deliberately has no GlobalSuperAdmin row.
  // A reserved bootstrap email must never fall through to a database account.
  if (isConfiguredBootstrapAdminEmail(email)) {
    if (!isSuperAdminEmail(email)) return null;
    return {
      id: 'bootstrap',
      email,
      fullName: 'Primary Super Admin',
      sessionVersion: 1,
      source: 'bootstrap'
    };
  }

  const candidate = await findPublicGlobalAdminOtpIdentityCandidate(email);
  if (!candidate) return null;
  return {
    id: candidate.id,
    email,
    fullName: candidate.fullName,
    sessionVersion: candidate.sessionVersion,
    source: 'database'
  };
}

async function isIdentityStillEligible(
  transaction: Prisma.TransactionClient,
  identity: GlobalIdentity,
  email: string,
  now: Date
): Promise<boolean> {
  if (identity.source === 'bootstrap') {
    return identity.id === 'bootstrap' && isConfiguredBootstrapAdminEmail(email) && isSuperAdminEmail(email);
  }
  if (identity.id === 'bootstrap') return false;
  const account = await transaction.globalSuperAdmin.findUnique({
    where: { id: identity.id },
    select: { id: true, email: true, status: true, invitationExpiresAt: true }
  });
  return !!account &&
    norm(account.email) === email &&
    (account.status === 'Active' ||
      (account.status === 'Pending' && account.invitationExpiresAt > now));
}

// ------------------------------------------------------------------ ISSUE
export async function issueSuperAdminOtp(email: string) {
  const generic = { success: true as const, message: SENT_MESSAGE };
  const e = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254) return generic;

  const digest = emailDigest(e);
  const identity = await findEligibleIdentity(e, digest);
  if (!identity) {
    if (isPreviewOtp()) console.info('[admin-otp] preview request suppressed: identity not eligible');
    return generic;
  }

  const now = new Date();
  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = hash(code);
  const expires = new Date(now.getTime() + TTL_MS);
  const id = tokenIdentifier(digest);
  const guessThrottleKey = guessKey(digest);
  const sendThrottleKey = sendKey(digest);

  const issued = await withPublicGlobalAdminOtpContextTransaction(
    { purpose: 'issue', email: e, emailHash: digest, adminId: identity.id },
    async transaction => {
      if (!(await isIdentityStillEligible(transaction, identity, e, now))) {
        return { sent: false, reason: 'ineligible' as const };
      }

      const lock = await withPublicGlobalAdminOtpThrottleContextInTransaction(
        transaction,
        guessThrottleKey,
        scoped => scoped.authThrottle.findUnique({ where: { key: guessThrottleKey } })
      );
      if (lock?.lockedUntil && lock.lockedUntil > now) {
        return { sent: false, reason: 'locked' as const };
      }

      const admitted = await withPublicGlobalAdminOtpThrottleContextInTransaction(
        transaction,
        sendThrottleKey,
        async scoped => {
          await scoped.authThrottle.upsert({
            where: { key: sendThrottleKey },
            create: { key: sendThrottleKey, failedCount: 0, lastSentAt: now, updatedAt: new Date(0) },
            update: {}
          });
          await scoped.authThrottle.updateMany({
            where: {
              key: sendThrottleKey,
              lastSentAt: { lte: new Date(now.getTime() - SEND_WINDOW_MS) }
            },
            data: { failedCount: 0, lastSentAt: now }
          });
          const result = await scoped.authThrottle.updateMany({
            where: {
              key: sendThrottleKey,
              failedCount: { lt: MAX_SENDS_PER_WINDOW },
              updatedAt: { lte: new Date(now.getTime() - SEND_COOLDOWN_MS) }
            },
            data: { failedCount: { increment: 1 }, updatedAt: now }
          });
          return result.count === 1;
        }
      );
      if (!admitted) return { sent: false, reason: 'rate-limited' as const };

      await withPublicGlobalAdminOtpTokenContextInTransaction(
        transaction,
        id,
        scoped => scoped.verificationToken.upsert({
          where: { identifier: id },
          create: { identifier: id, token: codeHash, expires },
          update: { token: codeHash, expires }
        })
      );
      return { sent: true, reason: 'sent' as const };
    }
  );

  if (!issued.sent) {
    if (isPreviewOtp()) console.info('[admin-otp] preview request suppressed: ' + issued.reason);
    return generic;
  }

  try {
    const previewWarning = isPreviewOtp()
      ? '<p style="color:#b45309;font-weight:bold;">STAGING TEST ONLY — do not enter this code on the Production website.</p>'
      : '';
    const previewPrefix = isPreviewOtp()
      ? 'STAGING TEST ONLY. Use this code only on the CLEAR Preview website.\n'
      : '';
    await sendEmail({
      to: e,
      subject: isPreviewOtp()
        ? 'CLEAR STAGING ONLY: Global Administrator Verification Code'
        : 'CLEAR System: System Admin Verification Code',
      html:
        '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e0e0e0;border-radius:8px;">' +
        '<h2 style="color:#0dcaf0;margin-bottom:20px;">CLEAR System Authorization</h2>' +
        previewWarning +
        '<p style="color:#555;font-size:15px;">You are attempting to access the System Admin Setup Module.</p>' +
        '<p style="color:#555;font-size:15px;">Your one-time verification code is:</p>' +
        '<div style="background:#f8f9fa;padding:15px;text-align:center;border-radius:6px;margin:25px 0;">' +
        '<h1 style="letter-spacing:8px;margin:0;color:#212529;font-size:32px;">' + code + '</h1>' +
        '</div>' +
        '<p style="color:#777;font-size:13px;margin-top:30px;">This code expires in 5 minutes. If you did not request this access, ignore this email.</p>' +
        '</div>',
      text: previewPrefix + 'Your CLEAR System verification code is: ' + code
    });
    if (isPreviewOtp()) console.info('[admin-otp] preview mail provider accepted dispatch');
  } catch {
    console.error('[admin-otp] delivery failure (details suppressed)');
    try {
      await withPublicGlobalAdminOtpContextTransaction(
        { purpose: 'delivery-cleanup', email: e, emailHash: digest, adminId: identity.id },
        transaction => withPublicGlobalAdminOtpTokenContextInTransaction(
          transaction,
          id,
          scoped => scoped.verificationToken.deleteMany({
            where: { identifier: id, token: codeHash }
          })
        )
      );
    } catch {
      console.error('[admin-otp] delivery cleanup failed (details suppressed)');
    }
  }
  return generic;
}

// ----------------------------------------------------------------- VERIFY
export async function verifySuperAdminOtp(
  email: string,
  code: string
): Promise<{ ok: true; identity: GlobalIdentity } | { ok: false; message: string }> {
  const e = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 254 || !/^\d{6}$/.test(code)) {
    return { ok: false, message: FAIL };
  }

  const digest = emailDigest(e);
  const identity = await findEligibleIdentity(e, digest);
  if (!identity) return { ok: false, message: FAIL };

  const id = tokenIdentifier(digest);
  const key = guessKey(digest);
  const now = new Date();
  const preflight = await findPublicGlobalAdminOtpTokenCandidate({
    email: e,
    emailHash: digest,
    adminId: identity.id,
    identifier: id
  });
  if (!preflight || preflight.expires <= now) return { ok: false, message: FAIL };

  const outcome = await withPublicGlobalAdminOtpContextTransaction(
    { purpose: 'verify', email: e, emailHash: digest, adminId: identity.id },
    transaction => withPublicGlobalAdminOtpThrottleContextInTransaction(
      transaction,
      key,
      async scoped => {
        await scoped.authThrottle.updateMany({
          where: { key, lockedUntil: { lte: now } },
          data: { failedCount: 0, lockedUntil: null, updatedAt: now }
        });
        await scoped.authThrottle.upsert({
          where: { key },
          create: { key, failedCount: 0, updatedAt: now },
          update: {}
        });

        const admitted = await scoped.authThrottle.updateMany({
          where: { key, failedCount: { lt: MAX_GUESSES }, lockedUntil: null },
          data: { failedCount: { increment: 1 }, updatedAt: now }
        });
        if (admitted.count !== 1) {
          await scoped.authThrottle.updateMany({
            where: { key, lockedUntil: null, failedCount: { gte: MAX_GUESSES } },
            data: { lockedUntil: new Date(now.getTime() + LOCK_MS), updatedAt: now }
          });
          return { status: 'too-many' as const };
        }

        // updateMany above serializes attempts on the exact throttle row.
        // Re-read the token only after acquiring that serialization point so
        // a concurrent successful consume cannot leave this request holding
        // a stale token snapshot.
        const liveToken = await withPublicGlobalAdminOtpTokenContextInTransaction(
          scoped,
          id,
          tokenTransaction => tokenTransaction.verificationToken.findUnique({
            where: { identifier: id },
            select: { token: true, expires: true }
          })
        );
        if (!liveToken || liveToken.expires <= now || liveToken.token !== preflight.token) {
          // This request did not actually attempt a live code. Undo only its
          // just-admitted guess so a concurrent successful sign-in is neutral.
          await scoped.authThrottle.updateMany({
            where: { key, failedCount: { gt: 0 }, lockedUntil: null },
            data: { failedCount: { decrement: 1 }, updatedAt: now }
          });
          return { status: 'invalid' as const };
        }

        if (!safeEqual(liveToken.token, hash(code))) {
          const row = await scoped.authThrottle.findUnique({ where: { key } });
          if (row && row.failedCount >= MAX_GUESSES) {
            await scoped.authThrottle.updateMany({
              where: { key, lockedUntil: null },
              data: { lockedUntil: new Date(now.getTime() + LOCK_MS), updatedAt: now }
            });
            await withPublicGlobalAdminOtpTokenContextInTransaction(
              scoped,
              id,
              tokenTransaction => tokenTransaction.verificationToken.deleteMany({
                where: { identifier: id, token: liveToken.token }
              })
            );
            return { status: 'too-many' as const };
          }
          return { status: 'invalid' as const };
        }

        const consumed = await withPublicGlobalAdminOtpTokenContextInTransaction(
          scoped,
          id,
          tokenTransaction => tokenTransaction.verificationToken.deleteMany({
            where: { identifier: id, token: liveToken.token, expires: { gt: now } }
          })
        );
        if (consumed.count !== 1) return { status: 'invalid' as const };

        if (identity.source === 'bootstrap') {
          if (!isConfiguredBootstrapAdminEmail(e) || !isSuperAdminEmail(e)) {
            return { status: 'invalid' as const };
          }
          await scoped.globalAdminAudit.create({
            data: { actorEmail: e, targetEmail: e, action: 'BOOTSTRAP_GLOBAL_SIGN_IN' }
          });
          await scoped.authThrottle.updateMany({
            where: { key },
            data: { failedCount: 0, lockedUntil: null, updatedAt: now }
          });
          return {
            status: 'ok' as const,
            identity: {
              id: 'bootstrap',
              email: e,
              fullName: 'Primary Super Admin',
              sessionVersion: 1,
              source: 'bootstrap' as const
            }
          };
        }

        const account = await scoped.globalSuperAdmin.findUnique({
          where: { id: identity.id },
          select: {
            id: true,
            email: true,
            fullName: true,
            status: true,
            invitationExpiresAt: true,
            sessionVersion: true
          }
        });
        if (!account || norm(account.email) !== e) return { status: 'invalid' as const };

        const pending = account.status === 'Pending';
        if (account.status !== 'Active' && !pending) return { status: 'invalid' as const };
        if (pending && account.invitationExpiresAt <= now) return { status: 'invalid' as const };

        const activated = await scoped.globalSuperAdmin.updateMany({
          where: pending
            ? { id: account.id, email: e, status: 'Pending', invitationExpiresAt: { gt: now } }
            : { id: account.id, email: e, status: 'Active' },
          data: {
            status: 'Active',
            ...(pending ? { activatedAt: now } : {}),
            lastLoginAt: now
          }
        });
        if (activated.count !== 1) return { status: 'invalid' as const };

        await scoped.globalAdminAudit.create({
          data: {
            actorEmail: e,
            targetEmail: e,
            action: pending ? 'ACTIVATE_GLOBAL_ADMIN' : 'GLOBAL_ADMIN_SIGN_IN'
          }
        });
        await scoped.authThrottle.updateMany({
          where: { key },
          data: { failedCount: 0, lockedUntil: null, updatedAt: now }
        });
        return {
          status: 'ok' as const,
          identity: {
            id: account.id,
            email: e,
            fullName: account.fullName,
            sessionVersion: account.sessionVersion,
            source: 'database' as const
          }
        };
      }
    )
  );

  if (outcome.status === 'too-many') return { ok: false, message: TOO_MANY };
  if (outcome.status !== 'ok') return { ok: false, message: FAIL };
  return { ok: true, identity: outcome.identity };
}
