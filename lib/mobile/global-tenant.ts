// Global Mobile may inspect any organization, including inactive/archived tenants.
// Keep the admin identity, bearer session and tenant context attached to every read.
import 'server-only';
import type { Organization, Prisma } from '@prisma/client';
import {
  GlobalAdminPrincipalContextError,
  GlobalMobileOrganizationContextError,
  GlobalMobileSessionContextError,
  withGlobalAdminMobileSessionContextTransaction,
  withGlobalAdminMobileTenantContextTransaction,
} from '@/lib/tenant-context';
import { requireGlobalMobileAdmin } from '@/lib/mobile/global-session';
import { ApiFailure } from '@/lib/mobile/http';
import { normalizeDepartmentSlug } from '@/lib/roles';

async function resolveGlobalMobilePrincipal(req: Request, slug: string) {
  const { identity, session } = await requireGlobalMobileAdmin(req);
  const normalized = normalizeDepartmentSlug(slug);
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalized)) {
    throw new ApiFailure(404, 'not_found', 'Organization not found.');
  }
  return { identity, session, normalized };
}

function mapGlobalMobileTenantContextError(error: unknown): never {
  if (error instanceof GlobalAdminPrincipalContextError ||
      error instanceof GlobalMobileSessionContextError) {
    throw new ApiFailure(401, 'unauthorized', 'Your global administrator session has ended. Sign in again.');
  }
  if (error instanceof GlobalMobileOrganizationContextError) {
    throw new ApiFailure(404, 'not_found', 'Organization not found.');
  }
  throw error;
}

/**
 * Runs a cross-tenant Global Mobile read while the current GlobalSuperAdmin
 * and exact GlobalMobileSession are revalidated/locked and the selected
 * organization context is installed on the same transaction client.
 */
export async function withGlobalMobileTenantContext<TResult>(
  req: Request,
  slug: string,
  operation: (organization: Organization, transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const { identity, session, normalized } = await resolveGlobalMobilePrincipal(req, slug);
  try {
    return await withGlobalAdminMobileTenantContextTransaction(
      { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion },
      session.id,
      normalized,
      (transaction, organization) => operation(organization, transaction)
    );
  } catch (error) {
    return mapGlobalMobileTenantContextError(error);
  }
}


/**
 * Runs a read-only Global Mobile overview while the exact bearer session and
 * Global Super Admin principal remain locked for the complete query.
 */
export async function withGlobalMobileAdminReadContext<TResult>(
  req: Request,
  operation: (
    identity: Awaited<ReturnType<typeof requireGlobalMobileAdmin>>['identity'],
    transaction: Prisma.TransactionClient
  ) => Promise<TResult>
): Promise<TResult> {
  const { identity, session } = await requireGlobalMobileAdmin(req);
  try {
    return await withGlobalAdminMobileSessionContextTransaction(
      { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion },
      session.id,
      transaction => operation(identity, transaction)
    );
  } catch (error) {
    return mapGlobalMobileTenantContextError(error);
  }
}
