import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import {
  InvalidRequestBodyError,
  readJsonBodyLimited,
  RequestBodyTooLargeError,
} from '@/lib/request-body';
import { isCalendarMode, type CalendarMode } from '@/lib/academic-periods';
import { provisionEntityWithTierCore } from '@/lib/provisioning/core';
import { withPublicOrganizationRegistrationChallengeTransaction } from '@/lib/tenant-context';

export const runtime = 'nodejs';

const MAX_REQUEST_BYTES = 2048;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw new Error('Verification configuration missing.');
  return key;
}

function digest(id: string, code: string) {
  return crypto.createHmac('sha256', secret()).update('public-freemium:' + id + ':' + code).digest('hex');
}

type VerificationOutcome =
  | { kind: 'invalid-registration' }
  | { kind: 'attempts-exhausted' }
  | { kind: 'invalid-code' }
  | { kind: 'already-processing' }
  | {
      kind: 'verified';
      record: {
        organizationName: string;
        subdomain: string;
        type: string;
        adminName: string;
        adminEmail: string;
        academicYear: string;
        calendarMode: CalendarMode;
      };
      lockTime: Date;
    };

export async function POST(req: Request) {
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Registration is not enabled.' }, { status: 503 });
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

  const payload = body as Record<string, unknown>;
  const id = typeof payload.id === 'string' ? payload.id.trim() : '';
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';
  if (!UUID_PATTERN.test(id) || !/^[0-9]{6}$/.test(code)) {
    return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
  }

  try {
    // Attempt increment, challenge comparison and one-use verifiedAt claim all
    // share one exact-row lock and one transaction. Invalid codes return an
    // outcome instead of throwing so the attempt counter is committed.
    const verification = await withPublicOrganizationRegistrationChallengeTransaction(
      id,
      async (tx, registrationExists): Promise<VerificationOutcome> => {
        if (!registrationExists) return { kind: 'invalid-registration' };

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
        if (admission.count !== 1) return { kind: 'attempts-exhausted' };

        const record = await tx.publicOrganizationRegistration.findUnique({
          where: { id },
          select: {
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
        if (!record || !isCalendarMode(record.calendarMode)) {
          return { kind: 'invalid-registration' };
        }
        const validatedCalendarMode: CalendarMode = record.calendarMode;

        if (!/^[a-f0-9]{64}$/i.test(record.verificationHash)) {
          return { kind: 'invalid-code' };
        }
        const expected = Buffer.from(record.verificationHash, 'hex');
        const actual = Buffer.from(digest(id, code), 'hex');
        if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
          return { kind: 'invalid-code' };
        }

        const lockTime = new Date();
        const claimed = await tx.publicOrganizationRegistration.updateMany({
          where: {
            id,
            verifiedAt: null,
            expiresAt: { gt: lockTime },
            attempts: { lte: 5 },
          },
          data: { verifiedAt: lockTime },
        });
        if (claimed.count !== 1) return { kind: 'already-processing' };

        return {
          kind: 'verified',
          record: {
            ...record,
            calendarMode: validatedCalendarMode,
          },
          lockTime,
        };
      }
    );

    if (verification.kind === 'invalid-registration') {
      return NextResponse.json({ error: 'Invalid registration.' }, { status: 400 });
    }
    if (verification.kind === 'attempts-exhausted') {
      return NextResponse.json({
        error: 'Code expired or verification attempts exhausted. Request a new code.',
      }, { status: 400 });
    }
    if (verification.kind === 'invalid-code') {
      return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
    }
    if (verification.kind === 'already-processing') {
      return NextResponse.json({ error: 'Registration already being processed.' }, { status: 409 });
    }

    const { record, lockTime } = verification;
    try {
      const created = await provisionEntityWithTierCore('PUBLIC_VERIFIED_REGISTRATION', {
        name: record.organizationName,
        subdomain: record.subdomain,
        schoolGroup: record.subdomain,
        tier: 'Freemium',
        type: record.type,
        adminName: record.adminName,
        adminEmail: record.adminEmail,
        initialAcademicYear: record.academicYear,
        calendarMode: record.calendarMode,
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
      // If provisioning fails, release only this exact claim. Never reset a
      // different registration or a later verification claim.
      await withPublicOrganizationRegistrationChallengeTransaction(id, async (tx, registrationExists) => {
        if (!registrationExists) return;
        await tx.publicOrganizationRegistration.updateMany({
          where: { id, verifiedAt: lockTime },
          data: { verifiedAt: null },
        });
      });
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
