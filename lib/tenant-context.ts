import 'server-only';
import { Prisma, type Organization } from '@prisma/client';
import { prisma } from './prisma';
import { hasTabAccess } from './roles';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext,
  withTransactionLocalDigitalReceiptQueueContext,
  withTransactionLocalBackupOrganizationRegistryContext,
  withTransactionLocalGlobalAdminContext,
  withTransactionLocalGlobalAdminOtpContext,
  withTransactionLocalGlobalAdminIdentityRegistryContext,
  lockAndCheckBootstrapAdminRevocation,
  setTransactionLocalOrganizationGroupProvisioningContext
} from './tenant-context-core';
import { isBootstrapAdminEnabled, matchesConfiguredBootstrapEmail } from '@/lib/bootstrap-admin-policy';
import {
  lockOrganizationAuthorityRow,
  lockTenantUserAuthorityRow,
} from '@/lib/tenant-principal-lock';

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
/**
 * Opens an organization transaction and keeps the current officer plus
 * required tab permission locked/revalidated for every query in the callback.
 */
export function withOrganizationPrincipalContextTransaction<TResult>(
  principal: OrganizationTransactionPrincipal,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: {
    timeoutMs?: number;
    maxWaitMs?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  } = {}
): Promise<TResult> {
  const timeout = options.timeoutMs ?? TENANT_TRANSACTION_OPTIONS.timeout;
  const maxWait = options.maxWaitMs ?? TENANT_TRANSACTION_OPTIONS.maxWait;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error('Invalid organization principal transaction timing options.');
  }
  return prisma.$transaction(
    transaction => withOrganizationPrincipalContextInTransaction(transaction, principal, operation),
    {
      timeout,
      maxWait,
      ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
    }
  );
}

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
      // Keep the shared lock order identical to financial transactions:
      // Organization first, then TenantUser. Both locks remain held until the
      // caller's existing transaction commits or rolls back.
      const organization = await lockOrganizationAuthorityRow(
        contextualTransaction, principal.organizationId,
      );
      const officer = organization
        ? await lockTenantUserAuthorityRow(
            contextualTransaction, principal.organizationId, principal.tenantUserId,
          )
        : null;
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


/**
 * Enumerates only organization registry identifiers needed by the scheduled
 * encrypted backup worker. The transaction is read-only and the callback is
 * intentionally limited to the Organization.findMany delegate.
 */
type BackupOrganizationRegistryTransaction = Pick<Prisma.TransactionClient, "$queryRawUnsafe"> & {
  readonly organization: Pick<Prisma.TransactionClient["organization"], "findMany">;
};

export function withBackupOrganizationRegistryContextTransaction<TResult>(
  operation: (transaction: BackupOrganizationRegistryTransaction) => Promise<TResult>
): Promise<TResult> {
  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    return callback(transaction);
  }, TENANT_TRANSACTION_OPTIONS);

  return withTransactionLocalBackupOrganizationRegistryContext<Prisma.TransactionClient, TResult>(
    runTransaction,
    transaction => operation(transaction as BackupOrganizationRegistryTransaction)
  );
}

export function listOrganizationsForBackupWorker(): Promise<Array<{ id: string; subdomain: string }>> {
  return withBackupOrganizationRegistryContextTransaction(transaction =>
    transaction.organization.findMany({
      select: { id: true, subdomain: true },
      orderBy: { id: "asc" }
    })
  );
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

/**
 * Pre-tenant email lookup/issuance capability for one normalized administrator
 * address. It can inspect only the registration metadata needed for cooldown,
 * daily-send and verified-state decisions. Existing rows are locked while the
 * issuance callback updates them; new rows are created under the same exact
 * email context. SMTP delivery must happen after this transaction commits.
 */
export type PublicOrganizationRegistrationIssueRecord = {
  id: string;
  verifiedAt: Date | null;
  lastSentAt: Date;
  createdAt: Date;
  sendCount: number;
};

export class PublicOrganizationRegistrationEmailContextError extends Error {
  constructor() {
    super('The public organization registration email scope is unavailable.');
    this.name = 'PublicOrganizationRegistrationEmailContextError';
  }
}

export function withPublicOrganizationRegistrationEmailTransaction<TResult>(
  adminEmail: string,
  operation: (
    transaction: Prisma.TransactionClient,
    existing: PublicOrganizationRegistrationIssueRecord | null
  ) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number } = {}
): Promise<TResult> {
  const email = String(adminEmail || '').trim().toLowerCase();
  const timeout = options.timeoutMs ?? 20_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true' ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new PublicOrganizationRegistrationEmailContextError();
  }

  return prisma.$transaction(async tx =>
    withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(tx),
      email,
      TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationEmail,
      async contextualTx => {
        // Serialize first-time requests too: a row lock cannot protect the
        // absent-row case when two requests share the same administrator email.
        await contextualTx.$queryRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          email
        );
        const locked = await contextualTx.$queryRawUnsafe<Array<{ id: string }>>(
          'SELECT "id" FROM "PublicOrganizationRegistration" WHERE "adminEmail" = $1 FOR UPDATE',
          email
        );
        if (locked.length > 1) throw new PublicOrganizationRegistrationEmailContextError();

        const existing = locked.length === 1
          ? await contextualTx.publicOrganizationRegistration.findUnique({
              where: { adminEmail: email },
              select: {
                id: true,
                verifiedAt: true,
                lastSentAt: true,
                createdAt: true,
                sendCount: true,
              },
            })
          : null;
        return operation(contextualTx, existing);
      }
    ),
    {
      timeout,
      maxWait,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    }
  );
}

