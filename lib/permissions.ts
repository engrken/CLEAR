import 'server-only';

import { auth } from '@/auth';
import { headers } from 'next/headers';
import { maintenanceForTenant } from '@/lib/maintenance/service';
import { isSuperAdminEmail, isReservedGlobalAdminEmail, verifyGlobalAdminSession } from '@/lib/super-admin';
import { PRESET_ROLE_TABS, parseAllowedTabs } from '@/lib/role-permissions';
import { assertTenantSessionScope } from '@/lib/tenant-session-scope';
import { financialTenantContextForMember, withFinancialContextTransaction } from '@/lib/financial-transaction';
import { findPublicActiveOrganizationAccessCandidate, globalAdminPrincipalFromSession, withGlobalAdminContextTransaction } from '@/lib/tenant-context';

export { isSuperAdminEmail, isReservedGlobalAdminEmail, PRESET_ROLE_TABS, parseAllowedTabs };

const ADMIN_ROLES = new Set(['admin', 'administrator', 'master']);
const ALL_TABS = new Set(Object.values(PRESET_ROLE_TABS).flat());

function normalizeDepartment(department: string): string {
  let slug: string;
  try { slug = decodeURIComponent(String(department ?? '')).trim().toLowerCase(); }
  catch { throw new Error('Invalid department identifier.'); }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) {
    throw new Error('Invalid department identifier.');
  }
  return slug;
}

async function isSignedInSuperAdmin(user: any): Promise<boolean> {
  return Boolean(await verifyGlobalAdminSession({
    email: user?.email, role: user?.role,
    globalAdminId: user?.globalAdminId,
    globalAdminVersion: user?.globalAdminVersion,
  }));
}

async function assertActionMaintenanceWritable(department?: string) {
  // Server Actions may be POSTed directly to a different page path. Every
  // sensitive permission guard rechecks the effective maintenance policy,
  // independently of proxy routing and misleading caller-controlled paths.
  const headerStore = await headers();
  // Modern Server Actions carry next-action; progressive-enhancement forms
  // may instead POST multipart/form-urlencoded with only Content-Type.
  // Neither signal is present on ordinary page GETs.
  if (!headerStore.has('next-action') && !headerStore.has('content-type')) return;
  const current = await maintenanceForTenant(department);
  if (current.mode !== 'NORMAL') {
    throw new Error('503 Maintenance: This operation is temporarily unavailable.');
  }
}

export async function requireSuperAdmin(allowMaintenanceControl = false) {
  if (!allowMaintenanceControl) await assertActionMaintenanceWritable();
  const session = await auth();
  if (!session?.user) throw new Error('401 Unauthorized: Session expired or invalid.');
  if (!(await isSignedInSuperAdmin(session.user))) {
    throw new Error('403 Forbidden: Super administrator privileges are required.');
  }
  return session.user;
}

export type SessionOrganizationTarget = {
  id: string;
  subdomain: string;
  name: string;
  status: string;
};

/**
 * Resolves a backup/restore target without an unscoped Organization query.
 * Tenant sessions are pinned to their signed-in organization + department.
 * Global Super Admins may select a target only inside their verified global
 * control-plane transaction, including inactive or archived organizations.
 */
export async function resolveSessionOrganizationTarget(
  sessionUser: any,
  selectors: { organizationId?: string | null; department?: string | null }
): Promise<SessionOrganizationTarget | null> {
  if (!sessionUser?.email) return null;
  const requestedId = String(selectors?.organizationId || '').trim();
  let requestedSlug = '';
  if (selectors?.department) {
    try { requestedSlug = normalizeDepartment(String(selectors.department)); }
    catch { return null; }
  }

  if (await isSignedInSuperAdmin(sessionUser)) {
    if (!requestedId && !requestedSlug) return null;
    const principal = globalAdminPrincipalFromSession(sessionUser);
    const organization = await withGlobalAdminContextTransaction(
      principal,
      tx => requestedId
        ? tx.organization.findUnique({
          where: { id: requestedId },
          select: { id: true, subdomain: true, name: true, status: true }
        })
        : tx.organization.findUnique({
          where: { subdomain: requestedSlug },
          select: { id: true, subdomain: true, name: true, status: true }
        })
    );
    if (!organization || (requestedSlug && organization.subdomain.toLowerCase() !== requestedSlug)) {
      return null;
    }
    return organization;
  }

  const email = String(sessionUser.email).trim().toLowerCase();
  if (await isReservedGlobalAdminEmail(email)) {
    throw new Error('403 Forbidden: Invalid Super Admin session.');
  }

  const sessionOrganizationId = String(sessionUser.organizationId || '').trim();
  let sessionDepartment = '';
  try { sessionDepartment = normalizeDepartment(String(sessionUser.department || '')); }
  catch { return null; }
  if (!sessionOrganizationId || !sessionDepartment ||
      (requestedId && requestedId !== sessionOrganizationId) ||
      (requestedSlug && requestedSlug !== sessionDepartment)) {
    return null;
  }

  const organization = await findPublicActiveOrganizationAccessCandidate(sessionDepartment);
  if (!organization || organization.id !== sessionOrganizationId) return null;
  return organization;
}

