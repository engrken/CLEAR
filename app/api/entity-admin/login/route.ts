// /app/api/entity-admin/login/route.ts

import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import nodemailer from 'nodemailer';
import {
  signEntityToken,
  type EntitySessionClaims,
} from '@/lib/entity-session';
import { isReservedGlobalAdminEmail, isGlobalSuperAdminEmail } from '@/lib/super-admin';
import {
  issueSuperAdminOtp,
  verifySuperAdminOtp,
} from '@/lib/super-admin-otp';
import {
  findPublicEntityAdminCandidates,
  findPublicEntityAdminOtpTokenCandidate,
  withPublicEntityAdminContextTransaction,
  withPublicEntityAdminThrottleContextInTransaction,
  withPublicEntityAdminTokenContextInTransaction,
} from '@/lib/entity-admin-login-context';

export const runtime = 'nodejs';

const OTP_TTL_MS = 5 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_GUESSES = 5;
const LOCKOUT_MS = 30 * 60 * 1000;

const GENERIC_MESSAGE =
  'If this email is authorized for the Entity Admin Portal, a verification code will be sent.';

const genericResponse = () =>
  NextResponse.json({
    success: true,
    message: GENERIC_MESSAGE,
  });

const normalizeEmail = (value: unknown) =>
  String(value ?? '').trim().toLowerCase();

function authSecret() {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value || value.length < 32) {
    throw new Error('CLEAR authentication secret must be configured with at least 32 characters.');
  }
  return value;
}

const emailDigest = (email: string) =>
  crypto.createHmac('sha256', authSecret()).update('clear-entity-admin-email:' + email).digest('hex');

const otpIdentifier = (email: string) =>
  'clear-entity-admin:otp:' + emailDigest(email);

const throttleKey = (kind: 'send' | 'guess', email: string) =>
  'clear-entity-admin:' + kind + ':' + emailDigest(email);

const hashOtp = (
  identifier: string,
  tenantUserId: string,
  organizationId: string,
  code: string
) =>
  crypto.createHmac('sha256', authSecret())
    .update(identifier + ':' + tenantUserId + ':' + organizationId + ':' + code)
    .digest('hex');

function safeEqual(a: string, b: string): boolean {
  const A = Buffer.from(a, 'utf8');
  const B = Buffer.from(b, 'utf8');
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

async function dispatchOtpEmail(
  toEmail: string,
  otpCode: string,
  orgName: string
): Promise<void> {
  const smtpUser =
    process.env.GMAIL_USER ||
    process.env.EMAIL_USER ||
    process.env.SMTP_USER ||
    process.env.MAIL_USER;

  const smtpPass =
    process.env.GMAIL_APP_PASSWORD ||
    process.env.GMAIL_PASS ||
    process.env.EMAIL_PASS ||
    process.env.SMTP_PASSWORD ||
    process.env.MAIL_PASS;

  if (!smtpUser || !smtpPass) {
    throw new Error('Entity OTP email service is not configured.');
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: smtpUser, pass: smtpPass },
  });

  await transporter.sendMail({
    from: '"CLEAR System Security" <' + smtpUser + '>',
    to: toEmail,
    subject: '[CLEAR System] Entity Admin Verification Code',
    text: 'Your CLEAR System verification code is ' + otpCode + '. It expires in 5 minutes.',
    html:
      '<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px">' +
      '<h2 style="color:#38bdf8">Entity Admin Portal Verification</h2>' +
      '<p style="color:#cbd5e1">Your verification request is associated with <strong>' +
      escapeHtml(orgName) +
      '</strong>.</p>' +
      '<div style="background:#1e293b;border:1px solid #38bdf8;padding:16px;border-radius:8px;text-align:center;font-size:28px;font-weight:bold;letter-spacing:6px;color:#38bdf8;margin:20px 0">' +
      otpCode +
      '</div>' +
      '<p style="color:#94a3b8;font-size:12px">This code expires in 5 minutes. Ignore this email if you did not request it.</p>' +
      '</div>',
  });
}