/**
 * A separate public capability for verifying the email-code challenge that
 * precedes organization provisioning. It is keyed to one registration only
 * and must not be reused for general public registration or tenant reads.
 *
 * The exact row is locked for the full attempt/claim transaction so concurrent
 * guesses cannot bypass the five-attempt counter or race the one-use claim.
 */
export class PublicOrganizationRegistrationChallengeContextError extends Error {
  constructor() {
    super('The public organization registration challenge is unavailable.');
    this.name = 'PublicOrganizationRegistrationChallengeContextError';
  }
}

export function withPublicOrganizationRegistrationChallengeTransaction<TResult>(
  registrationId: string,
  operation: (
    transaction: Prisma.TransactionClient,
    registrationExists: boolean
  ) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number } = {}
): Promise<TResult> {
  const id = String(registrationId || '').trim();
  const timeout = options.timeoutMs ?? 20_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (process.env.PUBLIC_ORG_REGISTRATION_ENABLED !== 'true' ||
      !uuidPattern.test(id) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new PublicOrganizationRegistrationChallengeContextError();
  }

  return prisma.$transaction(async tx =>
    withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(tx),
      id,
      TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationChallenge,
      async contextualTx => {
        const locked = await contextualTx.$queryRawUnsafe<Array<{ id: string }>>(
          'SELECT "id" FROM "PublicOrganizationRegistration" WHERE "id" = $1 FOR UPDATE',
          id
        );
        return operation(contextualTx, locked.length === 1);
      }
    ),
    {
      timeout,
      maxWait,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    }
  );
}

export type VerifiedPublicOrganizationRegistrationPrincipal = {
  registrationId: string;
  verifiedAt: Date;
};

export type VerifiedPublicOrganizationRegistration = {
  id: string;
  organizationName: string;
  subdomain: string;
  type: string;
  adminName: string;
  adminEmail: string;
  academicYear: string;
  calendarMode: string;
  verifiedAt: Date;
  expiresAt: Date;
  attempts: number;
};

export class PublicOrganizationRegistrationContextError extends Error {
  constructor() {
    super('The verified public organization registration is expired, already consumed, or no longer matches its claim.');
    this.name = 'PublicOrganizationRegistrationContextError';
  }
}

/**
 * Dedicated one-use provisioning scope for a registration that has already
 * passed the public email-code challenge. This is not a Global Super Admin
 * identity and cannot be used for general platform reads.
 *
 * The transaction-local GUC is installed before the registration row is
 * locked and revalidated. The row remains locked through provisioning so a
 * concurrent claim/reset cannot race with the organization creation.
 */
