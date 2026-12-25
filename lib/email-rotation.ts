// Verified email rotation for CLEAR tenant officers and student roster records.
// This module never changes financial records, receipts, permissions, or enrollments.
import 'server-only';
import crypto from 'node:crypto';
import { isIP } from 'node:net';
import { Prisma } from '@prisma/client';
import { sendEmail } from '@/lib/mailer';
import { ApiFailure } from '@/lib/mobile/http';
import { isReservedGlobalAdminEmail } from '@/lib/super-admin';
import {
  withEmailRotationContextTransaction,
  withEmailRotationThrottleContextInTransaction,
  withEmailRotationTokenContextInTransaction,
  type EmailRotationDatabaseScope
} from '@/lib/email-rotation-db-context';

type Actor = 'officer' | 'student';
type Scope = EmailRotationDatabaseScope & { actor: Actor };
const OTP_MS = 5 * 60_000;
const VERIFIED_MS = 10 * 60_000;
const COOLDOWN_MS = 60_000;
const WINDOW_MS = 60 * 60_000;
const MAX_GUESSES = 5;
const SENT = 'If this request is eligible, a verification code has been sent.';
const INVALID = 'The verification code is invalid or expired. Please restart verification.';
const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();
const validEmail = (email: string) => email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function secret() {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value || value.length < 32) throw new Error('CLEAR identity secret is not configured.');
  return value;
}
function digest(label: string, value: string) {
  return crypto.createHmac('sha256', secret()).update('clear-email-rotation:' + label + ':' + value).digest('hex');
}
function basis(scope: Scope) {
  return digest('scope', [scope.actor, scope.orgId, scope.accountId, norm(scope.currentEmail), scope.sessionKey].join('|'));
}
function identifier(scope: Scope, phase: 'current' | 'new', target = '') {
  return 'clear-email-rotation:otp:' + digest(phase, basis(scope) + ':' + norm(target));
}
function marker(scope: Scope) { return 'clear-email-rotation:verified:' + basis(scope); }
function sourceHash(req: Request) {
  const raw = process.env.VERCEL === '1' ? req.headers.get('x-vercel-forwarded-for') : null;
  const candidate = raw && !raw.includes(',') ? raw.trim() : '';
  return digest('source', isIP(candidate) ? candidate : 'unknown');
}
function throttleKey(label: string, scope: Scope, target = '') {
  return 'clear-email-rotation:' + label + ':' + digest('throttle', basis(scope) + ':' + norm(target));
}

async function consumeBudget(
  scope: Scope,
  key: string,
  max: number,
  cooldown: number,
  now: Date,
  targetEmail = scope.currentEmail
) {
  return withEmailRotationContextTransaction(
    { ...scope, targetEmail },
    'throttle',
    transaction => withEmailRotationThrottleContextInTransaction(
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
            OR: [
              { lastSentAt: null },
              { lastSentAt: { lte: new Date(now.getTime() - WINDOW_MS) } },
            ],
          },
          data: { failedCount: 0, lastSentAt: now, updatedAt: new Date(0) },
        });
        const result = await scoped.authThrottle.updateMany({
          where: {
            key,
            failedCount: { lt: max },
            updatedAt: { lte: new Date(now.getTime() - cooldown) },
            OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
          },
          data: { failedCount: { increment: 1 }, updatedAt: now },
        });
        return result.count === 1;
      }
    )
  );
}

async function admitSend(scope: Scope, phase: 'current' | 'new', target: string, req: Request) {
  const now = new Date();
  const source = await consumeBudget(
    scope,
    'clear-email-rotation:source:' + sourceHash(req),
    30,
    0,
    now,
    target
  );
  const account = await consumeBudget(
    scope,
    throttleKey('send:' + phase, scope, target),
    5,
    COOLDOWN_MS,
    now,
    target
  );
  return source && account;
}

async function spendGuess(scope: Scope, phase: 'current' | 'new', target: string, req: Request) {
  const now = new Date();
  const allowedSource = await consumeBudget(
    scope,
    'clear-email-rotation:verify:' + sourceHash(req),
    100,
    0,
    now,
    target
  );
  const allowedAccount = await consumeBudget(
    scope,
    throttleKey('guess:' + phase, scope, target),
    MAX_GUESSES,
    0,
    now,
    target
  );
  if (!allowedSource || !allowedAccount) {
    throw new ApiFailure(429, 'rate_limited', 'Too many attempts. Please try again later.');
  }
}