async function admitSendInTransaction(
  transaction: Prisma.TransactionClient,
  email: string,
  now: Date
): Promise<boolean> {
  const key = throttleKey('send', email);
  return withPublicEntityAdminThrottleContextInTransaction(
    transaction,
    key,
    async scoped => {
      await scoped.authThrottle.upsert({
        where: { key },
        create: { key, failedCount: 0, lastSentAt: now, updatedAt: new Date(0) },
        update: {},
      });
      await scoped.authThrottle.updateMany({
        where: {
          key,
          lastSentAt: { lte: new Date(now.getTime() - SEND_WINDOW_MS) },
        },
        data: { failedCount: 0, lastSentAt: now },
      });
      const admitted = await scoped.authThrottle.updateMany({
        where: {
          key,
          failedCount: { lt: MAX_SENDS_PER_WINDOW },
          updatedAt: { lte: new Date(now.getTime() - SEND_COOLDOWN_MS) },
        },
        data: { failedCount: { increment: 1 }, updatedAt: now },
      });
      return admitted.count === 1;
    }
  );
}

async function reserveGuessInTransaction(
  transaction: Prisma.TransactionClient,
  email: string,
  now: Date
): Promise<boolean> {
  const key = throttleKey('guess', email);
  return withPublicEntityAdminThrottleContextInTransaction(
    transaction,
    key,
    async scoped => {
      await scoped.authThrottle.updateMany({
        where: { key, lockedUntil: { lte: now } },
        data: { failedCount: 0, lockedUntil: null, updatedAt: now },
      });
      await scoped.authThrottle.upsert({
        where: { key },
        create: { key, failedCount: 0, lockedUntil: null, updatedAt: now },
        update: {},
      });
      const admitted = await scoped.authThrottle.updateMany({
        where: { key, failedCount: { lt: MAX_GUESSES }, lockedUntil: null },
        data: { failedCount: { increment: 1 }, updatedAt: now },
      });
      if (admitted.count === 1) return true;

      await scoped.authThrottle.updateMany({
        where: { key, failedCount: { gte: MAX_GUESSES }, lockedUntil: null },
        data: { lockedUntil: new Date(now.getTime() + LOCKOUT_MS), updatedAt: now },
      });
      return false;
    }
  );
}

async function removeExactOtp(
  email: string,
  identifier: string,
  token: string
): Promise<void> {
  await withPublicEntityAdminContextTransaction(
    { purpose: 'cleanup', email },
    transaction => withPublicEntityAdminTokenContextInTransaction(
      transaction,
      identifier,
      scoped => scoped.verificationToken.deleteMany({
        where: { identifier, token },
      })
    )
  );
}