export function withVerifiedPublicOrganizationRegistrationTransaction<TResult>(
  principal: VerifiedPublicOrganizationRegistrationPrincipal,
  operation: (
    transaction: Prisma.TransactionClient,
    registration: VerifiedPublicOrganizationRegistration
  ) => Promise<TResult>,
  options: {
    timeoutMs?: number;
    maxWaitMs?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  } = {}
): Promise<TResult> {
  const registrationId = String(principal?.registrationId || '').trim();
  const verifiedAt = principal?.verifiedAt;
  const timeout = options.timeoutMs ?? 20_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!['true', '1'].includes(String(process.env.PUBLIC_ORG_REGISTRATION_ENABLED || '').toLowerCase()) ||
      !uuidPattern.test(registrationId) ||
      !(verifiedAt instanceof Date) || !Number.isFinite(verifiedAt.getTime()) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new PublicOrganizationRegistrationContextError();
  }

  return prisma.$transaction(async tx =>
    withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(tx),
      registrationId,
      TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistration,
      async contextualTx => {
        const locked = await contextualTx.$queryRawUnsafe<Array<{ id: string }>>(
          'SELECT "id" FROM "PublicOrganizationRegistration" WHERE "id" = $1 AND "verifiedAt" = $2 AND "expiresAt" > NOW() AND "attempts" <= 5 FOR SHARE',
          registrationId,
          verifiedAt
        );
        if (locked.length !== 1) throw new PublicOrganizationRegistrationContextError();

        const registration = await contextualTx.publicOrganizationRegistration.findFirst({
          where: {
            id: registrationId,
            verifiedAt,
            expiresAt: { gt: new Date() },
            attempts: { lte: 5 },
          },
          select: {
            id: true,
            organizationName: true,
            subdomain: true,
            type: true,
            adminName: true,
            adminEmail: true,
            academicYear: true,
            calendarMode: true,
            verifiedAt: true,
            expiresAt: true,
            attempts: true,
          },
        });
        if (!registration || !registration.verifiedAt ||
            registration.verifiedAt.getTime() !== verifiedAt.getTime() ||
            registration.expiresAt <= new Date() || registration.attempts > 5) {
          throw new PublicOrganizationRegistrationContextError();
        }
        return operation(contextualTx, registration as VerifiedPublicOrganizationRegistration);
      }
    ),
    {
      timeout,
      maxWait,
      isolationLevel: options.isolationLevel ?? Prisma.TransactionIsolationLevel.Serializable,
    }
  );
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

/** Validates and executes Global Admin principal operations in a locked global context. */
function assertGlobalAdminPrincipal(principal: GlobalAdminTransactionPrincipal) {
  const id = String(principal?.id || '').trim();
  const email = String(principal?.email || '').trim().toLowerCase();
  const sessionVersion = principal?.sessionVersion;
  if (!id || !email || !Number.isSafeInteger(sessionVersion) || sessionVersion < 1) {
    throw new GlobalAdminPrincipalContextError();
  }
  return { id, email, sessionVersion };
}

/** Revalidate a Global Admin principal inside an already-open transaction. */
export function withGlobalAdminContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  principal: GlobalAdminTransactionPrincipal,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const { id, email, sessionVersion } = assertGlobalAdminPrincipal(principal);

  return withTransactionLocalGlobalAdminContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    id,
    async tx => {
      if (id === 'bootstrap') {
        if (sessionVersion !== 1 ||
            !matchesConfiguredBootstrapEmail(email, process.env.SUPER_ADMIN_EMAIL) ||
            !isBootstrapAdminEnabled(process.env.BOOTSTRAP_SUPER_ADMIN_ENABLED) ||
            await lockAndCheckBootstrapAdminRevocation(tx, email)) {
          throw new GlobalAdminPrincipalContextError();
        }
      } else {
        // Lock the authenticating administrator row until the outer transaction
        // commits; revocation/version changes therefore serialize with this work.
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
 * Purpose-bound unauthenticated OTP transactions. Only the exact normalized
 * email is installed as context; operations must stay on that email's
 * GlobalSuperAdmin row, its verification token, and the two fixed OTP
 * AuthThrottle keys. This is not a privileged Global Admin session.
 */
/**
 * Read-only identity-registry capability for exact candidate Global Admin
 * email addresses. Callers receive only matching email values; account fields,
 * OTP state and control-plane writes are not part of this capability.
 */
export function withGlobalAdminIdentityRegistryContextTransaction<TResult>(
  emails: readonly unknown[],
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(callback, TENANT_TRANSACTION_OPTIONS);

  return withTransactionLocalGlobalAdminIdentityRegistryContext<Prisma.TransactionClient, TResult>(
    runTransaction,
    emails,
    operation
  );
}

export function withGlobalAdminOtpContextTransaction<TResult>(
  email: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number; isolationLevel?: Prisma.TransactionIsolationLevel } = {}
): Promise<TResult> {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const timeout = options.timeoutMs ?? TENANT_TRANSACTION_OPTIONS.timeout;
  const maxWait = options.maxWaitMs ?? TENANT_TRANSACTION_OPTIONS.maxWait;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254 ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error('A valid Global Admin OTP email and transaction timing are required.');
  }

  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(callback, {
    timeout,
    maxWait,
    ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {})
  });

  return withTransactionLocalGlobalAdminOtpContext(runTransaction, normalizedEmail, operation);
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
  const { id, email, sessionVersion } = assertGlobalAdminPrincipal(principal);
  const timeout = options.timeoutMs ?? TENANT_TRANSACTION_OPTIONS.timeout;
  const maxWait = options.maxWaitMs ?? TENANT_TRANSACTION_OPTIONS.maxWait;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error('A valid global administrator transaction timing is required.');
  }

  return prisma.$transaction(
    tx => withGlobalAdminContextInTransaction(tx, { id, email, sessionVersion }, operation),
    { timeout, maxWait, ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}) }
  );
}