async function loadAccess(department: string) {
  await assertActionMaintenanceWritable(department);
  const session = await auth();
  if (!session?.user?.email) throw new Error('401 Unauthorized: Session expired or invalid.');
  const sessionUser = session.user as any;
  const email = String(sessionUser.email).trim().toLowerCase();
  const isSuper = await isSignedInSuperAdmin(sessionUser);
  // Fail closed if a normal session somehow contains the privileged email.
  if ((await isReservedGlobalAdminEmail(email)) && !isSuper) throw new Error('403 Forbidden: Invalid Super Admin session.');

  const slug = normalizeDepartment(department);
  const org = isSuper
    ? await withGlobalAdminContextTransaction(
        globalAdminPrincipalFromSession(sessionUser),
        tx => tx.organization.findUnique({
          where: { subdomain: slug },
          select: { id: true, name: true, status: true },
        })
      )
    : await findPublicActiveOrganizationAccessCandidate(slug);
  if (!org) throw new Error('Organization not found.');
  if (String(org.status ?? '').toLowerCase() !== 'active' && !isSuper) {
    throw new Error('This organization is currently inactive or archived.');
  }

  if (isSuper) {
    return {
      sessionUser, email, isSuper, org, id: String(sessionUser.id || 'SuperAdmin'),
      name: String(sessionUser.name || 'Super Administrator'), role: 'SuperAdmin',
      allowedTabs: [...ALL_TABS],
    };
  }

  // The signed-in officer's organization must match the requested tenant.
  // A shared email address across tenant rosters is not an authorization grant.
  assertTenantSessionScope(sessionUser.organizationId, org.id);

  // Role and tab scope MUST come from a currently active tenant database record.
  const tenantUserId = String(sessionUser.id || '').trim();
  if (!tenantUserId) throw new Error('403 Forbidden: A tenant-bound session is required.');
  const member = await withFinancialContextTransaction(tx => tx.tenantUser.findFirst({
    where: {
      id: tenantUserId,
      organizationId: org.id,
      email: { equals: email, mode: 'insensitive' },
      status: 'Active',
    },
  }), financialTenantContextForMember(org.id, { id: tenantUserId }));
  if (!member) throw new Error('403 Forbidden: You do not belong to this organization.');
  const tabs = parseAllowedTabs(member.allowedTabs).filter(tab => ALL_TABS.has(tab));
  return {
    sessionUser, email, isSuper, org, id: member.id,
    name: member.fullName, role: member.role, allowedTabs: tabs,
  };
}

type Access = Awaited<ReturnType<typeof loadAccess>>;
function buildUser(a: Access) {
  return {
    ...a.sessionUser,
    id: a.id, name: a.name, fullName: a.name, email: a.email,
    role: a.role, allowedTabs: a.allowedTabs,
    organizationId: a.org.id, organizationName: a.org.name, isSuper: a.isSuper,
  };
}

/** Tenant membership is revalidated on every request, without requiring an unrelated module. */
export async function requireTenantMember(department: string) {
  return buildUser(await loadAccess(department));
}

/** Always supply department; never authorize based only on caller-provided organization IDs. */
export async function requireTabAccess(requiredTab: string, department: string) {
  if (!ALL_TABS.has(requiredTab)) throw new Error('403 Forbidden: Unknown module permission.');
  const access = await loadAccess(department);
  const role = String(access.role).trim().toLowerCase();
  if (!access.isSuper && !ADMIN_ROLES.has(role)) {
    // An empty allowedTabs string retains the existing preset-role fallback policy.
    const effectiveTabs = access.allowedTabs.length > 0
      ? access.allowedTabs
      : (PRESET_ROLE_TABS[role] || PRESET_ROLE_TABS.viewer);
    if (!effectiveTabs.includes(requiredTab)) {
      throw new Error(`403 Forbidden: Your account scope lacks permission for ${requiredTab}.`);
    }
  }
  return buildUser(access);
}

export async function requireOrgAdmin(department: string) {
  const access = await loadAccess(department);
  if (!access.isSuper && !ADMIN_ROLES.has(String(access.role).trim().toLowerCase())) {
    throw new Error('403 Forbidden: Administrator privileges are required.');
  }
  return buildUser(access);
}
