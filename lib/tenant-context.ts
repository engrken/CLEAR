import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { hasTabAccess } from './roles';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext,
  withTransactionLocalDigitalReceiptQueueContext,
  withTransactionLocalAutomatedBackupOrganizationInventoryContext,
  withTransactionLocalGlobalAdminContext,
  setTransactionLocalOrganizationGroupProvisioningContext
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




export type PublicActiveOrganizationAccessCandidate = {
  id: string;
  subdomain: string;
  name: string;
  status: string;
};

/**
 * Read-only exact public slug bootstrap for the shared web/API permission guard.
 * Ordinary tenant users can resolve only an Active organization; inactive or
 * archived targets require the distinct verified Global Super Admin context.
 */
export async function findPublicActiveOrganizationAccessCandidate(
  slug: string
): Promise<PublicActiveOrganizationAccessCandidate | null> {
  const normalizedSlug = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalizedSlug)) return null;

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, PublicActiveOrganizationAccessCandidate | null>(
      async callback => callback(transaction),
      normalizedSlug,
      TENANT_CONTEXT_SETTING_NAMES.publicOrganizationAccessSlug,
      scopedTransaction => scopedTransaction.organization.findFirst({
        where: { subdomain: normalizedSlug, status: 'Active' },
        select: { id: true, subdomain: true, name: true, status: true }
      })
    );
  }, TENANT_TRANSACTION_OPTIONS);
}


const PUBLIC_MAINTENANCE_STATE_PURPOSE = 'public-maintenance-state';
const PUBLIC_MAINTENANCE_GLOBAL_ONLY_SCOPE = '__global__';

function normalizedPublicMaintenanceScope(tenantSlug: string | null | undefined) {
  const normalizedSlug = typeof tenantSlug === 'string' ? tenantSlug.trim().toLowerCase() : '';
  if (normalizedSlug && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(normalizedSlug)) {
    throw new Error('Invalid public maintenance tenant selector.');
  }
  return normalizedSlug || PUBLIC_MAINTENANCE_GLOBAL_ONLY_SCOPE;
}

/** Installs the exact public maintenance policy scope in an existing transaction. */
export function withPublicMaintenanceStateContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  tenantSlug: string | null | undefined,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const scope = normalizedPublicMaintenanceScope(tenantSlug);
  const runOnSameTransaction = <T>(callback: (tx: Prisma.TransactionClient) => Promise<T>) =>
    callback(transaction);

  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    runOnSameTransaction,
    PUBLIC_MAINTENANCE_STATE_PURPOSE,
    TENANT_CONTEXT_SETTING_NAMES.publicMaintenancePurpose,
    purposeTransaction => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      runOnSameTransaction,
      scope,
      TENANT_CONTEXT_SETTING_NAMES.publicMaintenanceTenantSlug,
      scopedTransaction => operation(scopedTransaction)
    )
  );
}

/**
 * Read-only public maintenance status is constrained to GLOBAL plus one
 * requested tenant slug. No tenant directory or maintenance-policy listing is
 * exposed; policy and notices are queried on this same scoped transaction.
 */
export function withPublicMaintenanceStateContextTransaction<TResult>(
  tenantSlug: string | null | undefined,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withPublicMaintenanceStateContextInTransaction(transaction, tenantSlug, operation);
  }, {
    ...TENANT_TRANSACTION_OPTIONS,
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}


const GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_PURPOSE = 'global-mobile-session-schema-probe';
const GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_ID = '__clear_diag_never_exists__';

/**
 * Read-only schema readiness probe for heavily gated deployment/preview
 * diagnostics. It can query only one fixed, impossible session ID and returns
 * no row data. Future RLS and column grants should permit only this exact
 * purpose + ID on GlobalMobileSession.id, never general session enumeration.
 */
export function probeGlobalMobileSessionSchema() {
  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, boolean>(
      async callback => callback(transaction),
      GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_PURPOSE,
      TENANT_CONTEXT_SETTING_NAMES.schemaProbePurpose,
      purposeTransaction => withTransactionLocalTenantContext<Prisma.TransactionClient, boolean>(
        async callback => callback(purposeTransaction),
        GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_ID,
        TENANT_CONTEXT_SETTING_NAMES.schemaProbeGlobalMobileSessionId,
        async scopedTransaction => {
          await scopedTransaction.globalMobileSession.findFirst({
            where: { id: GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_ID },
            select: { id: true },
          });
          return true;
        }
      )
    );
  }, TENANT_TRANSACTION_OPTIONS);
}


