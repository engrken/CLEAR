import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { hasTabAccess } from './roles';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext,
  withTransactionLocalDigitalReceiptQueueContext,
  withTransactionLocalGlobalAdminContext
} from './tenant-context-core';
import { isConfiguredBootstrapAdminEmail, isSuperAdminEmail } from '@/lib/super-admin';

const TENANT_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000
} as const;

/**
 * Installs app.current_organization_id inside one interactive Prisma transaction.
 * organizationId must come from a server-authenticated, verified tenant context.
 * All work must use the supplied tx client.
 *
 * This helper installs context but does not authenticate its caller. The
 * caller must derive the organization ID from a verified session or trusted
 * system-worker selection and revalidate any user/worker authority before
 * accessing protected rows. It is not a database isolation boundary until
 * reviewed RLS policies and least-privilege grants are installed.
 *
 * Current uses include mobile session/data transactions, tenant-scoped worker
 * processing, per-organization backup export, and other reviewed tenant flows.
 */
export function withOrganizationContextTransaction<TResult>(
  organizationId: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number } = {}
): Promise<TResult> {
  const timeout = options.timeoutMs ?? TENANT_TRANSACTION_OPTIONS.timeout;
  const maxWait = options.maxWaitMs ?? TENANT_TRANSACTION_OPTIONS.maxWait;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error('Invalid organization transaction timing options.');
  }
  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(callback, { timeout, maxWait });

  return withTransactionLocalTenantContext(
    runTransaction,
    organizationId,
    TENANT_CONTEXT_SETTING_NAMES.organization,
    operation
  );
}


export class OrganizationPrincipalContextError extends Error {
  constructor() {
    super('The authenticated organization membership or permission is no longer valid.');
    this.name = 'OrganizationPrincipalContextError';
  }
}

export type OrganizationTransactionPrincipal = {
  organizationId: string;
  tenantUserId: string;
  requiredTab: string;
};

/**
 * Installs and verifies organization context inside an existing transaction,
 * then revalidates the current tenant officer and tab grant on that same
 * transaction client. This avoids nesting interactive transactions.
 */
export function withOrganizationPrincipalContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  principal: OrganizationTransactionPrincipal,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    principal.organizationId,
    TENANT_CONTEXT_SETTING_NAMES.organization,
    async contextualTransaction => {
      const [organization, officer] = await Promise.all([
        contextualTransaction.organization.findUnique({
          where: { id: principal.organizationId },
          select: { id: true, status: true }
        }),
        contextualTransaction.tenantUser.findFirst({
          where: {
            id: principal.tenantUserId,
            organizationId: principal.organizationId,
            status: 'Active'
          },
          select: { id: true, role: true, allowedTabs: true }
        })
      ]);
      if (!organization || String(organization.status || '').toLowerCase() !== 'active' ||
          !officer || !hasTabAccess(officer.role, officer.allowedTabs, principal.requiredTab)) {
        throw new OrganizationPrincipalContextError();
      }
      return operation(contextualTransaction);
    }
  );
}


/**
 * Opens a minimal worker-scoped transaction for candidate receipt queue metadata.
 * The callback must not read message content or any other tenant-owned table;
 * each candidate must be reloaded and processed with withOrganizationContextTransaction.
 */
export function withDigitalReceiptQueueContextTransaction<TResult>(
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(callback, TENANT_TRANSACTION_OPTIONS);

  return withTransactionLocalDigitalReceiptQueueContext(runTransaction, operation);
}


export type OrganizationGroupTransactionPrincipal = {
  organizationId: string;
  tenantUserId: string;
  email: string;
};

export class OrganizationGroupPrincipalContextError extends Error {
  constructor() {
    super('The active organization administrator or shared group scope is no longer valid.');
    this.name = 'OrganizationGroupPrincipalContextError';
  }
}

