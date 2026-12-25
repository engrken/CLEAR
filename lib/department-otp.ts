import 'server-only';
import crypto from 'node:crypto';
import { sendEmail } from '@/lib/mailer';
import { sanitizeHTML } from '@/lib/utils';
import { isReservedGlobalAdminEmail, isGlobalSuperAdminEmail } from '@/lib/super-admin';
import { issueSuperAdminOtp } from '@/lib/super-admin-otp';
import { parseAllowedTabs } from '@/lib/role-permissions';
import {
  findPublicDepartmentOtpUserCandidate,
  withPublicDepartmentOtpContextTransaction,
  withPublicDepartmentOtpThrottleContextInTransaction,
} from '@/lib/tenant-context';

const TTL_MS = 5 * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_DAILY_SENDS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const LOCK_MS = 30 * 60 * 1000;
const GENERIC_SENT = 'If the account is registered and active, a verification code has been sent.';
const GENERIC_FAILURE = 'Invalid or expired verification code.';
const TOO_MANY = 'Too many incorrect attempts. Please try again later.';
const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();

function slug(v: unknown) {
  let value: string;
  try { value = decodeURIComponent(String(v ?? '')).toLowerCase().trim(); }
  catch { return ''; }
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value) ? value : '';
}

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw new Error('OTP signing secret must be configured with at least 32 characters.');
  return key;
}

function digest(code: string, userId: string) {
  return crypto.createHmac('sha256', secret()).update(`dept-otp:${userId}:${code}`).digest('hex');
}

export function departmentOtpEmailHash(email: string) {
  return crypto.createHmac('sha256', secret()).update('dept-otp-email:' + norm(email)).digest('hex');
}

const lockKey = (userId: string) => `dept-otp-lock:${userId}`;
const sendKey = (userId: string) => `dept-otp-send:${userId}`;

/** Backward-compatible export. */
export const parseTabs = parseAllowedTabs;