export function listPublicMobileOrganizationDirectory(excludeSubdomain?: string | null) {
  const excluded = typeof excludeSubdomain === 'string' ? excludeSubdomain.trim().toLowerCase() : '';
  if (excluded && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(excluded)) {
    throw new Error('Invalid public directory exclusion selector.');
  }

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, Array<{
      subdomain: string;
      name: string;
      type: string;
      logo: string | null;
      activeAy: string;
      activeTerm: string;
    }>>(
      async callback => callback(transaction),
      'mobile-public-directory',
      TENANT_CONTEXT_SETTING_NAMES.publicOrganizationDirectoryPurpose,
      scopedTransaction => scopedTransaction.organization.findMany({
        where: {
          status: 'Active',
          ...(excluded ? { subdomain: { not: excluded } } : {}),
        },
        select: {
          subdomain: true,
          name: true,
          type: true,
          logo: true,
          activeAy: true,
          activeTerm: true,
        },
        orderBy: { name: 'asc' },
      })
    );
  }, TENANT_TRANSACTION_OPTIONS);
}


export type PublicMobileOrganization = {
  id: string;
  subdomain: string;
  name: string;
  status: string;
  type: string;
  logo: string | null;
  activeAy: string;
  activeTerm: string;
};

/**
 * Public organization metadata is resolved only by one normalized slug. The
 * transaction is read-only and the callback shares it for additional public
 * mobile reads (e.g. current fee items or period-closed status).
 */
export async function withPublicMobileOrganizationContextTransaction<TResult>(
  slug: string,
  operation: (organization: PublicMobileOrganization, transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult | null> {
  const normalizedSlug = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedSlug)) return null;

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult | null>(
      async callback => callback(transaction),
      normalizedSlug,
      TENANT_CONTEXT_SETTING_NAMES.publicMobileOrganizationSlug,
      async scopedTransaction => {
        const organization = await scopedTransaction.organization.findFirst({
          where: { subdomain: normalizedSlug, status: 'Active' },
          select: {
            id: true,
            subdomain: true,
            name: true,
            status: true,
            type: true,
            logo: true,
            activeAy: true,
            activeTerm: true,
          },
        });
        if (!organization) return null;
        return operation(organization, scopedTransaction);
      }
    );
  }, TENANT_TRANSACTION_OPTIONS);
}

/** Read-only exact public slug lookup, returning only public mobile metadata. */
export async function findPublicMobileOrganizationBySlug(
  slug: string
): Promise<PublicMobileOrganization | null> {
  return withPublicMobileOrganizationContextTransaction(slug, async organization => organization);
}


export type PublicStudentClearancePurpose =
  | 'send'
  | 'send-cleanup'
  | 'verify'
  | 'failed-verify'
  | 'session-bootstrap'
  | 'session-read'
  | 'revoke'
  | 'throttle';

export type PublicStudentClearanceScope = {
  purpose: PublicStudentClearancePurpose;
  organizationId: string;
  studentId?: string;
  identityHash?: string;
};

function normalizePublicStudentClearanceScope(scope: PublicStudentClearanceScope) {
  const purpose = scope?.purpose;
  const organizationId = typeof scope?.organizationId === 'string' ? scope.organizationId.trim() : '';
  const studentId = typeof scope?.studentId === 'string' ? scope.studentId.trim() : '';
  const identityHash = typeof scope?.identityHash === 'string' ? scope.identityHash.trim().toLowerCase() : '';
  const purposes: PublicStudentClearancePurpose[] = [
    'send', 'send-cleanup', 'verify', 'failed-verify',
    'session-bootstrap', 'session-read', 'revoke', 'throttle'
  ];
  if (!purposes.includes(purpose) || !organizationId || organizationId.length > 255 ||
      (scope.studentId !== undefined && (!studentId || studentId.length > 255)) ||
      (scope.identityHash !== undefined && !/^[a-f0-9]{64}$/.test(identityHash))) {
    throw new Error('A valid public student clearance scope is required.');
  }
  return { purpose, organizationId, studentId, identityHash };
}

