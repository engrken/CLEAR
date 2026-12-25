import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { provisionEntityWithTierCore } from '@/lib/provisioning/core';
import { isCalendarMode, type CalendarMode } from '@/lib/academic-periods';
import { withPublicOrganizationRegistrationIdContextTransaction } from '@/lib/tenant-context';

export const runtime = 'nodejs';

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw new Error('Verification configuration missing.');
  return key;
}

function digest(id: string, code: string) {
  return crypto.createHmac('sha256', secret()).update('public-freemium:' + id + ':' + code).digest('hex');
}

type RegistrationRecord = {
  id: string;
  organizationName: string;
  subdomain: string;
  type: string;
  adminName: string;
  adminEmail: string;
  academicYear: string;
  calendarMode: string;
};

type VerifyResult =
  | { kind: 'rejected' }
  | { kind: 'invalid' }
  | { kind: 'conflict' }
  | { kind: 'verified'; record: RegistrationRecord; lockTime: Date };

export async function POST(req: NextRequest) {
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Registration is not enabled.' }, { status: 503 });
  }

  let id = '';
  let code = '';
  try {
    const body = await req.json();
    id = String(body.id ?? '');
    code = String(body.code ?? '');
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || !/^[0-9]{6}$/.test(code)) {
    return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
  }

  try {
    // Attempt admission, exact registration read, HMAC verification and claim
    // happen in one Serializable transaction. Wrong codes still commit their
    // attempt increment; concurrent valid submissions cannot double-claim.
    const verification = await withPublicOrganizationRegistrationIdContextTransaction(
      id,
      'verify',
      async (tx): Promise<VerifyResult> => {
        const now = new Date();
        const admission = await tx.publicOrganizationRegistration.updateMany({
          where: {
            id,
            verifiedAt: null,
            expiresAt: { gt: now },
            attempts: { lt: 5 },
          },
          data: { attempts: { increment: 1 } },
        });
        if (admission.count !== 1) return { kind: 'rejected' };

        const record = await tx.publicOrganizationRegistration.findUnique({
          where: { id },
          select: {
            id: true,
            organizationName: true,
            subdomain: true,
            type: true,
            adminName: true,
            adminEmail: true,
            academicYear: true,
            calendarMode: true,
            verificationHash: true,
          },
        });
        if (!record || !isCalendarMode(record.calendarMode) ||
            !/^[a-f0-9]{64}$/i.test(record.verificationHash)) {
          return { kind: 'invalid' };
        }

        const expected = Buffer.from(record.verificationHash, 'hex');
        const actual = Buffer.from(digest(id, code), 'hex');
        if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
          return { kind: 'invalid' };
        }

        const lockTime = new Date();
        const claimed = await tx.publicOrganizationRegistration.updateMany({
          where: {
            id,
            adminEmail: record.adminEmail,
            verifiedAt: null,
            expiresAt: { gt: lockTime },
            attempts: { lte: 5 },
          },
          data: { verifiedAt: lockTime },
        });
        if (claimed.count !== 1) return { kind: 'conflict' };

        return {
          kind: 'verified',
          record: {
            id: record.id,
            organizationName: record.organizationName,
            subdomain: record.subdomain,
            type: record.type,
            adminName: record.adminName,
            adminEmail: record.adminEmail,
            academicYear: record.academicYear,
            calendarMode: record.calendarMode,
          },
          lockTime,
        };
      }
    );

    if (verification.kind === 'rejected') {
      return NextResponse.json({
        error: 'Code expired or verification attempts exhausted. Request a new code.',
      }, { status: 400 });
    }
    if (verification.kind === 'invalid') {
      return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
    }
    if (verification.kind === 'conflict') {
      return NextResponse.json({ error: 'Registration already being processed.' }, { status: 409 });
    }

    try {
      const { record, lockTime } = verification;
      const created = await provisionEntityWithTierCore('PUBLIC_VERIFIED_REGISTRATION', {
        name: record.organizationName,
        subdomain: record.subdomain,
        schoolGroup: record.subdomain,
        tier: 'Freemium',
        type: record.type,
        adminName: record.adminName,
        adminEmail: record.adminEmail,
        initialAcademicYear: record.academicYear,
        calendarMode: record.calendarMode as CalendarMode,
        includeSummer: false,
      }, {
        registrationId: id,
        verifiedAt: lockTime,
      });

      return NextResponse.json({
        success: true,
        department: created.department,
        message: 'Your Freemium workspace is ready.',
      });
    } catch (error) {
      await withPublicOrganizationRegistrationIdContextTransaction(
        id,
        'provision-reset',
        tx => tx.publicOrganizationRegistration.updateMany({
          where: { id, verifiedAt: verification.lockTime },
          data: { verifiedAt: null },
        })
      );
      console.error('Public Freemium provisioning failed', error instanceof Error ? error.message : 'unknown');
      return NextResponse.json({
        error: 'Workspace creation could not complete. Please retry, or contact support.',
      }, { status: 409 });
    }
  } catch (error) {
    console.error('Public registration verification failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Verification is temporarily unavailable.' }, { status: 503 });
  }
}