export class GlobalMobileSessionContextError extends Error {
  constructor() {
    super('The global mobile session is no longer active or does not match its administrator.');
    this.name = 'GlobalMobileSessionContextError';
  }
}

export class GlobalMobileOrganizationContextError extends Error {
  constructor() {
    super('The requested organization is no longer available.');
    this.name = 'GlobalMobileOrganizationContextError';
  }
}

/**
 * Keeps the verified Global Super Admin, its exact mobile session, the
 * organization row lock and the organization transaction-local context in
 * one database transaction for cross-tenant mobile reads.
 *
 * requireGlobalMobileAdmin performs an initial opaque-token lookup. This
 * second transaction is authoritative: it rechecks and locks the Global
 * Mobile Session (including revocation, expiry and session version), while
 * withGlobalAdminContextTransaction locks/revalidates the GlobalSuperAdmin.
 * The organization is resolved and locked by its normalized subdomain, then
 * app.current_organization_id is installed on this same transaction client.
 *
 * This is context plumbing plus in-transaction identity validation; it is not
 * a substitute for the final table-by-table RLS policies and least-privilege
 * runtime grants. Every data read must use the transaction passed to callback.
 */
/**
 * Keeps the verified Global Super Admin and its exact Global Mobile session
 * locked through the full read operation. The selected session is rechecked
 * by ID, admin identity, normalized email, session generation, revocation and
 * database-side expiry inside the same global-admin transaction.
 */
export function withGlobalAdminMobileSessionContextTransaction<TResult>(
  principal: GlobalAdminTransactionPrincipal,
  mobileSessionId: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const sessionId = String(mobileSessionId || '').trim();
  if (!sessionId || sessionId.length > 128) {
    throw new GlobalMobileSessionContextError();
  }

  return withGlobalAdminContextTransaction(principal, async transaction => {
    const sessions = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "GlobalMobileSession"
      WHERE "id" = ${sessionId}
        AND "globalAdminId" = ${principal.id}
        AND LOWER("adminEmail") = ${principal.email.trim().toLowerCase()}
        AND "globalAdminVersion" = ${principal.sessionVersion}
        AND "revokedAt" IS NULL
        AND "expiresAt" > CURRENT_TIMESTAMP
      FOR SHARE
    `;
    if (sessions.length !== 1) throw new GlobalMobileSessionContextError();
    return operation(transaction);
  });
}

/**
 * Keeps the verified Global Super Admin, exact GlobalMobileSession and
 * selected organization row locked while organization context and the tenant
 * data reads use the same transaction client.
 */
export function withGlobalAdminMobileTenantContextTransaction<TResult>(
  principal: GlobalAdminTransactionPrincipal,
  mobileSessionId: string,
  normalizedSubdomain: string,
  operation: (transaction: Prisma.TransactionClient, organization: Organization) => Promise<TResult>
): Promise<TResult> {
  const subdomain = String(normalizedSubdomain || '').trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
    throw new GlobalMobileSessionContextError();
  }

  return withGlobalAdminMobileSessionContextTransaction(
    principal,
    mobileSessionId,
    async transaction => {
      const organizations = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Organization"
        WHERE "subdomain" = ${subdomain}
        FOR SHARE
      `;
      if (organizations.length !== 1) throw new GlobalMobileOrganizationContextError();

      const organizationId = organizations[0].id;
      return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(transaction),
        organizationId,
        TENANT_CONTEXT_SETTING_NAMES.organization,
        async contextualTransaction => {
          const organization = await contextualTransaction.organization.findUnique({
            where: { id: organizationId },
          });
          if (!organization || organization.subdomain !== subdomain) {
            throw new GlobalMobileOrganizationContextError();
          }
          return operation(contextualTransaction, organization);
        }
      );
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
    childOrganizationId: string;
  }
): Promise<void> {
  return setTransactionLocalOrganizationGroupProvisioningContext(transaction, input);
}