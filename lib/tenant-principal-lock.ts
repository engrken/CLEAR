import 'server-only';
import type { Prisma } from '@prisma/client';

/**
 * Row locks for the authority that scopes a tenant transaction.
 * Lock order is authority-specific and must stay consistent:
 * - ordinary tenant principal: Organization, then TenantUser;
 * - database-backed Global Admin: GlobalSuperAdmin, then Organization.
 * FOR SHARE keeps revocation/status/role/sessionVersion updates from
 * overtaking the protected callback under PostgreSQL READ COMMITTED.
 */
export async function lockOrganizationAuthorityRow(
  transaction: Prisma.TransactionClient,
  organizationId: string,
): Promise<{ id: string; status: string } | null> {
  const rows = await transaction.$queryRawUnsafe<Array<{ id: string; status: string }>>(
    'SELECT "id", "status" FROM "Organization" WHERE "id" = $1 FOR SHARE',
    organizationId,
  );
  return rows[0] ?? null;
}

export async function lockTenantUserAuthorityRow(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  tenantUserId: string,
): Promise<{ id: string; role: string; allowedTabs: string } | null> {
  const rows = await transaction.$queryRawUnsafe<Array<{
    id: string;
    role: string;
    allowedTabs: string;
  }>>(
    'SELECT "id", "role", "allowedTabs" FROM "TenantUser" WHERE "id" = $1 AND "organizationId" = $2 AND "status" = $3 FOR SHARE',
    tenantUserId,
    organizationId,
    'Active',
  );
  return rows[0] ?? null;
}

export async function lockGlobalSuperAdminAuthorityRow(
  transaction: Prisma.TransactionClient,
  globalAdminId: string,
): Promise<{ email: string; status: string; sessionVersion: number } | null> {
  const rows = await transaction.$queryRawUnsafe<Array<{
    email: string;
    status: string;
    sessionVersion: number;
  }>>(
    'SELECT "email", "status", "sessionVersion" FROM "GlobalSuperAdmin" WHERE "id" = $1 FOR SHARE',
    globalAdminId,
  );
  return rows[0] ?? null;
}
