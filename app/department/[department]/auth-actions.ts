// /app/department/[department]/auth-actions.ts
'use server';

import { prisma } from '@/lib/prisma';
import { financialTenantContextForOfficer, withFinancialContextTransaction } from '@/lib/financial-transaction';
import { issueDepartmentOtp } from '@/lib/department-otp';
import { requireTabAccess, isReservedGlobalAdminEmail } from '@/lib/permissions';
import { withPublicDepartmentOtpThrottleContextInTransaction } from '@/lib/tenant-context';

// All OTP issuing rules (cooldown, daily cap, Super Admin routing) live in lib/department-otp.ts.
// verifyOtp was removed on purpose: login is NextAuth signIn('credentials') only, so there is no
// second public endpoint that accepts code guesses.
export async function requestOtp(department: string, email: string) {
  return issueDepartmentOtp(department, email);
}

const ADMIN_ROLE_VALUES = ['admin', 'Admin', 'administrator', 'master'];
const isAdminRole = (role: unknown) =>
  ['admin', 'administrator', 'master'].includes(String(role || '').trim().toLowerCase());

// =========================================================
// ADMIN / SUPER ADMIN: UPDATE ACCOUNT STATUS & UNBLOCK
// Authorization comes from the DATABASE (membership of the target user's organization), not from
// the role string in the JWT, which can be hours stale and is stored in lowercase ('admin').
// =========================================================
export async function updateUserAccountStatus(
  targetUserId: string,
  newStatus: 'Active' | 'Inactive' | 'Blocked'
) {
  if (!['Active', 'Inactive', 'Blocked'].includes(newStatus)) {
    throw new Error('Invalid status.');
  }

  const targetBootstrap = await prisma.tenantUser.findUnique({
    where: { id: String(targetUserId) },
    select: { organizationId: true, email: true },
  });
  if (!targetBootstrap) throw new Error('User not found.');
  // This is an identity bootstrap lookup outside tenant RLS. Never call the
  // root-client global-admin registry helper from inside a tenant transaction.
  if (await isReservedGlobalAdminEmail(targetBootstrap.email)) {
    throw new Error('Global Super Admin accounts cannot be modified as tenant users.');
  }

  const org = await prisma.organization.findUnique({
    where: { id: targetBootstrap.organizationId },
    select: { id: true, subdomain: true },
  });
  if (!org) throw new Error('User not found.');

  // Verifies the caller is an active member of THIS organization (or the verified Super Admin).
  const actor = await requireTabAccess('tab-users', org.subdomain);
  const actorIsSuper = Boolean(actor.isSuper);
  if (!actorIsSuper && !isAdminRole(actor.role)) {
    throw new Error('Only an Admin or Super Admin can change account status or unblock users.');
  }

  const changedTarget = await withFinancialContextTransaction(async tx => {
    const target = await tx.tenantUser.findFirst({
      where: { id: String(targetUserId), organizationId: org.id },
    });
    if (!target) throw new Error('User not found.');
    if (target.email !== targetBootstrap.email) {
      throw new Error('The target account identity changed. Reload and try again.');
    }
    if (target.id === actor.id && newStatus !== 'Active') {
      throw new Error('You cannot deactivate or block your own account.');
    }

    // Never leave an organization without an active administrator.
    if (isAdminRole(target.role) && target.status === 'Active' && newStatus !== 'Active') {
      const others = await tx.tenantUser.count({
        where: { organizationId: org.id, status: 'Active', role: { in: ADMIN_ROLE_VALUES }, NOT: { id: target.id } },
      });
      if (others === 0) throw new Error('At least one active administrator must remain.');
    }

    const res = await tx.tenantUser.updateMany({
      where: { id: target.id, organizationId: org.id },
      data: {
        status: newStatus,
        ...(newStatus === 'Active'
          ? { otpAttempts: 0, otpCode: null, otpExpires: null }
          : { otpCode: null, otpExpires: null }),
      },
    });
    if (res.count !== 1) throw new Error('User not found.');

    if (newStatus === 'Active') {
      // AuthThrottle is identity/bootstrap state; clear the target's OTP lock in the same transaction.
      const throttleKey = `dept-otp-lock:${target.id}`;
      await withPublicDepartmentOtpThrottleContextInTransaction(
        tx,
        throttleKey,
        scopedTx => scopedTx.authThrottle.deleteMany({ where: { key: throttleKey } })
      );
    }

    try {
      await tx.systemLog.create({ data: {
        organizationId: org.id,
        user: actor.fullName || actor.name || actor.email || 'Admin',
        action: 'UPDATE_ACCOUNT_STATUS',
        details: `Set ${target.username} (${target.fullName}) to ${newStatus}.`,
      } });
    } catch (error) {
      console.warn('Account status audit logging failed.', error);
    }
    return target;
  }, financialTenantContextForOfficer(org.id, actor, 'tab-users'));

  return {
    success: true,
    message: `Account status for ${changedTarget.fullName} updated to ${newStatus}.`,
  };
}