/**
 * Read-only shared-school-group query capability for the Entity Portal.
 * The organization context is set first; the authenticated active admin and
 * their current Organization.schoolGroup are then reloaded from the database.
 * Only that DB-derived group is installed as app.current_organization_group.
 *
 * The PostgreSQL transaction is explicitly READ ONLY. This is not a global
 * admin capability and must not be used for writes or to accept a client-
 * supplied group name. RLS group policies still require separate review.
 */
export function withOrganizationGroupContextTransaction<TResult>(
  principal: OrganizationGroupTransactionPrincipal,
  operation: (transaction: Prisma.TransactionClient, schoolGroup: string) => Promise<TResult>
): Promise<TResult> {
  const organizationId = String(principal?.organizationId || '').trim();
  const tenantUserId = String(principal?.tenantUserId || '').trim();
  const email = String(principal?.email || '').trim().toLowerCase();
  if (!organizationId || !tenantUserId || !email) {
    throw new OrganizationGroupPrincipalContextError();
  }

  return prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(tx),
      organizationId,
      TENANT_CONTEXT_SETTING_NAMES.organization,
      async organizationTransaction => {
        const member = await organizationTransaction.tenantUser.findFirst({
          where: {
            id: tenantUserId,
            organizationId,
            email: { equals: email, mode: 'insensitive' },
            status: 'Active',
          },
          select: {
            id: true,
            role: true,
            organization: {
              select: { id: true, status: true, schoolGroup: true },
            },
          },
        });
        if (!member || member.organization.id !== organizationId ||
            String(member.organization.status || '').toLowerCase() !== 'active' ||
            !['admin', 'administrator'].includes(String(member.role).trim().toLowerCase())) {
          throw new OrganizationGroupPrincipalContextError();
        }

        const schoolGroup = String(member.organization.schoolGroup || 'default-school').trim();
        if (!schoolGroup || schoolGroup.toLowerCase() === 'default-school' || schoolGroup.length > 255) {
          throw new OrganizationGroupPrincipalContextError();
        }

        return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(organizationTransaction),
          schoolGroup,
          TENANT_CONTEXT_SETTING_NAMES.organizationGroup,
          scopedTransaction => operation(scopedTransaction, schoolGroup)
        );
      }
    );
  }, TENANT_TRANSACTION_OPTIONS);
}

export type GlobalAdminTransactionPrincipal = {
  id: string;
  email: string;
  sessionVersion: number;
};

export function globalAdminPrincipalFromSession(session: {
  globalAdminId?: string | null;
  globalAdminVersion?: number | null;
  email?: string | null;
}): GlobalAdminTransactionPrincipal {
  const id = String(session?.globalAdminId || '').trim();
  const email = String(session?.email || '').trim().toLowerCase();
  const sessionVersion = session?.globalAdminVersion;
  if (!id || !email || typeof sessionVersion !== 'number' ||
      !Number.isSafeInteger(sessionVersion) || sessionVersion < 1) {
    throw new GlobalAdminPrincipalContextError();
  }
  return { id, email, sessionVersion };
}

export class GlobalAdminPrincipalContextError extends Error {
  constructor() {
    super('The authenticated Global Super Admin identity or session version is no longer valid.');
    this.name = 'GlobalAdminPrincipalContextError';
  }
}

/**
 * Opens a separate global control-plane transaction. A database-backed
 * administrator is revalidated by ID, email, active status and sessionVersion
 * inside the same transaction. The configured bootstrap account is accepted
 * only when the explicit environment switch remains enabled; it has no
 * fabricated GlobalSuperAdmin row. This does not grant ordinary tenant access.
 */
