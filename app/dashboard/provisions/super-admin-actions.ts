'use server';

import { withGlobalAdminContextTransaction, type GlobalAdminTransactionPrincipal } from '@/lib/tenant-context';
import { lockAndCheckBootstrapAdminRevocation, lockGlobalAdminRoster } from '@/lib/tenant-context-core';
import { requireSuperAdmin } from '@/lib/permissions';
import { isConfiguredBootstrapAdminEmail, normalizeGlobalAdminEmail } from '@/lib/super-admin';
import { revalidatePath } from 'next/cache';
import { sendEmail } from '@/lib/mailer';
import { validateTenantPromotion } from '@/lib/global-admin-promotion-policy';

const MANAGE_PATH = '/dashboard/provisions';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


function globalAdminPrincipal(actor: any): GlobalAdminTransactionPrincipal {
  const id = String(actor?.globalAdminId || '').trim();
  const email = String(actor?.email || '').trim().toLowerCase();
  const sessionVersion = actor?.globalAdminVersion;
  if (!id || !email || !Number.isSafeInteger(sessionVersion) || sessionVersion < 1) {
    throw new Error('Verified Global Super Admin identity is required.');
  }
  return { id, email, sessionVersion };
}

function refresh() {
  revalidatePath(MANAGE_PATH);
  revalidatePath(MANAGE_PATH + '/administrators');
  revalidatePath(MANAGE_PATH + '/security-audit');
}
async function sendGlobalAdminInvitation(email: string, name: string) {
  // Notification only; NEVER email a login token or impersonation link.
  // If SMTP is unavailable, authorization remains Pending and the admin can
  // request an OTP directly from System SuperAdmin Access.
  try {
    await sendEmail({
      to: email,
      subject: 'CLEAR System — Global Super Admin Invitation',
      text: `Hello ${name}, you have been invited as a CLEAR System global Super Admin. Open the official CLEAR dashboard and select System SuperAdmin Access. Enter this email address to request your own single-use verification code. This invitation expires after seven days. If unexpected, contact the system owner.`,
      html: `<div style="font:14px Arial,sans-serif;max-width:560px;margin:auto;padding:20px">
        <h2 style="color:#0b7292">CLEAR Global Super Admin Invitation</h2>
        <p>You've been invited to administer the CLEAR platform.</p>
        <p>Open the official CLEAR dashboard and choose <strong>System SuperAdmin Access</strong>.
           Use the invited email address to request and verify your personal one-time code.</p>
        <p>This invitation expires in 7 days. If you did not expect it, contact the system owner.</p>
      </div>`,
    });
  } catch (err) {
    console.error('Global Super Admin invitation notification unavailable:', err);
  }
}


export type GlobalAdminInviteState = {
  status: 'idle' | 'error' | 'success';
  message: string;
};

class InviteValidationError extends Error {}

export type BootstrapRevocationState = {
  status: 'idle' | 'error' | 'success';
  message: string;
};

export async function revokeBootstrapAdminAction(
  _previousState: BootstrapRevocationState,
  formData: FormData,
): Promise<BootstrapRevocationState> {
  try {
    const actor = await requireSuperAdmin();
    const principal = globalAdminPrincipal(actor);
    const bootstrapEmail = normalizeGlobalAdminEmail(process.env.SUPER_ADMIN_EMAIL);
    const confirmation = normalizeGlobalAdminEmail(formData.get('confirmation'));
    const confirmationPhrase = String(formData.get('confirmationPhrase') || '').trim();
    const reason = String(formData.get('reason') || '').trim();

    if (principal.id === 'bootstrap' || !bootstrapEmail || principal.email === bootstrapEmail) {
      return { status: 'error', message: 'A separate active database-backed Global Super Admin is required.' };
    }
    if (!EMAIL.test(bootstrapEmail) || bootstrapEmail.length > 254 ||
        confirmation !== bootstrapEmail ||
        confirmationPhrase !== 'REVOKE BOOTSTRAP ADMIN') {
      return { status: 'error', message: 'The exact bootstrap email and confirmation phrase must match.' };
    }
    if (reason.length < 10 || reason.length > 500) {
      return { status: 'error', message: 'Provide a reason containing 10–500 characters.' };
    }

    const outcome = await withGlobalAdminContextTransaction(principal, async tx => {
      // This obtains the same transaction advisory lock used by OTP/session
      // verification. It serializes the permanent marker with in-flight auth.
      await lockGlobalAdminRoster(tx);
      const alreadyRevoked = await lockAndCheckBootstrapAdminRevocation(tx, bootstrapEmail);
      if (alreadyRevoked) return 'already-revoked' as const;

      const activeAdmins = await tx.globalSuperAdmin.count({ where: { status: 'Active' } });
      if (activeAdmins < 1) {
        throw new Error('A verified database-backed Global Super Admin must remain active.');
      }

      await tx.globalAdminBootstrapRevocation.create({
        data: {
          email: bootstrapEmail,
          revokedById: principal.id,
          revokedByEmail: principal.email,
          reason,
        },
      });
      await tx.globalAdminAudit.create({
        data: {
          actorEmail: principal.email,
          targetEmail: bootstrapEmail,
          action: 'REVOKE_BOOTSTRAP_ADMIN',
          details: reason,
        },
      });
      return 'revoked' as const;
    });

    refresh();
    return {
      status: 'success',
      message: outcome === 'already-revoked'
        ? 'The bootstrap administrator has already been permanently revoked.'
        : 'Bootstrap administrator access has been permanently revoked. The database-backed administrator remains active.',
    };
  } catch (error) {
    console.error('Bootstrap administrator revocation failed (details suppressed).');
    return {
      status: 'error',
      message: error instanceof Error && error.message.includes('verified database-backed')
        ? error.message
        : 'Unable to revoke bootstrap access. Verify your database-backed Global Admin session and try again.',
    };
  }
}