async function createEntitySession(
  claims: Omit<EntitySessionClaims, 'iat' | 'exp'>
) {
  const now = Date.now();
  const token = signEntityToken({
    ...claims,
    iat: now,
    exp: now + 24 * 60 * 60 * 1000,
  });
  const cookieStore = await cookies();
  cookieStore.set('clear_entity_session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 24 * 60 * 60,
  });
  cookieStore.delete('clear_entity_otp');
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const email = normalizeEmail(body?.email);
    const step = String(body?.step || 'request_otp');
    const submittedOtp = String(body?.otpCode || '').trim();

    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, message: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    if (step === 'request_otp') {
      // Global Super Admins use their separate platform identity and OTP store.
      if (await isReservedGlobalAdminEmail(email)) {
        if (!(await isGlobalSuperAdminEmail(email))) return genericResponse();
        const result = await issueSuperAdminOtp(email);
        return NextResponse.json({ success: true, message: result.message });
      }

      const candidates = await findPublicEntityAdminCandidates(email);
      const eligible = candidates.filter(user =>
        ['admin', 'administrator'].includes(String(user.role).trim().toLowerCase()) &&
        user.organization.status === 'Active'
      );
      if (eligible.length === 0) return genericResponse();

      const groups = new Set(eligible.map(user =>
        String(user.organization.schoolGroup || 'default-school').trim().toLowerCase()
      ));
      if (groups.size > 1) {
        return NextResponse.json(
          {
            success: false,
            message:
              'This email is associated with multiple institutional groups. ' +
              'Ask the Super Admin to resolve the account association before signing in.',
          },
          { status: 409 }
        );
      }

      eligible.sort((a, b) => {
        const byCreatedAt =
          a.organization.createdAt.getTime() - b.organization.createdAt.getTime();
        return byCreatedAt || a.organizationId.localeCompare(b.organizationId);
      });
      const selected = eligible[0];

      const issued = await withPublicEntityAdminContextTransaction(
        {
          purpose: 'issue',
          email,
          organizationId: selected.organizationId,
          accountId: selected.id,
        },
        async transaction => {
          // Revalidate the account and organization after public candidate discovery.
          const account = await transaction.tenantUser.findFirst({
            where: {
              id: selected.id,
              organizationId: selected.organizationId,
              email: { equals: email, mode: 'insensitive' },
              status: 'Active',
              OR: [
                { role: { equals: 'admin', mode: 'insensitive' } },
                { role: { equals: 'administrator', mode: 'insensitive' } },
              ],
              organization: { is: { status: 'Active' } },
            },
            select: {
              id: true,
              organizationId: true,
              organization: { select: { name: true } },
            },
          });
          if (!account) return null;

          const now = new Date();
          if (!(await admitSendInTransaction(transaction, email, now))) return null;

          const code = crypto.randomInt(100000, 1000000).toString();
          const identifier = otpIdentifier(email);
          const storedHash = hashOtp(identifier, account.id, account.organizationId, code);
          const storedToken = account.id + '.' + account.organizationId + '.' + storedHash;
          const expires = new Date(now.getTime() + OTP_TTL_MS);

          await withPublicEntityAdminTokenContextInTransaction(
            transaction,
            identifier,
            scoped => scoped.verificationToken.upsert({
              where: { identifier },
              create: { identifier, token: storedToken, expires },
              update: { token: storedToken, expires },
            })
          );
          return {
            code,
            identifier,
            storedToken,
            organizationName: account.organization.name,
          };
        }
      );

      if (!issued) return genericResponse();

      try {
        await dispatchOtpEmail(email, issued.code, issued.organizationName);
      } catch {
        console.error('Entity administrator OTP delivery failed (details suppressed).');
        try {
          await removeExactOtp(email, issued.identifier, issued.storedToken);
        } catch {
          console.error('Entity administrator OTP cleanup failed (details suppressed).');
        }
        return NextResponse.json(
          { success: false, message: 'Unable to send the verification email. Please try again later.' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: 'A verification code has been sent to ' + email + '. It expires in 5 minutes.',
      });
    }

    if (step !== 'verify_otp') {
      return NextResponse.json(
        { success: false, message: 'Invalid authentication step.' },
        { status: 400 }
      );
    }

    if (!/^\d{6}$/.test(submittedOtp)) {
      return NextResponse.json(
        { success: false, message: 'Enter a valid 6-digit verification code.' },
        { status: 400 }
      );
    }

    // Super Admin verification does not depend on a TenantUser row.
    if (await isReservedGlobalAdminEmail(email)) {
      const result = await verifySuperAdminOtp(email, submittedOtp);
      if (!result.ok) {
        return NextResponse.json(
          { success: false, message: result.message },
          { status: 401 }
        );
      }
      await createEntitySession({
        purpose: 'clear-entity-session',
        email,
        role: 'SuperAdmin',
        isSuperAdmin: true,
        globalAdminId: result.identity.id,
        globalAdminVersion: result.identity.sessionVersion,
      });
      return NextResponse.json({ success: true, message: 'Verification successful.' });
    }

    const identifier = otpIdentifier(email);
    const preflight = await findPublicEntityAdminOtpTokenCandidate(email, identifier);
    const now = new Date();
    if (!preflight || preflight.expires <= now) {
      if (preflight) {
        try { await removeExactOtp(email, identifier, preflight.token); }
        catch { console.error('Expired Entity Admin OTP cleanup failed (details suppressed).'); }
      }
      return NextResponse.json(
        { success: false, message: 'Invalid or expired verification code. Request a new code.' },
        { status: 401 }
      );
    }

    const tokenParts = preflight.token.split('.');
    if (tokenParts.length !== 3) {
      await removeExactOtp(email, identifier, preflight.token);
      return NextResponse.json(
        { success: false, message: 'Invalid or expired verification code. Request a new code.' },
        { status: 401 }
      );
    }
    const [tenantUserId, organizationId, storedHash] = tokenParts;
    if (!/^[A-Za-z0-9_-]{1,255}$/.test(tenantUserId) ||
        !/^[A-Za-z0-9_-]{1,255}$/.test(organizationId) ||
        !/^[a-f0-9]{64}$/.test(storedHash)) {
      await removeExactOtp(email, identifier, preflight.token);
      return NextResponse.json(
        { success: false, message: 'Invalid or expired verification code. Request a new code.' },
        { status: 401 }
      );
    }

    const outcome = await withPublicEntityAdminContextTransaction(
      {
        purpose: 'verify',
        email,
        organizationId,
        accountId: tenantUserId,
      },
      async transaction => {
        const admitted = await reserveGuessInTransaction(transaction, email, now);
        if (!admitted) return { status: 'too-many' as const };

        // The exact throttle row serializes attempts. Re-read the token only after admission.
        const liveToken = await withPublicEntityAdminTokenContextInTransaction(
          transaction,
          identifier,
          scoped => scoped.verificationToken.findUnique({
            where: { identifier },
            select: { token: true, expires: true },
          })
        );
        if (!liveToken || liveToken.expires <= now || liveToken.token !== preflight.token) {
          await withPublicEntityAdminThrottleContextInTransaction(
            transaction,
            throttleKey('guess', email),
            scoped => scoped.authThrottle.updateMany({
              where: {
                key: throttleKey('guess', email),
                failedCount: { gt: 0 },
                lockedUntil: null,
              },
              data: { failedCount: { decrement: 1 }, updatedAt: now },
            })
          );
          return { status: 'invalid' as const };
        }

        const locked = await transaction.$queryRawUnsafe<Array<{ id: string }>>(
          'SELECT tu."id" FROM "TenantUser" AS tu ' +
          'JOIN "Organization" AS org ON org."id" = tu."organizationId" ' +
          'WHERE tu."id" = $1 AND tu."organizationId" = $2 AND LOWER(tu."email") = $3 ' +
          'AND tu."status" = \'Active\' AND LOWER(tu."role") IN (\'admin\', \'administrator\') ' +
          'AND org."status" = \'Active\' FOR SHARE OF tu, org',
          tenantUserId,
          organizationId,
          email
        );
        if (locked.length !== 1) {
          await withPublicEntityAdminTokenContextInTransaction(
            transaction,
            identifier,
            scoped => scoped.verificationToken.deleteMany({
              where: { identifier, token: liveToken.token },
            })
          );
          return { status: 'invalid' as const };
        }

        const expectedHash = hashOtp(identifier, tenantUserId, organizationId, submittedOtp);
        if (!safeEqual(storedHash, expectedHash)) {
          const key = throttleKey('guess', email);
          const attempt = await withPublicEntityAdminThrottleContextInTransaction(
            transaction,
            key,
            scoped => scoped.authThrottle.findUnique({ where: { key } })
          );
          if ((attempt?.failedCount ?? 0) >= MAX_GUESSES) {
            await withPublicEntityAdminThrottleContextInTransaction(
              transaction,
              key,
              scoped => scoped.authThrottle.updateMany({
                where: { key, lockedUntil: null },
                data: { lockedUntil: new Date(now.getTime() + LOCKOUT_MS), updatedAt: now },
              })
            );
            await withPublicEntityAdminTokenContextInTransaction(
              transaction,
              identifier,
              scoped => scoped.verificationToken.deleteMany({
                where: { identifier, token: liveToken.token },
              })
            );
            return { status: 'too-many' as const };
          }
          return { status: 'invalid' as const };
        }

        const consumed = await withPublicEntityAdminTokenContextInTransaction(
          transaction,
          identifier,
          scoped => scoped.verificationToken.deleteMany({
            where: { identifier, token: liveToken.token, expires: { gt: now } },
          })
        );
        if (consumed.count !== 1) return { status: 'invalid' as const };

        const key = throttleKey('guess', email);
        await withPublicEntityAdminThrottleContextInTransaction(
          transaction,
          key,
          scoped => scoped.authThrottle.updateMany({
            where: { key },
            data: { failedCount: 0, lockedUntil: null, updatedAt: now },
          })
        );
        return { status: 'ok' as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    if (outcome.status === 'too-many') {
      return NextResponse.json(
        { success: false, message: 'Too many verification attempts. Wait 30 minutes before trying again.' },
        { status: 429 }
      );
    }
    if (outcome.status !== 'ok') {
      return NextResponse.json(
        { success: false, message: 'Invalid or expired verification code.' },
        { status: 401 }
      );
    }

    await createEntitySession({
      purpose: 'clear-entity-session',
      email,
      role: 'admin',
      isSuperAdmin: false,
      tenantUserId,
      organizationId,
    });

    return NextResponse.json({
      success: true,
      message: 'OTP verified. Opening the Entity Admin Portal.',
    });
  } catch {
    console.error('Entity Admin Authentication Error (details suppressed).');
    return NextResponse.json(
      {
        success: false,
        message: 'Entity authentication could not be completed. Check the server configuration and logs.',
      },
      { status: 500 }
    );
  }
}