export async function issueDepartmentOtp(department: string, email: string) {
  const normalizedEmail = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('A valid email address is required.');
  }
  // Global operator emails (including pending, disabled and revoked) cannot
  // obtain independent tenant credentials. Live invitations use global OTP.
  if (await isReservedGlobalAdminEmail(normalizedEmail)) {
    if (await isGlobalSuperAdminEmail(normalizedEmail)) {
      return issueSuperAdminOtp(normalizedEmail);
    }
    return { success: true as const, message: GENERIC_SENT };
  }

  const departmentSlug = slug(department);
  if (!departmentSlug) return { success: true as const, message: GENERIC_SENT };
  const identityHash = departmentOtpEmailHash(normalizedEmail);
  const candidate = await findPublicDepartmentOtpUserCandidate(departmentSlug, normalizedEmail, identityHash);
  if (!candidate?.userId) return { success: true as const, message: GENERIC_SENT };

  const { organization } = candidate;
  const userId = candidate.userId;
  const now = new Date();
  const issued = await withPublicDepartmentOtpContextTransaction({
    purpose: 'issue',
    organizationId: organization.id,
    userId,
    emailHash: identityHash,
  }, async tx => {
    const activeOrganization = await tx.organization.findFirst({
      where: { id: organization.id, subdomain: departmentSlug, status: 'Active' },
      select: { id: true, name: true },
    });
    if (!activeOrganization) return null;

    const user = await tx.tenantUser.findFirst({
      where: {
        id: userId,
        organizationId: organization.id,
        email: { equals: normalizedEmail, mode: 'insensitive' },
        status: 'Active',
      },
    });
    if (!user) return null;

    const lockKeyValue = lockKey(user.id);
    const lock = await withPublicDepartmentOtpThrottleContextInTransaction(
      tx,
      lockKeyValue,
      throttleTx => throttleTx.authThrottle.findUnique({
        where: { key: lockKeyValue },
        select: { lockedUntil: true },
      })
    );
    if (lock?.lockedUntil && lock.lockedUntil > now) return null;

    // otpLastRequestedAt stores the START of the rolling 24-hour send budget.
    // The expiry timestamp of the previous code enforces the per-email cooldown.
    const oldWindowCutoff = new Date(now.getTime() - DAY_MS);
    await tx.tenantUser.updateMany({
      where: {
        id: user.id,
        organizationId: organization.id,
        OR: [{ otpLastRequestedAt: null }, { otpLastRequestedAt: { lte: oldWindowCutoff } }],
      },
      data: { otpRequestCount: 0, otpLastRequestedAt: now },
    });

    const sendKeyValue = sendKey(user.id);
    const admittedCooldown = await withPublicDepartmentOtpThrottleContextInTransaction(
      tx,
      sendKeyValue,
      async throttleTx => {
        await throttleTx.authThrottle.upsert({
          where: { key: sendKeyValue },
          create: { key: sendKeyValue, failedCount: 0, updatedAt: new Date(0) },
          update: {},
        });
        return throttleTx.authThrottle.updateMany({
          where: {
            key: sendKeyValue,
            updatedAt: { lte: new Date(now.getTime() - COOLDOWN_MS) },
          },
          data: { updatedAt: now },
        });
      }
    );
    if (!admittedCooldown.count) return null;

    const code = crypto.randomInt(100000, 1000000).toString();
    const codeHash = digest(code, user.id);
    const admitted = await tx.tenantUser.updateMany({
      where: {
        id: user.id,
        organizationId: organization.id,
        status: 'Active',
        otpRequestCount: { lt: MAX_DAILY_SENDS },
        OR: [{ otpExpires: null }, { otpExpires: { lte: new Date(now.getTime() + TTL_MS - COOLDOWN_MS) } }],
      },
      data: {
        otpCode: codeHash,
        otpExpires: new Date(now.getTime() + TTL_MS),
        otpAttempts: 0,
        otpRequestCount: { increment: 1 },
      },
    });
    if (admitted.count !== 1) return null;
    return { email: user.email, fullName: user.fullName, organizationName: activeOrganization.name, code, codeHash, userId: user.id };
  });
  if (!issued) return { success: true as const, message: GENERIC_SENT };

  try {
    await sendEmail({
      to: issued.email,
      subject: `CLEAR System: ${issued.organizationName} Verification Code`,
      html: `<div style="font-family:Arial,sans-serif;max-width:500px;padding:24px">
        <h2>CLEAR System</h2><p>Hello ${sanitizeHTML(issued.fullName)},</p>
        <p>Your verification code for ${sanitizeHTML(issued.organizationName)} is:</p>
        <p style="font-size:32px;letter-spacing:6px;font-weight:bold">${issued.code}</p>
        <p>This code expires in five minutes.</p></div>`,
      text: `Your CLEAR System verification code for ${issued.organizationName} is ${issued.code}. It expires in five minutes.`,
    });
  } catch (error) {
    console.error('Department OTP delivery failed:', error);
    // Clear ONLY the failed send's code; don't wipe a newer resend.
    await withPublicDepartmentOtpContextTransaction({
      purpose: 'delivery-cleanup',
      organizationId: organization.id,
      userId: issued.userId,
      emailHash: identityHash,
    }, tx => tx.tenantUser.updateMany({
      where: {
        id: issued.userId,
        organizationId: organization.id,
        otpCode: issued.codeHash,
      },
      data: { otpCode: null, otpExpires: null },
    }));
    throw new Error('Verification email could not be delivered. Please retry later.');
  }
  return { success: true as const, message: GENERIC_SENT };
}