async function createCode(scope: Scope, phase: 'current' | 'new', target: string) {
  const code = crypto.randomInt(100000, 1000000).toString();
  const id = identifier(scope, phase, phase === 'new' ? target : '');
  const token = digest('code', id + ':' + code);
  const expires = new Date(Date.now() + OTP_MS);

  await withEmailRotationContextTransaction(
    { ...scope, targetEmail: target },
    'send',
    transaction => withEmailRotationTokenContextInTransaction(
      transaction,
      id,
      scoped => scoped.verificationToken.upsert({
        where: { identifier: id },
        create: { identifier: id, token, expires },
        update: { token, expires },
      })
    )
  );

  try {
    await sendEmail({
      to: target,
      subject: 'CLEAR System: Verify account email change',
      text: 'Your CLEAR email change verification code is ' + code + '. It expires in five minutes. If you did not request this, contact your department administrator.',
      html: '<div style="font-family:Arial,sans-serif;max-width:500px;padding:24px"><h2>CLEAR System</h2><p>Your email change verification code is:</p><p style="font-size:30px;letter-spacing:5px;font-weight:bold">' + code + '</p><p>This code expires in five minutes. If you did not request it, contact your department administrator.</p></div>',
    });
  } catch {
    try {
      await withEmailRotationContextTransaction(
        { ...scope, targetEmail: target },
        'cleanup',
        transaction => withEmailRotationTokenContextInTransaction(
          transaction,
          id,
          scoped => scoped.verificationToken.deleteMany({ where: { identifier: id, token } })
        )
      );
    } catch {
      console.error('[email-rotation] message cleanup failed');
    }
    console.error('[email-rotation] message delivery failed');
  }
}

async function consumeCode(scope: Scope, phase: 'current' | 'new', target: string, code: string) {
  const id = identifier(scope, phase, phase === 'new' ? target : '');
  if (!/^\d{6}$/.test(code)) throw new ApiFailure(400, 'invalid_code', INVALID);
  const token = digest('code', id + ':' + code);
  const consumed = await withEmailRotationContextTransaction(
    { ...scope, targetEmail: target },
    'verify',
    transaction => withEmailRotationTokenContextInTransaction(
      transaction,
      id,
      scoped => scoped.verificationToken.deleteMany({
        where: { identifier: id, token, expires: { gt: new Date() } },
      })
    )
  );
  if (consumed.count !== 1) throw new ApiFailure(400, 'invalid_code', INVALID);
}