export function withPublicStudentClearanceContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  scope: PublicStudentClearanceScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = normalizePublicStudentClearanceScope(scope);
  const withIdentity = (current: Prisma.TransactionClient) =>
    scope.identityHash === undefined
      ? operation(current)
      : withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(current),
          normalized.identityHash,
          TENANT_CONTEXT_SETTING_NAMES.publicStudentClearanceIdentityHash,
          operation
        );
  const withStudent = (current: Prisma.TransactionClient) =>
    scope.studentId === undefined
      ? withIdentity(current)
      : withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(current),
          normalized.studentId,
          TENANT_CONTEXT_SETTING_NAMES.publicStudentClearanceStudentId,
          withIdentity
        );
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized.purpose,
    TENANT_CONTEXT_SETTING_NAMES.publicStudentClearancePurpose,
    async purposeTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(purposeTx),
      normalized.organizationId,
      TENANT_CONTEXT_SETTING_NAMES.publicStudentClearanceOrganizationId,
      withStudent
    )
  );
}

export function withPublicStudentClearanceContextTransaction<TResult>(
  scope: PublicStudentClearanceScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(
    transaction => withPublicStudentClearanceContextInTransaction(transaction, scope, operation),
    TENANT_TRANSACTION_OPTIONS
  );
}

export function withPublicStudentClearanceReadOnlyContextTransaction<TResult>(
  scope: PublicStudentClearanceScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withPublicStudentClearanceContextInTransaction(transaction, scope, operation);
  }, TENANT_TRANSACTION_OPTIONS);
}

function normalizePublicStudentClearanceTokenIdentifier(identifier: string) {
  const value = typeof identifier === 'string' ? identifier.trim() : '';
  if (!/^clear-student:(?:otp|session):[a-f0-9]{64}$/.test(value)) {
    throw new Error('A valid opaque student clearance token identifier is required.');
  }
  return value;
}

export function withPublicStudentClearanceTokenContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  identifier: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalizedIdentifier = normalizePublicStudentClearanceTokenIdentifier(identifier);
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalizedIdentifier,
    TENANT_CONTEXT_SETTING_NAMES.publicStudentClearanceTokenIdentifier,
    operation
  );
}

export function withPublicStudentClearanceThrottleContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalizedKey = typeof key === 'string' ? key.trim() : '';
  if (!/^clear-student:(?:send-source|send-account|verify-source|guess):[a-f0-9]{64}$/.test(normalizedKey)) {
    throw new Error('A valid opaque student clearance throttle key is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalizedKey,
    TENANT_CONTEXT_SETTING_NAMES.publicStudentClearanceThrottleKey,
    operation
  );
}

export function withPublicStudentClearanceThrottleContextTransaction<TResult>(
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(
    transaction => withPublicStudentClearanceThrottleContextInTransaction(transaction, key, operation),
    TENANT_TRANSACTION_OPTIONS
  );
}

/** Narrow read-only bearer-session lookup by the exact opaque identifier. */
export async function findPublicStudentClearanceSessionCandidate(
  organizationId: string,
  identifier: string
): Promise<{ token: string; expires: Date } | null> {
  const normalizedOrganizationId = typeof organizationId === 'string' ? organizationId.trim() : '';
  const normalizedIdentifier = normalizePublicStudentClearanceTokenIdentifier(identifier);
  if (!normalizedOrganizationId || normalizedOrganizationId.length > 255 ||
      !normalizedIdentifier.startsWith('clear-student:session:')) {
    throw new Error('A valid student clearance session bootstrap scope is required.');
  }
  return withPublicStudentClearanceReadOnlyContextTransaction(
    { purpose: 'session-bootstrap', organizationId: normalizedOrganizationId },
    transaction => withPublicStudentClearanceTokenContextInTransaction(
      transaction,
      normalizedIdentifier,
      scopedTransaction => scopedTransaction.verificationToken.findUnique({
        where: { identifier: normalizedIdentifier },
        select: { token: true, expires: true }
      })
    )
  );
}


export type PublicDepartmentOtpPurpose = 'issue' | 'verify' | 'demo-reviewer' | 'delivery-cleanup' | 'lock';

export type PublicDepartmentOtpScope = {
  purpose: PublicDepartmentOtpPurpose;
  organizationId: string;
  userId?: string;
  emailHash: string;
};

