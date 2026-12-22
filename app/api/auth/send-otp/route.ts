import { NextResponse } from 'next/server';
import { issueSuperAdminOtp } from '@/lib/super-admin-otp';
import { InvalidRequestBodyError, readJsonBodyLimited, RequestBodyTooLargeError } from '@/lib/request-body';

const MAX_REQUEST_BYTES = 2048;
const NO_STORE = { 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: NO_STORE });

export async function POST(request: Request) {
  try {
    const body = await readJsonBodyLimited(request, MAX_REQUEST_BYTES);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ success: false, message: 'Invalid request.' }, 400);
    }

    const rawEmail = (body as Record<string, unknown>).email;
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return json({ success: false, message: 'Enter a valid email address.' }, 400);
    }

    // issueSuperAdminOtp retains its account-enumeration-safe public response,
    // per-email cooldown, hourly send budget, OTP expiry and guess lockout.
    const result = await issueSuperAdminOtp(email);
    return json(result);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return json({ success: false, message: 'Invalid request.' }, 413);
    }
    if (error instanceof InvalidRequestBodyError) {
      return json({ success: false, message: 'Invalid request.' }, 400);
    }
    // Never log the request body, email address, OTP, or provider exception.
    console.error('[admin-otp] send handler failed (details suppressed)');
    return json(
      { success: false, message: 'Unable to process the request.' },
      500
    );
  }
}
