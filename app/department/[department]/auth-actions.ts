// /app/department/[department]/auth-actions.ts
'use server';

import { issueDepartmentOtp } from '@/lib/department-otp';

// Department OTP policy (cooldown, daily cap and privileged-account routing)
// is centralized in lib/department-otp.ts.
export async function requestOtp(department: string, email: string) {
  return issueDepartmentOtp(department, email);
}