export async function verifyDepartmentOtp(department: string, email: string, code: string) {
  const fail = { ok: false as const, message: GENERIC_FAILURE };
  const normalizedEmail = norm(email);
  if (await isReservedGlobalAdminEmail(normalizedEmail)) return fail;
  const departmentSlug = slug(department);
  if (!departmentSlug || !/^\d{6}$/.test(code)) return fail;

  const identityHash = emailHash(normalizedEmail);
  const candidate = await findPublicDepartmentOtpUserCandidate(departmentSlug, normalizedEmail, identityHash);
  if (!candidate?.userId) return fail;
  const { organization } = candidate;
  const userId = candidate.userId;

  const result = await withPublicDepartmentOtpContextTransaction({
    purpose: 'verify',
    organizationId: organization.id,
    userId,
    emailHash: identityHash,
  }, async tx => {
    const activeOrganization = await tx.organization.findFirst({
      where: { id: organization.id, subdomain: departmentSlug, status: 'Active' },
      select: { id: true },
    });
    if (!activeOrganization) return fail;

    const user = await tx.tenantUser.findFirst({
      where: {
        id: userId,
        organizationId: organization.id,
        email: { equals: normalizedEmail, mode: 'insensitive' },
        status: 'Active',
      },
    });
    if (!user?.otpCode || !user.otpExpires) return fail;
    const now = new Date();

    const lockKeyValue = lockKey(user.id);
    const lock = await withPublicDepartmentOtpThrottleContextInTransaction(
      tx,
      lockKeyValue,
      throttleTx => throttleTx.authThrottle.findUnique({
        where: { key: lockKeyValue },
        select: { lockedUntil: true },
      })
    );
    if (user.otpExpires <= now || (lock?.lockedUntil && lock.lockedUntil > now)) return fail;

    const codeHash = user.otpCode;
    // The condition on otpCode and attempts makes admission safe under concurrent guesses.
    const admitted = await tx.tenantUser.updateMany({
      where: {
        id: user.id,
        organizationId: organization.id,
        status: 'Active',
        otpCode: codeHash,
        otpExpires: { gt: now },
        otpAttempts: { lt: MAX_ATTEMPTS },
      },
      data: { otpAttempts: { increment: 1 } },
    });
    if (admitted.count !== 1) return fail;

    const current = await tx.tenantUser.findFirst({
      where: { id: user.id, organizationId: organization.id },
      select: { otpAttempts: true },
    });
    if (!current) return fail;

    const expected = Buffer.from(digest(code, user.id), 'hex');
    const supplied = Buffer.from(codeHash, 'hex');
    const matched = supplied.length === expected.length && crypto.timingSafeEqual(expected, supplied);
    if (!matched) {
      if (current.otpAttempts >= MAX_ATTEMPTS) {
        // Never lock a session after a newer code was issued or an older code consumed.
        const cleared = await tx.tenantUser.updateMany({
          where: { id: user.id, organizationId: organization.id, otpCode: codeHash },
          data: { otpCode: null, otpExpires: null, otpAttempts: 0 },
        });
        if (cleared.count === 1) {
          const lockUntil = new Date(now.getTime() + LOCK_MS);
          await withPublicDepartmentOtpThrottleContextInTransaction(tx, lockKeyValue, throttleTx =>
            throttleTx.authThrottle.upsert({
              where: { key: lockKeyValue },
              create: {
                key: lockKeyValue,
                failedCount: MAX_ATTEMPTS,
                lockedUntil: lockUntil,
                updatedAt: now,
              },
              update: {
                failedCount: MAX_ATTEMPTS,
                lockedUntil: lockUntil,
                updatedAt: now,
              },
            })
          );
        }
        return { ok: false as const, message: TOO_MANY };
      }
      return fail;
    }

    // Successfully consume only ONE pending code, even with simultaneous correct requests.
    const consumed = await tx.tenantUser.updateMany({
      where: {
        id: user.id,
        organizationId: organization.id,
        otpCode: codeHash,
        otpExpires: { gt: now },
        status: 'Active',
      },
      data: { otpCode: null, otpExpires: null, otpAttempts: 0 },
    });
    if (consumed.count !== 1) return fail;
    return { ok: true as const, user, org: organization, allowedTabs: parseTabs(user.allowedTabs) };
  });
  return result;
}