export async function inviteGlobalAdmin(
  _previousState: GlobalAdminInviteState,
  formData: FormData,
): Promise<GlobalAdminInviteState> {
  // Server-only Super Admin authorization cannot be bypassed by the client.
  const actor = await requireSuperAdmin();
  const actorEmail = normalizeGlobalAdminEmail(actor.email);
  const principal = globalAdminPrincipal(actor);
  const email = normalizeGlobalAdminEmail(formData.get('email'));
  const suppliedName = String(formData.get('fullName') || '').trim();
  const promoteTenant = formData.get('promoteExistingTenant') === 'on';

  try {
    if (!EMAIL.test(email) || email.length > 254)
      throw new InviteValidationError('Enter a valid administrator email.');
    if (suppliedName.length < 2 || suppliedName.length > 120)
      throw new InviteValidationError('Administrator name must have 2–120 characters.');
    if (email === actorEmail || isConfiguredBootstrapAdminEmail(email))
      throw new InviteValidationError('The original Super Admin account cannot be invited or modified.');

    // A serializable DB transaction ensures that invitation, legacy OTP
    // invalidation, mobile-session revocation and audit entry happen together.
    const invite = await withGlobalAdminContextTransaction(principal, async tx => {
      const existing = await tx.globalSuperAdmin.findUnique({ where: { email } });
      if (existing) throw new InviteValidationError(
        'This email is already registered as a global administrator (' + existing.status + ').'
      );

      const memberships = await tx.tenantUser.findMany({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true, organizationId: true, fullName: true, role: true, status: true },
      });
      if (memberships.length && !promoteTenant) {
        throw new InviteValidationError(
          'This is an existing tenant account. Check "Promote existing tenant" to authorize its promotion.'
        );
      }
      if (promoteTenant && !memberships.length) {
        throw new InviteValidationError(
          'No tenant account was found for this email. Uncheck promotion to invite a new administrator.'
        );
      }

      if (promoteTenant) {
        const orgIds = Array.from(new Set(memberships.map(m => m.organizationId)));
        const candidates = await tx.tenantUser.findMany({
          where: { organizationId: { in: orgIds }, status: 'Active' },
          select: { id: true, organizationId: true, email: true, role: true, status: true },
        });
        const existingGlobals = await tx.globalSuperAdmin.findMany({
          where: { email: { in: candidates.map(u => u.email.trim().toLowerCase()) } },
          select: { email: true },
        });
        const globalEmails = new Set(existingGlobals.map(u => u.email));
        const policyError = validateTenantPromotion(
          memberships,
          candidates.map(u => ({
            ...u,
            reservedGlobalAdmin:
              isConfiguredBootstrapAdminEmail(u.email) || globalEmails.has(u.email.trim().toLowerCase()),
          })),
        );
        if (policyError) throw new InviteValidationError(policyError);
      }

      const fullName = promoteTenant ? memberships[0].fullName.trim() : suppliedName;
      if (fullName.length < 2 || fullName.length > 120) {
        throw new InviteValidationError('The tenant profile name must have 2–120 characters.');
      }

      await tx.globalSuperAdmin.create({ data: {
        email, fullName, status: 'Pending', invitedBy: actorEmail,
        invitationExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      } });

      if (promoteTenant) {
        const memberIds = memberships.map(m => m.id);
        // Preserve TenantUser records and transaction attribution.
        // Existing tenant OTPs and mobile sessions must not remain usable.
        await tx.tenantUser.updateMany({
          where: { id: { in: memberIds } },
          data: { otpCode: null, otpExpires: null, otpAttempts: 0 },
        });
        await tx.mobileSession.updateMany({
          where: { tenantUserId: { in: memberIds }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.globalAdminAudit.create({ data: {
        actorEmail, targetEmail: email,
        action: promoteTenant ? 'PROMOTE_TENANT_TO_GLOBAL_ADMIN' : 'INVITE_GLOBAL_ADMIN',
        details: promoteTenant
          ? 'Tenant memberships preserved; tenant OTPs and mobile sessions invalidated. First global OTP activation required.'
          : 'Invitation awaits first verified email OTP; expires in seven days.',
      } });
      return { fullName, promoted: promoteTenant };
    });

    await sendGlobalAdminInvitation(email, invite.fullName);
    refresh();
    return {
      status: 'success',
      message: invite.promoted
        ? 'Promotion invitation created. The tenant record is preserved; this email will now use global Super Admin OTP after verification.'
        : 'Global Super Admin invitation created. The person must activate it using their own email OTP.',
    };
  } catch (error) {
    if (error instanceof InviteValidationError)
      return { status: 'error', message: error.message };
    console.error('Global Super Admin invitation failed:', error);
    return { status: 'error', message: 'Unable to save the invitation. Check the account details and try again.' };
  }
}

export async function renewGlobalAdminInvitation(formData: FormData) {
  const actor = await requireSuperAdmin();
  const actorEmail = normalizeGlobalAdminEmail(actor.email);
  const principal = globalAdminPrincipal(actor);
  const id = String(formData.get('id') || '').trim();
  if (!id || id.length > 128) throw new Error('Invalid invitation target.');
  const target = await withGlobalAdminContextTransaction(principal, async tx => {
    const found = await tx.globalSuperAdmin.findUnique({ where: { id } });
    if (!found || found.status !== 'Pending' || found.email === actorEmail)
      throw new Error('Only a pending invitation may be renewed.');
    const changed = await tx.globalSuperAdmin.updateMany({
      where: { id, status: 'Pending', sessionVersion: found.sessionVersion },
      data: { invitationExpiresAt: new Date(Date.now() + 7*24*60*60*1000),
        sessionVersion: { increment: 1 } },
    });
    if (changed.count !== 1) throw new Error('Invitation changed concurrently.');
    await tx.verificationToken.deleteMany({ where: { identifier: found.email } });
    await tx.globalAdminAudit.create({ data: {
      actorEmail, targetEmail: found.email, action: 'RENEW_GLOBAL_ADMIN_INVITATION',
    } });
    return found;
  });
  await sendGlobalAdminInvitation(target.email, target.fullName);
  refresh();
}

export async function updateGlobalAdminStatus(formData: FormData) {
  const actor = await requireSuperAdmin();
  const actorEmail = normalizeGlobalAdminEmail(actor.email);
  const principal = globalAdminPrincipal(actor);
  const id = String(formData.get('id') || '').trim();
  const command = String(formData.get('command') || '');
  if (!id || id.length > 128 || !['disable', 'enable', 'revoke'].includes(command))
    throw new Error('Invalid global administrator action.');

  await withGlobalAdminContextTransaction(principal, async (tx) => {
    await lockGlobalAdminRoster(tx);
    const target = await tx.globalSuperAdmin.findUnique({ where: { id } });
    if (!target) throw new Error('Global administrator not found.');
    if (target.email === actorEmail || isConfiguredBootstrapAdminEmail(target.email))
      throw new Error('You cannot change your own or the bootstrap Super Admin account.');

    const allowed =
      (command === 'disable' && ['Active', 'Pending'].includes(target.status)) ||
      (command === 'enable' && target.status === 'Disabled') ||
      (command === 'revoke' && target.status !== 'Revoked');
    if (!allowed) throw new Error('Invalid status transition.');
    if (target.status === 'Active' && command !== 'enable') {
      const activeAdmins = await tx.globalSuperAdmin.count({ where: { status: 'Active' } });
      if (activeAdmins <= 1) {
        throw new Error('At least one active database-backed Global Super Admin must remain.');
      }
    }

    const nextStatus = command === 'disable' ? 'Disabled' :
      command === 'enable' ? (target.activatedAt ? 'Active' : 'Pending') : 'Revoked';
    const now = new Date();
    const changed = await tx.globalSuperAdmin.updateMany({
      where: { id, status: target.status, sessionVersion: target.sessionVersion },
      data: {
        status: nextStatus, sessionVersion: { increment: 1 },
        disabledAt: command === 'disable' ? now : null,
        ...(command === 'enable' && !target.activatedAt ? {
          invitationExpiresAt: new Date(now.getTime() + 7*24*60*60*1000),
        } : {}),
        ...(command === 'revoke' ? { revokedAt: now } : {}),
      },
    });
    if (changed.count !== 1) throw new Error('Account changed concurrently; reload and retry.');
    await tx.verificationToken.deleteMany({ where: { identifier: target.email } });
    await tx.globalAdminAudit.create({ data: {
      actorEmail, targetEmail: target.email,
      action: command === 'disable' ? 'DISABLE_GLOBAL_ADMIN' :
        command === 'enable' ? 'ENABLE_GLOBAL_ADMIN' : 'REVOKE_GLOBAL_ADMIN',
    } });
  });
  refresh();
}