function normalizePublicDepartmentOtpScope(scope: PublicDepartmentOtpScope) {
  const purpose = scope?.purpose;
  const organizationId = typeof scope?.organizationId === 'string' ? scope.organizationId.trim() : '';
  const userId = typeof scope?.userId === 'string' ? scope.userId.trim() : '';
  const emailHash = typeof scope?.emailHash === 'string' ? scope.emailHash.trim().toLowerCase() : '';
  const purposes: PublicDepartmentOtpPurpose[] = ['issue', 'verify', 'demo-reviewer', 'delivery-cleanup', 'lock'];
  if (!purposes.includes(purpose) || !organizationId || organizationId.length > 255 ||
      (scope.userId !== undefined && (!userId || userId.length > 255)) ||
      !/^[a-f0-9]{64}$/.test(emailHash)) {
    throw new Error('A valid public department OTP scope is required.');
  }
  return { purpose, organizationId, userId, emailHash };
}

/** Installs the exact department, purpose, email digest and optional officer row selectors. */
export function withPublicDepartmentOtpContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  scope: PublicDepartmentOtpScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = normalizePublicDepartmentOtpScope(scope);
  const withUser = (current: Prisma.TransactionClient) =>
    scope.userId === undefined
      ? operation(current)
      : withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(current),
          normalized.userId,
          TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpUserId,
          operation
        );
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized.purpose,
    TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpPurpose,
    async purposeTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(purposeTx),
      normalized.organizationId,
      TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpOrganizationId,
      async orgTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(orgTx),
        normalized.emailHash,
        TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpEmailHash,
        withUser
      )
    )
  );
}

export function withPublicDepartmentOtpContextTransaction<TResult>(
  scope: PublicDepartmentOtpScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(
    transaction => withPublicDepartmentOtpContextInTransaction(transaction, scope, operation),
    TENANT_TRANSACTION_OPTIONS
  );
}

/** Exact HMAC-keyed throttle row access for the department OTP state machine. */
export function withPublicDepartmentOtpThrottleContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalizedKey = typeof key === 'string' ? key.trim() : '';
  if (!/^dept-otp-(?:lock|send):[A-Za-z0-9_-]{1,255}$/.test(normalizedKey)) {
    throw new Error('A valid opaque department OTP throttle key is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalizedKey,
    TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpThrottleKey,
    operation
  );
}

export function withPublicDepartmentOtpThrottleContextTransaction<TResult>(
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(
    transaction => withPublicDepartmentOtpThrottleContextInTransaction(transaction, key, operation),
    TENANT_TRANSACTION_OPTIONS
  );
}

export type PublicDepartmentOtpUserCandidate = {
  organization: PublicMobileOrganization;
  userId: string | null;
};

/** Read-only exact department slug + keyed email candidate lookup for OTP flows. */
export async function findPublicDepartmentOtpUserCandidate(
  departmentSlug: string,
  email: string,
  emailHash: string
): Promise<PublicDepartmentOtpUserCandidate | null> {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const normalizedEmailHash = typeof emailHash === 'string' ? emailHash.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      !/^[a-f0-9]{64}$/.test(normalizedEmailHash)) {
    throw new Error('A valid department OTP candidate scope is required.');
  }
  return withPublicMobileOrganizationContextTransaction(departmentSlug, async (organization, transaction) =>
    withTransactionLocalTenantContext<Prisma.TransactionClient, PublicDepartmentOtpUserCandidate>(
      async callback => callback(transaction),
      normalizedEmailHash,
      TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpEmailHash,
      async scopedTransaction => {
        const candidate = await scopedTransaction.tenantUser.findFirst({
          where: {
            organizationId: organization.id,
            email: { equals: normalizedEmail, mode: 'insensitive' },
            status: 'Active',
          },
          select: { id: true },
        });
        return { organization, userId: candidate?.id ?? null };
      }
    )
  );
}

export type PublicMobileSessionCandidate = {
  id: string;
  organizationId: string;
  tenantUserId: string;
  expiresAt: Date;
  revokedAt: Date | null;
};

/**
 * Read-only exact bearer-token bootstrap for an officer mobile session.
 * Only the SHA-256 token digest is accepted; the raw bearer token is never
 * placed in a GUC or returned. Membership, organization and tab grants must
 * be revalidated under the organization transaction before use.
 */