export function withGlobalAdminContextTransaction<TResult>(
  principal: GlobalAdminTransactionPrincipal,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number; isolationLevel?: Prisma.TransactionIsolationLevel } = {}
): Promise<TResult> {
  const id = String(principal?.id || '').trim();
  const email = String(principal?.email || '').trim().toLowerCase();
  const sessionVersion = principal?.sessionVersion;
  const timeout = options.timeoutMs ?? TENANT_TRANSACTION_OPTIONS.timeout;
  const maxWait = options.maxWaitMs ?? TENANT_TRANSACTION_OPTIONS.maxWait;
  if (!id || !email || !Number.isSafeInteger(sessionVersion) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error('A valid global administrator principal and transaction timing are required.');
  }

  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(callback, { timeout, maxWait, ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}) });

  return withTransactionLocalGlobalAdminContext(
    runTransaction,
    id,
    async tx => {
      if (id === 'bootstrap') {
        if (sessionVersion !== 1 || !isConfiguredBootstrapAdminEmail(email) || !isSuperAdminEmail(email)) {
          throw new GlobalAdminPrincipalContextError();
        }
      } else {
        // Lock the authenticating administrator row until commit. This
        // prevents a concurrent disable/revoke/sessionVersion increment from
        // racing between principal validation and a control-plane mutation.
        const rows = await tx.$queryRawUnsafe<Array<{
          id: string;
          email: string;
          status: string;
          sessionVersion: number;
        }>>(
          'SELECT "id", "email", "status", "sessionVersion" FROM "GlobalSuperAdmin" WHERE "id" = $1 FOR SHARE',
          id
        );
        const row = rows[0];
        if (!row || row.email.trim().toLowerCase() !== email || row.status !== 'Active' ||
            row.sessionVersion !== sessionVersion) {
          throw new GlobalAdminPrincipalContextError();
        }
      }
      return operation(tx);
    }
  );
}


/**
 * Installs a narrowly scoped child-entity provisioning intent into an
 * already-authorized parent-organization transaction. The organization ID and
 * group must be derived/revalidated from the active parent member in that same
 * transaction; groupName must be selected by the operation's policy and
 * checked for eligibility before sibling records are queried.
 *
 * This scope exists only for the one child-provisioning unit of work. Future
 * RLS policies must combine the group, parent ID, operation intent and
 * resulting child ID; the group GUC alone must never grant arbitrary writes.
 */
export async function setOrganizationGroupProvisioningContextInTransaction(
  transaction: Prisma.TransactionClient,
  input: {
    parentOrganizationId: string;
    schoolGroup: string;
    childOrganizationId?: string | null;
  }
): Promise<void> {
  const parentOrganizationId = String(input.parentOrganizationId || '').trim();
  const schoolGroup = String(input.schoolGroup || '').trim();
  const childOrganizationId = String(input.childOrganizationId || '').trim();
  if (!parentOrganizationId || !schoolGroup || schoolGroup.length > 255 ||
      childOrganizationId.length > 255) {
    throw new Error('A valid parent organization and group are required for child provisioning.');
  }

  const entries = [
    [TENANT_CONTEXT_SETTING_NAMES.organizationGroup, schoolGroup],
    [TENANT_CONTEXT_SETTING_NAMES.organizationGroupParent, parentOrganizationId],
    [TENANT_CONTEXT_SETTING_NAMES.organizationGroupChild, childOrganizationId],
    [TENANT_CONTEXT_SETTING_NAMES.organizationGroupWriteIntent, 'child-entity-provisioning'],
  ] as const;
  for (const [settingName, value] of entries) {
    const configured = await transaction.$queryRawUnsafe<Array<{ setting_value: string }>>(
      'SELECT set_config($1, $2, true) AS setting_value',
      settingName,
      value
    );
    if (configured[0]?.setting_value !== value) {
      throw new Error('PostgreSQL did not confirm the child-provisioning transaction context.');
    }
    const verified = await transaction.$queryRawUnsafe<Array<{ setting_value: string | null }>>(
      'SELECT current_setting($1, true) AS setting_value',
      settingName
    );
    if (verified[0]?.setting_value !== value) {
      throw new Error('PostgreSQL did not retain the child-provisioning transaction context.');
    }
  }
}
