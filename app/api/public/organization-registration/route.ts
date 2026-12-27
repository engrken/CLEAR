import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { sendEmail } from '@/lib/mailer';
import { academicYearStart, isCalendarMode } from '@/lib/academic-periods';
import { isReservedGlobalAdminEmail } from '@/lib/super-admin';
import {
  PublicOrganizationRegistrationRequestContextError,
  withPublicOrganizationRegistrationRequestTransaction
} from '@/lib/tenant-context';

export const runtime = 'nodejs';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const blocked = new Set(['api','dashboard','department','admin','www','localhost','login','auth','register','pricing']);
const MAX_REQUEST_BYTES = 8 * 1024;

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw new Error('Verification configuration missing.');
  return key;
}

function hash(id: string, code: string) {
  return crypto.createHmac('sha256', secret()).update('public-freemium:' + id + ':' + code).digest('hex');
}

export async function POST(req: NextRequest) {
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Registration is not yet enabled.' }, { status: 503 });
  }

  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (declaredLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: 'Request is too large.' }, { status: 413 });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) {
      return NextResponse.json({ error: 'Request is too large.' }, { status: 413 });
    }
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const organizationName = String(input.organizationName ?? '').trim();
  const subdomain = String(input.subdomain ?? '').trim().toLowerCase();
  const type = String(input.type ?? '');
  const adminName = String(input.adminName ?? '').trim();
  const adminEmail = String(input.adminEmail ?? '').trim().toLowerCase();
  const academicYear = String(input.academicYear ?? '').trim();
  const calendarMode = String(input.calendarMode ?? '');

  if (!organizationName || organizationName.length > 150 ||
      !slugPattern.test(subdomain) || blocked.has(subdomain) ||
      !['Department', 'Organization'].includes(type) ||
      !adminName || adminName.length > 150 ||
      !emailPattern.test(adminEmail) || adminEmail.length > 254 ||
      !isCalendarMode(calendarMode)) {
    return NextResponse.json({ error: 'Check your organization and administrator details.' }, { status: 400 });
  }
  try {
    academicYearStart(academicYear);
  } catch {
    return NextResponse.json({ error: 'Use an academic year such as A.Y. 2026 - 2027.' }, { status: 400 });
  }

  try {
    if (await isReservedGlobalAdminEmail(adminEmail)) {
      return NextResponse.json({ error: 'This email cannot register an organization.' }, { status: 400 });
    }

    const now = new Date();
    const idForNewRecord = crypto.randomUUID();
    const code = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);

    const result = await withPublicOrganizationRegistrationRequestTransaction(
      { adminEmail, subdomain },
      async tx => {
        const [organization, existing] = await Promise.all([
          tx.organization.findUnique({
            where: { subdomain },
            select: { id: true }
          }),
          tx.publicOrganizationRegistration.findUnique({
            where: { adminEmail }
          })
        ]);

        if (organization) return { kind: 'subdomain-taken' as const };
        if (existing?.verifiedAt) return { kind: 'already-verified' as const };

        const conflictingRequest = await tx.publicOrganizationRegistration.findFirst({
          where: {
            subdomain,
            ...(existing ? { id: { not: existing.id } } : {}),
            verifiedAt: null,
            expiresAt: { gt: now }
          },
          select: { id: true }
        });
        if (conflictingRequest) return { kind: 'subdomain-pending' as const };

        if (existing && now.getTime() - existing.lastSentAt.getTime() < 60_000) {
          return { kind: 'cooldown' as const };
        }
        if (existing && now.getTime() - existing.createdAt.getTime() < 86_400_000 &&
            existing.sendCount >= 5) {
          return { kind: 'daily-limit' as const };
        }

        const resetWindow = Boolean(existing && now.getTime() - existing.createdAt.getTime() >= 86_400_000);
        const data = {
          organizationName,
          subdomain,
          type,
          adminName,
          adminEmail,
          academicYear,
          calendarMode,
          expiresAt,
          lastSentAt: now,
          attempts: 0,
          verifiedAt: null
        };

        if (existing) {
          const verificationHash = hash(existing.id, code);
          const updated = await tx.publicOrganizationRegistration.updateMany({
            where: {
              id: existing.id,
              adminEmail,
              verifiedAt: null
            },
            data: {
              ...data,
              verificationHash,
              sendCount: resetWindow ? 1 : { increment: 1 },
              ...(resetWindow ? { createdAt: now } : {})
            }
          });
          if (updated.count !== 1) throw new Error('The registration changed while the verification request was being prepared.');
          return {
            kind: 'queued' as const,
            id: existing.id,
            verificationHash
          };
        }

        const verificationHash = hash(idForNewRecord, code);
        await tx.publicOrganizationRegistration.create({
          data: {
            id: idForNewRecord,
            ...data,
            verificationHash,
            sendCount: 1
          }
        });
        return {
          kind: 'queued' as const,
          id: idForNewRecord,
          verificationHash
        };
      }
    );

    if (result.kind === 'subdomain-taken' || result.kind === 'subdomain-pending') {
      return NextResponse.json({ error: 'This organization URL is already taken or reserved.' }, { status: 409 });
    }
    if (result.kind === 'already-verified') {
      return NextResponse.json({ error: 'This registration has already been verified.' }, { status: 409 });
    }
    if (result.kind === 'cooldown') {
      return NextResponse.json({ error: 'Please wait before requesting another code.' }, { status: 429 });
    }
    if (result.kind === 'daily-limit') {
      return NextResponse.json({ error: 'Daily verification request limit reached.' }, { status: 429 });
    }

    // Provider delivery is deliberately outside the registration transaction.
    try {
      await sendEmail({
        to: adminEmail,
        subject: 'Verify your CLEAR Freemium registration',
        text: 'Your CLEAR registration verification code is ' + code + '. It expires in 10 minutes. Do not share it.',
        html: '<p>Your CLEAR organization verification code is <strong>' + code +
          '</strong>.</p><p>Expires in 10 minutes. Do not share this code.</p>'
      });
    } catch {
      await withPublicOrganizationRegistrationRequestTransaction(
        { adminEmail, subdomain, registrationId: result.id },
        tx => tx.publicOrganizationRegistration.updateMany({
          where: {
            id: result.id,
            adminEmail,
            verificationHash: result.verificationHash,
            verifiedAt: null
          },
          data: { expiresAt: new Date() }
        })
      );
      console.error('Public registration email delivery failed (details suppressed).');
      return NextResponse.json({ error: 'Registration email could not be delivered. Please retry later.' }, { status: 503 });
    }

    return NextResponse.json({
      id: result.id,
      message: 'A verification code has been sent to the administrator email.'
    });
  } catch (error) {
    if (error instanceof PublicOrganizationRegistrationRequestContextError) {
      return NextResponse.json({ error: 'Registration could not be safely processed.' }, { status: 409 });
    }
    console.error('Public registration request failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Registration could not be processed. Please try again later.' }, { status: 503 });
  }
}