export async function findPublicMobileSessionCandidate(
  tokenHash: string
): Promise<PublicMobileSessionCandidate | null> {
  const normalizedHash = typeof tokenHash === 'string' ? tokenHash.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(normalizedHash)) {
    throw new Error('A valid officer mobile session token digest is required.');
  }

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, PublicMobileSessionCandidate | null>(
      async callback => callback(transaction),
      normalizedHash,
      TENANT_CONTEXT_SETTING_NAMES.publicMobileSessionTokenHash,
      scopedTransaction => scopedTransaction.mobileSession.findUnique({
        where: { tokenHash: normalizedHash },
        select: {
          id: true,
          organizationId: true,
          tenantUserId: true,
          expiresAt: true,
          revokedAt: true,
        },
      })
    );
  }, TENANT_TRANSACTION_OPTIONS);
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

/**
 * Lists only the minimal organization metadata needed by the authenticated
 * scheduled backup job. The transaction is read-only and carries a distinct
 * worker scope; it cannot be reused for backup contents or any write.
 */
export function listAutomatedBackupOrganizationCandidates() {
  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalAutomatedBackupOrganizationInventoryContext(
      async callback => callback(transaction),
      scopedTransaction => scopedTransaction.organization.findMany({
        select: { id: true, subdomain: true },
        orderBy: { id: 'asc' },
      })
    );
  }, TENANT_TRANSACTION_OPTIONS);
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

export type PublicRemittancePurpose = 'submit' | 'rate-limit';

/**
 * Bind a public remittance action to one organization and a fixed purpose.
 * This is not authentication. Public callers may submit only through the
 * Active-organization lookup followed by the public financial submission
 * flow; database policy and limited runtime grants remain mandatory.
 */
export function withPublicRemittanceContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  organizationIdInput: string,
  purpose: PublicRemittancePurpose,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
): Promise<TResult> {
  const organizationId = String(organizationIdInput || '').trim();
  if (!organizationId || organizationId.length > 255 ||
      !['submit', 'rate-limit'].includes(purpose)) {
    throw new Error('A valid public remittance organization and purpose are required.');
  }

  const runOnSameTransaction = <T>(callback: (tx: Prisma.TransactionClient) => Promise<T>) =>
    callback(transaction);
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    runOnSameTransaction,
    purpose,
    TENANT_CONTEXT_SETTING_NAMES.publicRemittancePurpose,
    purposeTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      runOnSameTransaction,
      organizationId,
      TENANT_CONTEXT_SETTING_NAMES.publicRemittanceOrganizationId,
      scopedTx => operation(scopedTx)
    )
  );
}

/**
 * The public payment-proof rate limit may mutate exactly one HMAC/IP-derived
 * AuthThrottle key under one organization. The caller computes this key from
 * a trusted ingress IP and the server-resolved organization ID.
 */
