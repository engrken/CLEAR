import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/mailer';
import { academicYearStart, isCalendarMode } from '@/lib/academic-periods';
import { isReservedGlobalAdminEmail } from '@/lib/super-admin';
import {
  InvalidRequestBodyError,
  readJsonBodyLimited,
  RequestBodyTooLargeError,
} from '@/lib/request-body';
import { withPublicOrganizationRegistrationEmailTransaction } from '@/lib/tenant-context';

export const runtime = 'nodejs';

const MAX_REQUEST_BYTES = 2048;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const blocked = new Set([
  'api',
  'dashboard',
  'department',
  'admin',
  'www',
  'localhost',
  'login',
  'auth',
  'register',
  'pricing',
]);

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw new Error('Verification configuration missing.');
  return key;
}

function hash(id: string, code: string) {
  return crypto.createHmac('sha256', secret()).update('public-freemium:' + id + ':' + code).digest('hex');
}

type IssuanceOutcome =
  | { kind: 'already-verified' }
  | { kind: 'cooldown' }
  | { kind: 'daily-limit' }
  | { kind: 'issued'; id: string; code: string };

export async function POST(req: Request) {
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Registration is not yet enabled.' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await readJsonBodyLimited(req, MAX_REQUEST_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 413 });
    }
    if (error instanceof InvalidRequestBodyError) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const organizationName = typeof input.organizationName === 'string' ? input.organizationName.trim() : '';
  const subdomain = typeof input.subdomain === 'string' ? input.subdomain.trim().toLowerCase() : '';
  const type = typeof input.type === 'string' ? input.type : '';
  const adminName = typeof input.adminName === 'string' ? input.adminName.trim() : '';
  const adminEmail = typeof input.adminEmail === 'string' ? input.adminEmail.trim().toLowerCase() : '';
  const academicYear = typeof input.academicYear === 'string' ? input.academicYear.trim() : '';
  const calendarMode = typeof input.calendarMode === 'string' ? input.calendarMode : '';

  if (!organizationName || organizationName.length > 150 || !slugPattern.test(subdomain) || blocked.has(subdomain) ||
      !['Department', 'Organization'].includes(type) || !adminName || adminName.length > 150 ||
      !emailPattern.test(adminEmail) || adminEmail.length > 254 || !isCalendarMode(calendarMode)) {
    return NextResponse.json({ error: 'Check your organization and administrator details.' }, { status: 400 });
  }

  try {
    academicYearStart(academicYear);
  } catch {
    return NextResponse.json({ error: 'Use an academic year such as A.Y. 2026 - 2027.' }, { status: 400 });
  }

  try {
    // These are narrow public/bootstrap checks: the first consults only the
    // reserved global-admin email registry, and the second only confirms
    // public subdomain availability. Neither reads tenant business data.
    if (await isReservedGlobalAdminEmail(adminEmail)) {
      return NextResponse.json({ error: 'This email cannot register an organization.' }, { status: 400 });
    }
    if (await prisma.organization.findUnique({ where: { subdomain }, select: { id: true } })) {
      return NextResponse.json({ error: 'This organization URL is already taken.' }, { status: 409 });
    }

    const candidateId = crypto.randomUUID();
    const code = crypto.randomInt(100000, 1000000).toString();
    const issuance = await withPublicOrganizationRegistrationEmailTransaction(
      adminEmail,
      async (tx, existing): Promise<IssuanceOutcome> => {
        const now = new Date();
        if (existing?.verifiedAt) return { kind: 'already-verified' };
        if (existing && now.getTime() - existing.lastSentAt.getTime() < 60_000) {
          return { kind: 'cooldown' };
        }
        if (existing && now.getTime() - existing.createdAt.getTime() < 86_400_000 && existing.sendCount >= 5) {
          return { kind: 'daily-limit' };
        }

        const id = existing?.id || candidateId;
        const data = {
          organizationName,
          subdomain,
          type,
          adminName,
          adminEmail,
          academicYear,
          calendarMode,
          verificationHash: hash(id, code),
          expiresAt: new Date(now.getTime() + 10 * 60_000),
          lastSentAt: now,
          attempts: 0,
          verifiedAt: null,
        };

        if (existing) {
          const resetDailyCount = now.getTime() - existing.createdAt.getTime() >= 86_400_000;
          await tx.publicOrganizationRegistration.update({
            where: { id: existing.id },
            data: {
              ...data,
              sendCount: resetDailyCount ? 1 : existing.sendCount + 1,
              ...(resetDailyCount ? { createdAt: now } : {}),
            },
          });
        } else {
          await tx.publicOrganizationRegistration.create({
            data: { id, ...data },
          });
        }

        return { kind: 'issued', id, code };
      }
    );

    if (issuance.kind === 'already-verified') {
      return NextResponse.json({ error: 'This registration has already been verified.' }, { status: 409 });
    }
    if (issuance.kind === 'cooldown') {
      return NextResponse.json({ error: 'Please wait before requesting another code.' }, { status: 429 });
    }
    if (issuance.kind === 'daily-limit') {
      return NextResponse.json({ error: 'Daily verification request limit reached.' }, { status: 429 });
    }

    // SMTP runs only after the database transaction commits and releases its
    // exact registration/email lock.
    await sendEmail({
      to: adminEmail,
      subject: 'Verify your CLEAR Freemium registration',
      text: 'Your CLEAR registration verification code is ' + issuance.code + '. It expires in 10 minutes. Do not share it.',
      html: '<p>Your CLEAR organization verification code is <strong>' + issuance.code +
        '</strong>.</p><p>Expires in 10 minutes. Do not share this code.</p>',
    });

    return NextResponse.json({
      id: issuance.id,
      message: 'A verification code has been sent to the administrator email.',
    });
  } catch (error) {
    console.error('Public registration request failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Registration could not be processed. Please try again later.' }, { status: 503 });
  }
}
