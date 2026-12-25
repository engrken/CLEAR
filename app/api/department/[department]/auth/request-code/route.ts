// This narrow authentication endpoint is permitted in READ_ONLY mode.
// Financial/profile/provisioning Server Actions are never exempted by it.
import { NextResponse, type NextRequest } from 'next/server';
import { InvalidRequestBodyError, readJsonBodyLimited, RequestBodyTooLargeError } from '@/lib/request-body';
import { issueDepartmentOtp } from '@/lib/department-otp';

type Context = { params: Promise<{ department: string }> };
export const dynamic = 'force-dynamic';

const MAX_REQUEST_BYTES = 2048;
const NO_STORE = { 'Cache-Control': 'no-store' };
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: NO_STORE });

export async function POST(request: NextRequest, { params }: Context) {
  const { department } = await params;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(department)) {
    return reply({ success: false, message: 'Invalid department.' }, 400);
  }

  try {
    const parsedBody = await readJsonBodyLimited(request, MAX_REQUEST_BYTES);
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      return reply({ success: false, message: 'Invalid request.' }, 400);
    }

    const body = parsedBody as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return reply({ success: false, message: 'Enter a valid email address.' }, 400);
    }

    // Normal tenant and eligible Global Administrator accounts retain the
    // existing unified OTP/rate-limit logic. OTP verification uses NextAuth.
    const result = await issueDepartmentOtp(department, email);
    return reply(result);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return reply({ success: false, message: 'Invalid request.' }, 413);
    }
    if (error instanceof InvalidRequestBodyError) {
      return reply({ success: false, message: 'Invalid request.' }, 400);
    }
    // Avoid exposing SMTP internals, account eligibility or OTP secrets.
    return reply({
      success: false,
      message: 'Unable to issue a verification code. Please try again later.'
    }, 500);
  }
}