export function withPublicRemittanceThrottleContextTransaction<TResult>(
  organizationId: string,
  throttleKey: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number } = {},
): Promise<TResult> {
  const key = String(throttleKey || '').trim();
  const timeout = options.timeoutMs ?? 10_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  if (!/^public_remit_[A-Za-z0-9_-]{1,128}_[a-f0-9]{32}$/.test(key) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 30_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error('A valid public remittance throttle key is required.');
  }

  return prisma.$transaction(async tx =>
    withPublicRemittanceContextInTransaction(tx, organizationId, 'rate-limit', scopedTx =>
      withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(scopedTx),
        key,
        TENANT_CONTEXT_SETTING_NAMES.publicRemittanceThrottleKey,
        keyTx => operation(keyTx)
      )
    ), {
      timeout,
      maxWait,
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}


export type PublicOrganizationRegistrationRequestPrincipal = {
  adminEmail: string;
  subdomain: string;
};

export type PublicOrganizationRegistrationIdPurpose = 'verify' | 'provision-reset';

const PUBLIC_REGISTRATION_PURPOSES = Object.freeze({
  request: 'request',
  verify: 'verify',
  provision: 'provision',
  provisionReset: 'provision-reset',
} as const);

function withPublicOrganizationRegistrationPurpose<TResult>(
  transaction: Prisma.TransactionClient,
  purpose: typeof PUBLIC_REGISTRATION_PURPOSES[keyof typeof PUBLIC_REGISTRATION_PURPOSES],
  operation: (scopedTransaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    purpose,
    TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationPurpose,
    operation
  );
}

/**
 * Context for a public OTP request. It binds both submitted identifiers so
 * future RLS can restrict the one registration row by normalized admin email
 * and any Organization duplicate-slug lookup by the exact subdomain.
 * Callers must still validate inputs and enforce rate limits in the callback.
 */
export function withPublicOrganizationRegistrationRequestContextTransaction<TResult>(
  principal: PublicOrganizationRegistrationRequestPrincipal,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: {
    timeoutMs?: number;
    maxWaitMs?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  } = {}
): Promise<TResult> {
  const adminEmail = String(principal?.adminEmail || '').trim().toLowerCase();
  const subdomain = String(principal?.subdomain || '').trim().toLowerCase();
  const timeout = options.timeoutMs ?? 20_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  if (!['true', '1'].includes(String(process.env.PUBLIC_ORG_REGISTRATION_ENABLED || '').toLowerCase()) ||
      !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(adminEmail) || adminEmail.length > 254 ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new PublicOrganizationRegistrationContextError();
  }

  return prisma.$transaction(async tx =>
    withPublicOrganizationRegistrationPurpose(tx, PUBLIC_REGISTRATION_PURPOSES.request, purposeTx =>
      withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(purposeTx),
        adminEmail,
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationEmail,
        emailTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(emailTx),
          subdomain,
          TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationSubdomain,
          operation
        )
      )
    ), {
      timeout,
      maxWait,
      isolationLevel: options.isolationLevel ?? Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}

/**
 * Exact one-registration context for OTP verification and claim rollback.
 * The purpose and UUID are both transaction-local; there is no directory read.
 */
export function withPublicOrganizationRegistrationIdContextTransaction<TResult>(
  registrationIdInput: string,
  purpose: PublicOrganizationRegistrationIdPurpose,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: {
    timeoutMs?: number;
    maxWaitMs?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  } = {}
): Promise<TResult> {
  const registrationId = String(registrationIdInput || '').trim();
  const timeout = options.timeoutMs ?? 20_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!['true', '1'].includes(String(process.env.PUBLIC_ORG_REGISTRATION_ENABLED || '').toLowerCase()) ||
      !uuidPattern.test(registrationId) ||
      !['verify', 'provision-reset'].includes(purpose) ||
      !Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000 ||
      !Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new PublicOrganizationRegistrationContextError();
  }

  return prisma.$transaction(async tx =>
    withPublicOrganizationRegistrationPurpose(tx, purpose, purposeTx =>
      withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(purposeTx),
        registrationId,
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistration,
        operation
      )
    ), {
      timeout,
      maxWait,
      isolationLevel: options.isolationLevel ?? Prisma.TransactionIsolationLevel.Serializable,
    }
  );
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
    withPublicOrganizationRegistrationPurpose(tx, PUBLIC_REGISTRATION_PURPOSES.provision, purposeTx =>
      withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(purposeTx),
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
        return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(contextualTx),
          registration.adminEmail.trim().toLowerCase(),
          TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationEmail,
          emailTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
            async callback => callback(emailTx),
            registration.subdomain.trim().toLowerCase(),
            TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationSubdomain,
            subdomainTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
              async callback => callback(subdomainTx),
              registration.adminEmail.trim().toLowerCase(),
              TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmail,
              scopedTx => operation(scopedTx, registration as VerifiedPublicOrganizationRegistration)
            )
          )
        );
        }
      )
    ),
    {
      timeout,
      maxWait,
      isolationLevel: options.isolationLevel ?? Prisma.TransactionIsolationLevel.Serializable,
    }
  );
}


export type PublicGlobalMobileSessionCandidate = {
  id: string;
  adminEmail: string;
  globalAdminId: string;
  globalAdminVersion: number;
  expiresAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
};

/**
 * Read-only exact bearer-token bootstrap for Global Super Admin mobile auth.
 * The token itself is never returned or persisted here; only its SHA-256 digest
 * selects the candidate. All authorization and later session mutations must
 * be repeated inside withGlobalAdminContextTransaction.
 */
