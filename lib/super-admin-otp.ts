// lib/super-admin-otp.ts
import 'server-only';
import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { sendEmail } from '@/lib/mailer';
import { findEligibleGlobalAdminInTransaction, type GlobalIdentity } from '@/lib/super-admin';
import { withGlobalAdminContextInTransaction, withGlobalAdminOtpContextTransaction } from '@/lib/tenant-context';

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

const isPreviewOtp = () => process.env.VERCEL_ENV === 'preview';
const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();
const hash = (code: string) => {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('OTP signing secret must be configured with at least 32 characters.');
  return crypto.createHmac('sha256', secret).update('super-admin-otp:' + code).digest('hex');
};
const guessKey = (email: string) => 'super-admin-otp:guess:' + email;
const sendKey = (email: string) => 'super-admin-otp:send:' + email;

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Ensure both throttle rows exist and lock them in a stable key order. */
async function lockOtpThrottleRows(tx: Prisma.TransactionClient, email: string, now: Date) {
  const guess = guessKey(email);
  const send = sendKey(email);
  await tx.authThrottle.upsert({
    where: { key: guess },
    create: { key: guess, failedCount: 0, lockedUntil: null, updatedAt: now },
    update: {}
  });
  await tx.authThrottle.upsert({
    where: { key: send },
    create: { key: send, failedCount: 0, lastSentAt: now, updatedAt: new Date(0) },
    update: {}
  });
  await tx.$queryRawUnsafe<Array<{ key: string }>>(
    'SELECT "key" FROM "AuthThrottle" WHERE "key" IN ($1, $2) ORDER BY "key" FOR UPDATE',
    guess,
    send
  );
}

// ------------------------------------------------------------------ ISSUE
export async function issueSuperAdminOtp(email: string) {
  const generic = { success: true as const, message: SENT_MESSAGE };
  const normalizedEmail = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    return generic;
  }

  const now = new Date();
  const code = crypto.randomInt(100000, 1000000).toString();
  const tokenHash = hash(code);
  const expires = new Date(now.getTime() + TTL_MS);

  const admitted = await withGlobalAdminOtpContextTransaction(normalizedEmail, async tx => {
    const eligible = await findEligibleGlobalAdminInTransaction(tx, normalizedEmail);
    if (!eligible) return false;

    await lockOtpThrottleRows(tx, normalizedEmail, now);
    const guess = await tx.authThrottle.findUnique({ where: { key: guessKey(normalizedEmail) } });
    if (guess?.lockedUntil && guess.lockedUntil > now) return false;

    const send = sendKey(normalizedEmail);
    await tx.authThrottle.updateMany({
      where: {
        key: send,
        lastSentAt: { lte: new Date(now.getTime() - SEND_WINDOW_MS) }
      },
      data: { failedCount: 0, lastSentAt: now }
    });
    const sendAdmission = await tx.authThrottle.updateMany({
      where: {
        key: send,
        failedCount: { lt: MAX_SENDS_PER_WINDOW },
        updatedAt: { lte: new Date(now.getTime() - SEND_COOLDOWN_MS) }
      },
      data: { failedCount: { increment: 1 }, updatedAt: now }
    });
    if (sendAdmission.count !== 1) return false;

    await tx.verificationToken.upsert({
      where: { identifier: normalizedEmail },
      create: { identifier: normalizedEmail, token: tokenHash, expires },
      update: { token: tokenHash, expires }
    });
    return true;
  });

  if (!admitted) {
    if (isPreviewOtp()) console.info('[admin-otp] preview request suppressed by eligibility, lock, cooldown or send cap');
    return generic;
  }

  // SMTP/provider delivery is deliberately outside the transaction.
  try {
    const previewNotice = isPreviewOtp()
      ? '<p style="color:#b45309;font-weight:bold;">STAGING TEST ONLY — do not enter this code on the Production website.</p>'
      : '';
    await sendEmail({
      to: normalizedEmail,
      subject: isPreviewOtp()
        ? 'CLEAR STAGING ONLY: Global Administrator Verification Code'
        : 'CLEAR System: System Admin Verification Code',
      html:
        '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e0e0e0;border-radius:8px;">' +
        '<h2 style="color:#0dcaf0;margin-bottom:20px;">CLEAR System Authorization</h2>' +
        previewNotice +
        '<p style="color:#555;font-size:15px;">You are attempting to access the System Admin Setup Module.</p>' +
        '<p style="color:#555;font-size:15px;">Your one-time verification code is:</p>' +
        '<div style="background:#f8f9fa;padding:15px;text-align:center;border-radius:6px;margin:25px 0;">' +
        '<h1 style="letter-spacing:8px;margin:0;color:#212529;font-size:32px;">' + code + '</h1>' +
        '</div><p style="color:#777;font-size:13px;margin-top:30px;">' +
        'This code expires in 5 minutes. If you did not request this access, ignore this email.</p></div>',
      text: (isPreviewOtp() ? 'STAGING TEST ONLY. Use this code only on the CLEAR Preview website.\n' : '') +
        'Your CLEAR System verification code is: ' + code
    });
    if (isPreviewOtp()) console.info('[admin-otp] preview mail provider accepted dispatch');
  } catch {
    console.error('[admin-otp] delivery failure (details suppressed)');
    await withGlobalAdminOtpContextTransaction(normalizedEmail, async tx => {
      await tx.verificationToken.deleteMany({
        where: { identifier: normalizedEmail, token: tokenHash }
      });
    });
  }
  return generic;
}

