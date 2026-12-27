import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { provisionEntityWithTierCore } from '@/lib/provisioning/core';
import { isCalendarMode } from '@/lib/academic-periods';
import {
  PublicOrganizationRegistrationRequestContextError,
  withPublicOrganizationRegistrationTicketTransaction
} from '@/lib/tenant-context';

export const runtime = 'nodejs';
const MAX_REQUEST_BYTES = 2 * 1024;

function secret() {
  const key = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw new Error('Verification configuration missing.');
  return key;
}

function digest(id: string, code: string) {
  return crypto.createHmac('sha256', secret()).update('public-freemium:' + id + ':' + code).digest('hex');
}

function timingSafeHashMatch(expectedHex: string, candidateHex: string) {
  const expected = Buffer.from(expectedHex, 'hex');
  const candidate = Buffer.from(candidateHex, 'hex');
  return expected.length === 32 && candidate.length === 32 &&
    crypto.timingSafeEqual(expected, candidate);
}

export async function POST(req: NextRequest) {
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Registration is not enabled.' }, { status: 503 });
  }

  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (declaredLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ error: 'Request is too large.' }, { status: 413 });
  }

  let id = '';
  let code = '';
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BYTES) {
      return NextResponse.json({ error: 'Request is too large.' }, { status: 413 });
    }
    const body = JSON.parse(raw) as Record<string, unknown>;
    id = String(body.id ?? '').trim();
    code = String(body.code ?? '').trim();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(id) || !/^[0-9]{6}$/.test(code)) {
    return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
  }

  try {
    const now = new Date();
    const claim = await withPublicOrganizationRegistrationTicketTransaction(
      id,
      async (tx, registration) => {
        if (registration.verifiedAt) return { kind: 'already-verified' as const };
        if (registration.expiresAt <= now || registration.attempts >= 5 ||
            !isCalendarMode(registration.calendarMode)) {
          return { kind: 'expired' as const };
        }

        // The helper holds this exact registration row FOR UPDATE. Every
        // attempt, hash check and successful claim is serialized on that row.
        const admission = await tx.publicOrganizationRegistration.updateMany({
          where: {
            id,
            verifiedAt: null,
            expiresAt: { gt: now },
            attempts: { lt: 5 }
          },
          data: { attempts: { increment: 1 } }
        });
        if (admission.count !== 1) return { kind: 'expired' as const };

        if (!timingSafeHashMatch(registration.verificationHash, digest(id, code))) {
          return { kind: 'invalid' as const };
        }

        const verifiedAt = new Date();
        const claimed = await tx.publicOrganizationRegistration.updateMany({
          where: {
            id,
            adminEmail: registration.adminEmail,
            verificationHash: registration.verificationHash,
            verifiedAt: null,
            expiresAt: { gt: verifiedAt },
            attempts: { lte: 5 }
          },
          data: { verifiedAt }
        });
        if (claimed.count !== 1) return { kind: 'already-claimed' as const };

        return {
          kind: 'verified' as const,
          verifiedAt,
          registration: {
            organizationName: registration.organizationName,
            subdomain: registration.subdomain,
            type: registration.type,
            adminName: registration.adminName,
            adminEmail: registration.adminEmail,
            academicYear: registration.academicYear,
            calendarMode: registration.calendarMode
          }
        };
      }
    );

    if (claim.kind === 'expired') {
      return NextResponse.json({
        error: 'Code expired or verification attempts exhausted. Request a new code.'
      }, { status: 400 });
    }
    if (claim.kind === 'already-verified' || claim.kind === 'already-claimed') {
      return NextResponse.json({ error: 'Registration already being processed.' }, { status: 409 });
    }
    if (claim.kind === 'invalid') {
      return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
    }

    try {
      const created = await provisionEntityWithTierCore('PUBLIC_VERIFIED_REGISTRATION', {
        name: claim.registration.organizationName,
        subdomain: claim.registration.subdomain,
        schoolGroup: claim.registration.subdomain,
        tier: 'Freemium',
        type: claim.registration.type,
        adminName: claim.registration.adminName,
        adminEmail: claim.registration.adminEmail,
        initialAcademicYear: claim.registration.academicYear,
        calendarMode: claim.registration.calendarMode,
        includeSummer: false
      }, {
        registrationId: id,
        verifiedAt: claim.verifiedAt
      });

      return NextResponse.json({
        success: true,
        department: created.department,
        message: 'Your Freemium workspace is ready.'
      });
    } catch (error) {
      await withPublicOrganizationRegistrationTicketTransaction(id, async tx =>
        tx.publicOrganizationRegistration.updateMany({
          where: {
            id,
            verifiedAt: claim.verifiedAt
          },
          data: { verifiedAt: null, attempts: 0 }
        })
      );
      console.error('Public Freemium provisioning failed', error instanceof Error ? error.message : 'unknown');
      return NextResponse.json({
        error: 'Workspace creation could not complete. Please retry, or contact support.'
      }, { status: 409 });
    }
  } catch (error) {
    if (error instanceof PublicOrganizationRegistrationRequestContextError) {
      return NextResponse.json({ error: 'Invalid verification registration.' }, { status: 400 });
    }
    console.error('Public registration verification failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Verification is temporarily unavailable.' }, { status: 503 });
  }
}