export async function findPublicGlobalMobileSessionCandidate(
  tokenHash: string
): Promise<PublicGlobalMobileSessionCandidate | null> {
  const normalizedHash = typeof tokenHash === 'string' ? tokenHash.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(normalizedHash)) {
    throw new Error('A valid global mobile session token digest is required.');
  }

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, PublicGlobalMobileSessionCandidate | null>(
      async callback => callback(transaction),
      normalizedHash,
      TENANT_CONTEXT_SETTING_NAMES.publicGlobalMobileSessionTokenHash,
      scopedTransaction => scopedTransaction.globalMobileSession.findUnique({
        where: { tokenHash: normalizedHash },
        select: {
          id: true,
          adminEmail: true,
          globalAdminId: true,
          globalAdminVersion: true,
          expiresAt: true,
          lastUsedAt: true,
          revokedAt: true,
        },
      })
    );
  }, TENANT_TRANSACTION_OPTIONS);
}


export type PublicGlobalAdminOtpPurpose =
  | 'issue'
  | 'verify'
  | 'token-bootstrap'
  | 'delivery-cleanup';

export type PublicGlobalAdminOtpScope = {
  purpose: PublicGlobalAdminOtpPurpose;
  email: string;
  emailHash: string;
  adminId: string;
};

function normalizePublicGlobalAdminOtpScope(scope: PublicGlobalAdminOtpScope) {
  const purpose = scope?.purpose;
  const email = typeof scope?.email === 'string' ? scope.email.trim().toLowerCase() : '';
  const emailHash = typeof scope?.emailHash === 'string' ? scope.emailHash.trim().toLowerCase() : '';
  const adminId = typeof scope?.adminId === 'string' ? scope.adminId.trim() : '';
  const purposes: PublicGlobalAdminOtpPurpose[] = [
    'issue', 'verify', 'token-bootstrap', 'delivery-cleanup'
  ];
  if (!purposes.includes(purpose) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 || !/^[a-f0-9]{64}$/.test(emailHash) ||
      !/^[A-Za-z0-9_-]{1,255}$/.test(adminId)) {
    throw new Error('A valid public Global Super Admin OTP scope is required.');
  }
  return { purpose, email, emailHash, adminId };
}

/** Adds exact purpose, email, digest and one-admin selectors to an existing transaction. */
export function withPublicGlobalAdminOtpContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  scope: PublicGlobalAdminOtpScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = normalizePublicGlobalAdminOtpScope(scope);
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized.purpose,
    TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminOtpPurpose,
    purposeTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(purposeTx),
      normalized.email,
      TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminOtpEmail,
      emailTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(emailTx),
        normalized.emailHash,
        TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminOtpEmailHash,
        digestTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(digestTx),
          normalized.adminId,
          TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminOtpAdminId,
          operation
        )
      )
    )
  );
}

export function withPublicGlobalAdminOtpContextTransaction<TResult>(
  scope: PublicGlobalAdminOtpScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  return prisma.$transaction(
    transaction => withPublicGlobalAdminOtpContextInTransaction(transaction, scope, operation),
    TENANT_TRANSACTION_OPTIONS
  );
}

/** Exact opaque VerificationToken identifier for the Global Super Admin OTP. */
export function withPublicGlobalAdminOtpTokenContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  identifier: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalizedIdentifier = typeof identifier === 'string' ? identifier.trim() : '';
  if (!/^clear-global-admin:otp:[a-f0-9]{64}$/.test(normalizedIdentifier)) {
    throw new Error('A valid opaque Global Super Admin OTP token identifier is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalizedIdentifier,
    TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminOtpTokenIdentifier,
    operation
  );
}

/** Exact HMAC-keyed guess/send AuthThrottle row access for the Global Super Admin OTP. */
export function withPublicGlobalAdminOtpThrottleContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalizedKey = typeof key === 'string' ? key.trim() : '';
  if (!/^clear-global-admin:(?:guess|send):[a-f0-9]{64}$/.test(normalizedKey)) {
    throw new Error('A valid opaque Global Super Admin OTP throttle key is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalizedKey,
    TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminOtpThrottleKey,
    operation
  );
}