async function assertCurrentScopeInTransaction(
  transaction: Prisma.TransactionClient,
  scope: Scope
) {
  const now = new Date();
  const organization = await transaction.organization.findUnique({
    where: { id: scope.orgId },
    select: { id: true, status: true },
  });
  if (!organization || String(organization.status || '').toLowerCase() !== 'active') {
    throw new ApiFailure(403, 'forbidden', 'This department is no longer active.');
  }
  if (scope.actor === 'student') {
    const student = await transaction.student.findFirst({
      where: {
        id: scope.accountId,
        organizationId: scope.orgId,
        email: { equals: norm(scope.currentEmail), mode: 'insensitive' },
      },
      select: { id: true },
    });
    const sessionIdentifier = 'clear-student:session:' + scope.sessionKey;
    const session = await withEmailRotationTokenContextInTransaction(
      transaction,
      sessionIdentifier,
      scoped => scoped.verificationToken.findUnique({
        where: { identifier: sessionIdentifier },
        select: { expires: true },
      })
    );
    if (!student || !session || session.expires <= now) {
      throw new ApiFailure(401, 'unauthorized', 'Your student record or clearance session has changed. Restart verification.');
    }
    return;
  }

  const officer = await transaction.tenantUser.findFirst({
    where: {
      id: scope.accountId,
      organizationId: scope.orgId,
      email: { equals: norm(scope.currentEmail), mode: 'insensitive' },
      status: 'Active',
    },
    select: { id: true },
  });
  const session = await transaction.mobileSession.findFirst({
    where: {
      id: scope.sessionKey,
      tenantUserId: scope.accountId,
      organizationId: scope.orgId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    select: { id: true },
  });
  if (!officer || !session) {
    throw new ApiFailure(401, 'unauthorized', 'Your officer profile or mobile session has changed. Sign in again.');
  }
}

async function assertCurrentEmail(scope: Scope) {
  await withEmailRotationContextTransaction(
    scope,
    'identity-check',
    transaction => assertCurrentScopeInTransaction(transaction, scope),
    { readOnly: true }
  );
}

async function requireCurrentVerified(scope: Scope) {
  if (scope.actor === 'student') return; // requireStudentClearanceSession verifies and rechecks the current email each request.
  const id = marker(scope);
  const exists = await withEmailRotationContextTransaction(
    scope,
    'verify',
    transaction => withEmailRotationTokenContextInTransaction(
      transaction,
      id,
      scoped => scoped.verificationToken.findUnique({
        where: { identifier: id },
        select: { token: true, expires: true },
      })
    ),
    { readOnly: true }
  );
  if (!exists || exists.token !== digest('approved', basis(scope)) || exists.expires <= new Date()) {
    throw new ApiFailure(401, 'unauthorized', 'Verify a code sent to your current officer email first.');
  }
}

/** An officer must freshly verify their registered address; the student already has an independently verified OTP session. */
export async function requestCurrentOfficerCode(scope: Scope, req: Request) {
  if (scope.actor !== 'officer') throw new ApiFailure(403, 'forbidden', 'Not available.');
  await assertCurrentEmail(scope);
  if (await admitSend(scope, 'current', '', req)) {
    await createCode(scope, 'current', norm(scope.currentEmail));
  }
  return { message: SENT };
}

export async function verifyCurrentOfficerCode(scope: Scope, input: string, req: Request) {
  if (scope.actor !== 'officer') throw new ApiFailure(403, 'forbidden', 'Not available.');
  await assertCurrentEmail(scope);
  await spendGuess(scope, 'current', '', req);

  if (!/^\d{6}$/.test(input)) throw new ApiFailure(400, 'invalid_code', INVALID);
  const otpId = identifier(scope, 'current', '');
  const otpToken = digest('code', otpId + ':' + input);
  const verifiedId = marker(scope);
  const verifiedToken = digest('approved', basis(scope));
  const verifiedExpires = new Date(Date.now() + VERIFIED_MS);

  await withEmailRotationContextTransaction(
    scope,
    'verify',
    async transaction => {
      await assertCurrentScopeInTransaction(transaction, scope);
      const consumed = await withEmailRotationTokenContextInTransaction(
        transaction,
        otpId,
        scoped => scoped.verificationToken.deleteMany({
          where: { identifier: otpId, token: otpToken, expires: { gt: new Date() } },
        })
      );
      if (consumed.count !== 1) throw new ApiFailure(400, 'invalid_code', INVALID);

      await withEmailRotationTokenContextInTransaction(
        transaction,
        verifiedId,
        scoped => scoped.verificationToken.upsert({
          where: { identifier: verifiedId },
          create: { identifier: verifiedId, token: verifiedToken, expires: verifiedExpires },
          update: { token: verifiedToken, expires: verifiedExpires },
        })
      );
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
  return { verified: true };
}

export async function requestNewEmailCode(scope: Scope, proposed: string, req: Request) {
  const newEmail = norm(proposed);
  if (!validEmail(newEmail) || newEmail === norm(scope.currentEmail)) {
    throw new ApiFailure(400, 'invalid', 'Provide a different valid new email address.');
  }
  await assertCurrentEmail(scope);
  await requireCurrentVerified(scope);

  // Do not turn the request endpoint into a roster/account enumeration oracle.
  const eligibility = await withEmailRotationContextTransaction(
    { ...scope, targetEmail: newEmail },
    'request-new',
    async transaction => {
      const existing = scope.actor === 'student'
        ? await transaction.student.findFirst({
          where: {
            organizationId: scope.orgId,
            id: { not: scope.accountId },
            email: { equals: newEmail, mode: 'insensitive' },
          },
          select: { id: true },
        })
        : await transaction.tenantUser.findFirst({
          where: {
            organizationId: scope.orgId,
            id: { not: scope.accountId },
            email: { equals: newEmail, mode: 'insensitive' },
          },
          select: { id: true },
        });
      return !existing;
    },
    { readOnly: true }
  );
  const reserved = scope.actor === 'officer' && await isReservedGlobalAdminEmail(newEmail);
  if (await admitSend(scope, 'new', newEmail, req) && eligibility && !reserved) {
    await createCode(scope, 'new', newEmail);
  }
  return { message: SENT };
}

/** One-use OTP is consumed in the same serializable transaction that updates the verified account. */
export async function confirmNewEmail(scope: Scope, proposed: string, rawCode: string, req: Request) {
  const newEmail = norm(proposed);
  if (!validEmail(newEmail) || newEmail === norm(scope.currentEmail)) {
    throw new ApiFailure(400, 'invalid', 'Invalid new email address.');
  }
  await assertCurrentEmail(scope);
  await requireCurrentVerified(scope);
  await spendGuess(scope, 'new', newEmail, req);
  if (!/^\d{6}$/.test(rawCode)) throw new ApiFailure(400, 'invalid_code', INVALID);
  if (scope.actor === 'officer' && await isReservedGlobalAdminEmail(newEmail)) {
    throw new ApiFailure(400, 'invalid_code', INVALID);
  }

  const otpId = identifier(scope, 'new', newEmail);
  const otpToken = digest('code', otpId + ':' + rawCode);
  await withEmailRotationContextTransaction(
    { ...scope, targetEmail: newEmail },
    'confirm',
    async tx => {
      await assertCurrentScopeInTransaction(tx, scope);
      if (scope.actor === 'officer') {
        const verifiedIdentifier = marker(scope);
        const verified = await withEmailRotationTokenContextInTransaction(
          tx,
          verifiedIdentifier,
          scoped => scoped.verificationToken.findUnique({
            where: { identifier: verifiedIdentifier },
            select: { token: true, expires: true },
          })
        );
        if (!verified || verified.token !== digest('approved', basis(scope)) || verified.expires <= new Date()) {
          throw new ApiFailure(401, 'unauthorized', 'Verify a code sent to your current officer email first.');
        }
      }
      const consumed = await withEmailRotationTokenContextInTransaction(
        tx,
        otpId,
        scoped => scoped.verificationToken.deleteMany({
          where: { identifier: otpId, token: otpToken, expires: { gt: new Date() } },
        })
      );
      if (consumed.count !== 1) throw new ApiFailure(400, 'invalid_code', INVALID);

      if (scope.actor === 'student') {
        const existing = await tx.student.findFirst({
          where: {
            organizationId: scope.orgId,
            id: { not: scope.accountId },
            email: { equals: newEmail, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (existing) {
          throw new ApiFailure(409, 'conflict', 'This email is already associated with a roster record. Contact your administrator.');
        }
        const updated = await tx.student.updateMany({
          where: {
            id: scope.accountId,
            organizationId: scope.orgId,
            email: { equals: norm(scope.currentEmail), mode: 'insensitive' },
          },
          data: { email: newEmail },
        });
        if (updated.count !== 1) {
          throw new ApiFailure(409, 'conflict', 'Your roster email changed. Please restart verification.');
        }
        const sessionIdentifier = 'clear-student:session:' + scope.sessionKey;
        await withEmailRotationTokenContextInTransaction(
          tx,
          sessionIdentifier,
          scoped => scoped.verificationToken.deleteMany({ where: { identifier: sessionIdentifier } })
        );
      } else {
        const existing = await tx.tenantUser.findFirst({
          where: {
            organizationId: scope.orgId,
            id: { not: scope.accountId },
            email: { equals: newEmail, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (existing) {
          throw new ApiFailure(409, 'conflict', 'This email is already used by another officer.');
        }
        const updated = await tx.tenantUser.updateMany({
          where: {
            id: scope.accountId,
            organizationId: scope.orgId,
            status: 'Active',
            email: { equals: norm(scope.currentEmail), mode: 'insensitive' },
          },
          data: { email: newEmail, otpCode: null, otpExpires: null },
        });
        if (updated.count !== 1) {
          throw new ApiFailure(409, 'conflict', 'Your profile changed. Please sign in again.');
        }
        await tx.mobileSession.updateMany({
          where: { tenantUserId: scope.accountId, organizationId: scope.orgId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        const verifiedIdentifier = marker(scope);
        await withEmailRotationTokenContextInTransaction(
          tx,
          verifiedIdentifier,
          scoped => scoped.verificationToken.deleteMany({ where: { identifier: verifiedIdentifier } })
        );
      }

      await tx.systemLog.create({
        data: {
          organizationId: scope.orgId,
          user: scope.actor === 'student' ? 'Verified student self-service' : 'Verified officer self-service',
          action: scope.actor === 'student' ? 'STUDENT_SELF_EMAIL_CHANGE' : 'OFFICER_SELF_EMAIL_CHANGE',
          // Stable internal ID for authorized audit, no OTP, bearer token, or raw emails.
          details: 'Verified two-address email change for ' + scope.actor + ' record ' + scope.accountId,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeoutMs: 15_000 }
  );
  return { success: true, message: 'Email updated. Please sign in or verify again using the new address.' };
}