// ----------------------------------------------------------------- VERIFY
export async function verifySuperAdminOtp(
  email: string,
  code: string
): Promise<{ ok: true; identity: GlobalIdentity } | { ok: false; message: string }> {
  const normalizedEmail = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      normalizedEmail.length > 254 || !/^\d{6}$/.test(code)) {
    return { ok: false, message: FAIL };
  }

  const now = new Date();
  const key = guessKey(normalizedEmail);
  const result = await withGlobalAdminOtpContextTransaction(normalizedEmail, async tx => {
    const eligible = await findEligibleGlobalAdminInTransaction(tx, normalizedEmail);
    if (!eligible) return { kind: 'invalid' as const };

    await lockOtpThrottleRows(tx, normalizedEmail, now);
    // Lock the one-time token after throttle rows, using the same lock order as issue.
    await tx.$queryRawUnsafe<Array<{ identifier: string }>>(
      'SELECT "identifier" FROM "VerificationToken" WHERE "identifier" = $1 FOR UPDATE',
      normalizedEmail
    );
    const token = await tx.verificationToken.findUnique({ where: { identifier: normalizedEmail } });
    if (!token || token.expires <= now) return { kind: 'invalid' as const };

    await tx.authThrottle.updateMany({
      where: { key, lockedUntil: { lte: now } },
      data: { failedCount: 0, lockedUntil: null, updatedAt: now }
    });

    const admission = await tx.authThrottle.updateMany({
      where: { key, failedCount: { lt: MAX_GUESSES }, lockedUntil: null },
      data: { failedCount: { increment: 1 }, updatedAt: now }
    });
    if (admission.count !== 1) {
      await tx.authThrottle.updateMany({
        where: { key, lockedUntil: null, failedCount: { gte: MAX_GUESSES } },
        data: { lockedUntil: new Date(now.getTime() + LOCK_MS), updatedAt: now }
      });
      await tx.verificationToken.deleteMany({ where: { identifier: normalizedEmail } });
      return { kind: 'locked' as const };
    }

    if (!safeEqual(token.token, hash(code))) {
      const throttle = await tx.authThrottle.findUnique({ where: { key } });
      if (throttle && throttle.failedCount >= MAX_GUESSES) {
        await tx.authThrottle.updateMany({
          where: { key, lockedUntil: null },
          data: { lockedUntil: new Date(now.getTime() + LOCK_MS), updatedAt: now }
        });
        await tx.verificationToken.deleteMany({ where: { identifier: normalizedEmail } });
        return { kind: 'locked' as const };
      }
      return { kind: 'invalid' as const };
    }

    const consumed = await tx.verificationToken.deleteMany({
      where: {
        identifier: normalizedEmail,
        token: token.token,
        expires: { gt: now }
      }
    });
    if (consumed.count !== 1) return { kind: 'invalid' as const };

    if (eligible.source === 'bootstrap') {
      await withGlobalAdminContextInTransaction(
        tx,
        { id: 'bootstrap', email: normalizedEmail, sessionVersion: 1 },
        globalTx => globalTx.globalAdminAudit.create({
          data: {
            actorEmail: normalizedEmail,
            targetEmail: normalizedEmail,
            action: 'BOOTSTRAP_GLOBAL_SIGN_IN'
          }
        })
      );
      await tx.authThrottle.updateMany({
        where: { key },
        data: { failedCount: 0, lockedUntil: null, updatedAt: now }
      });
      return { kind: 'success' as const, identity: eligible };
    }

    // The eligibility lookup holds the global account FOR SHARE. Re-read FOR
    // UPDATE before pending activation to serialize with revoke/disable actions.
    const accountRows = await tx.$queryRawUnsafe<Array<{
      id: string;
      email: string;
      fullName: string;
      status: string;
      invitationExpiresAt: Date;
      sessionVersion: number;
    }>>(
      'SELECT "id", "email", "fullName", "status", "invitationExpiresAt", "sessionVersion" ' +
      'FROM "GlobalSuperAdmin" WHERE "id" = $1 AND lower(btrim("email")) = $2 FOR UPDATE',
      eligible.id,
      normalizedEmail
    );
    const account = accountRows[0];
    if (!account || (account.status !== 'Active' && account.status !== 'Pending') ||
        (account.status === 'Pending' && account.invitationExpiresAt <= now)) {
      return { kind: 'invalid' as const };
    }

    const activated = await tx.globalSuperAdmin.updateMany({
      where: account.status === 'Pending'
        ? {
            id: account.id,
            email: normalizedEmail,
            status: 'Pending',
            invitationExpiresAt: { gt: now },
            sessionVersion: account.sessionVersion
          }
        : {
            id: account.id,
            email: normalizedEmail,
            status: 'Active',
            sessionVersion: account.sessionVersion
          },
      data: {
        status: 'Active',
        ...(account.status === 'Pending' ? { activatedAt: now } : {}),
        lastLoginAt: now
      }
    });
    if (activated.count !== 1) return { kind: 'invalid' as const };

    await withGlobalAdminContextInTransaction(
      tx,
      { id: account.id, email: normalizedEmail, sessionVersion: account.sessionVersion },
      globalTx => globalTx.globalAdminAudit.create({
        data: {
          actorEmail: normalizedEmail,
          targetEmail: normalizedEmail,
          action: account.status === 'Pending' ? 'ACTIVATE_GLOBAL_ADMIN' : 'GLOBAL_ADMIN_SIGN_IN'
        }
      })
    );
    await tx.authThrottle.updateMany({
      where: { key },
      data: { failedCount: 0, lockedUntil: null, updatedAt: now }
    });
    return {
      kind: 'success' as const,
      identity: {
        id: account.id,
        email: account.email,
        fullName: account.fullName,
        sessionVersion: account.sessionVersion,
        source: 'database' as const
      }
    };
  });

  if (result.kind === 'success') return { ok: true, identity: result.identity };
  if (result.kind === 'locked') {
    return {
      ok: false,
      message: 'Too many incorrect attempts. Please wait 30 minutes and request a new code.'
    };
  }
  return { ok: false, message: FAIL };
}