/** Read-only exact opaque-token bootstrap. The candidate is re-read before consume. */
export async function findPublicGlobalAdminOtpTokenCandidate(input: {
  email: string;
  emailHash: string;
  adminId: string;
  identifier: string;
}): Promise<{ token: string; expires: Date } | null> {
  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withPublicGlobalAdminOtpContextInTransaction(
      transaction,
      {
        purpose: 'token-bootstrap',
        email: input.email,
        emailHash: input.emailHash,
        adminId: input.adminId
      },
      scopedTransaction => withPublicGlobalAdminOtpTokenContextInTransaction(
        scopedTransaction,
        input.identifier,
        tokenTransaction => tokenTransaction.verificationToken.findUnique({
          where: { identifier: input.identifier },
          select: { token: true, expires: true }
        })
      )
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
 * Runs a Global Super Admin cross-tenant read or write with both the verified
 * global principal and one exact target organization installed in the SAME
 * PostgreSQL transaction. Do not use this for ordinary tenant users; their
 * separate organization-principal helper must continue to validate membership.
 */
export function withGlobalAdminOrganizationContextTransaction<TResult>(
  principal: GlobalAdminTransactionPrincipal,
  organizationId: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: { timeoutMs?: number; maxWaitMs?: number; isolationLevel?: Prisma.TransactionIsolationLevel } = {}
): Promise<TResult> {
  const normalizedOrganizationId = typeof organizationId === 'string' ? organizationId.trim() : '';
  if (!normalizedOrganizationId || normalizedOrganizationId.length > 255) {
    throw new Error('A valid target organization is required for global administrator access.');
  }
  return withGlobalAdminContextTransaction(
    principal,
    transaction => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(transaction),
      normalizedOrganizationId,
      TENANT_CONTEXT_SETTING_NAMES.organization,
      operation
    ),
    options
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

/** Exact ticket-hash bootstrap capability for a public mobile-web handoff. */
export type PublicMobileWebHandoffCandidate = {
  id: string;
  ticketHash: string;
  principalType: string;
  principalId: string;
  organizationId: string | null;
  mobileSessionId: string;
  destination: string;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
  globalMobileSession: {
    id: string;
    adminEmail: string;
    globalAdminId: string;
    globalAdminVersion: number;
    expiresAt: Date;
    revokedAt: Date | null;
  } | null;
};

export function withPublicMobileWebHandoffTicketContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  ticketHash: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalizedHash = typeof ticketHash === 'string' ? ticketHash.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(normalizedHash)) {
    throw new Error('A valid mobile web handoff ticket digest is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalizedHash,
    TENANT_CONTEXT_SETTING_NAMES.publicMobileWebHandoffTicketHash,
    operation
  );
}

/**
 * Read-only exact-ticket bootstrap. It exposes only the matching handoff row
 * and, for a global handoff, its linked mobile session. Redemption must then
 * revalidate and consume the ticket inside the corresponding organization or
 * Global Super Admin transaction.
 */
export async function findPublicMobileWebHandoffCandidate(
  ticketHash: string
): Promise<PublicMobileWebHandoffCandidate | null> {
  const normalizedHash = typeof ticketHash === 'string' ? ticketHash.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(normalizedHash)) {
    throw new Error('A valid mobile web handoff ticket digest is required.');
  }

  return prisma.$transaction(async transaction => {
    await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withPublicMobileWebHandoffTicketContextInTransaction(
      transaction,
      normalizedHash,
      async scopedTransaction => {
        const handoff = await scopedTransaction.mobileWebHandoff.findUnique({
          where: { ticketHash: normalizedHash },
          select: {
            id: true,
            ticketHash: true,
            principalType: true,
            principalId: true,
            organizationId: true,
            mobileSessionId: true,
            destination: true,
            expiresAt: true,
            consumedAt: true,
            revokedAt: true,
          },
        });
        if (!handoff) return null;

        let globalMobileSession: PublicMobileWebHandoffCandidate['globalMobileSession'] = null;
        if (handoff.principalType === 'global' && handoff.organizationId === null) {
          globalMobileSession = await scopedTransaction.globalMobileSession.findUnique({
            where: { id: handoff.mobileSessionId },
            select: {
              id: true,
              adminEmail: true,
              globalAdminId: true,
              globalAdminVersion: true,
              expiresAt: true,
              revokedAt: true,
            },
          });
        }

        return { ...handoff, globalMobileSession };
      }
    );
  }, TENANT_TRANSACTION_OPTIONS);
}
