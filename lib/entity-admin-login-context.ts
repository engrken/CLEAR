import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext
} from '@/lib/tenant-context-core';

export type PublicEntityAdminPurpose =
  | 'candidate'
  | 'issue'
  | 'verify'
  | 'cleanup'
  | 'token-bootstrap';

export type PublicEntityAdminScope = {
  purpose: PublicEntityAdminPurpose;
  email: string;
  organizationId?: string;
  accountId?: string;
};

const TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000
} as const;

function normalizeScope(scope: PublicEntityAdminScope) {
  const purpose = scope?.purpose;
  const email = typeof scope?.email === 'string' ? scope.email.trim().toLowerCase() : '';
  const organizationId = typeof scope?.organizationId === 'string' ? scope.organizationId.trim() : '';
  const accountId = typeof scope?.accountId === 'string' ? scope.accountId.trim() : '';
  const purposes: PublicEntityAdminPurpose[] = [
    'candidate', 'issue', 'verify', 'cleanup', 'token-bootstrap'
  ];
  if (!purposes.includes(purpose) || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (scope.organizationId !== undefined && (!organizationId || organizationId.length > 255)) ||
      (scope.accountId !== undefined && (!accountId || accountId.length > 255)) ||
      (scope.organizationId !== undefined && scope.accountId === undefined) ||
      (scope.accountId !== undefined && scope.organizationId === undefined)) {
    throw new Error('A valid public Entity Admin login scope is required.');
  }
  return { purpose, email, organizationId, accountId };
}

export function withPublicEntityAdminContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  scope: PublicEntityAdminScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = normalizeScope(scope);
  const withAccount = (current: Prisma.TransactionClient) =>
    normalized.accountId
      ? withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(current),
        normalized.accountId,
        TENANT_CONTEXT_SETTING_NAMES.publicEntityAdminAccountId,
        operation
      )
      : operation(current);
  const withOrganization = (current: Prisma.TransactionClient) =>
    normalized.organizationId
      ? withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(current),
        normalized.organizationId,
        TENANT_CONTEXT_SETTING_NAMES.publicEntityAdminOrganizationId,
        withAccount
      )
      : withAccount(current);

  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized.purpose,
    TENANT_CONTEXT_SETTING_NAMES.publicEntityAdminPurpose,
    purposeTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(purposeTx),
      normalized.email,
      TENANT_CONTEXT_SETTING_NAMES.publicEntityAdminEmail,
      withOrganization
    )
  );
}

export function withPublicEntityAdminContextTransaction<TResult>(
  scope: PublicEntityAdminScope,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: {
    readOnly?: boolean;
    isolationLevel?: Prisma.TransactionIsolationLevel;
    timeoutMs?: number;
  } = {}
): Promise<TResult> {
  const timeout = options.timeoutMs ?? TRANSACTION_OPTIONS.timeout;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000) {
    throw new Error('Invalid public Entity Admin transaction timeout.');
  }
  return prisma.$transaction(async transaction => {
    if (options.readOnly) await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withPublicEntityAdminContextInTransaction(transaction, scope, operation);
  }, {
    ...TRANSACTION_OPTIONS,
    timeout,
    ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {})
  });
}

export function withPublicEntityAdminTokenContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  identifier: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = typeof identifier === 'string' ? identifier.trim() : '';
  if (!/^clear-entity-admin:otp:[a-f0-9]{64}$/.test(normalized)) {
    throw new Error('A valid opaque Entity Admin OTP identifier is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized,
    TENANT_CONTEXT_SETTING_NAMES.publicEntityAdminTokenIdentifier,
    operation
  );
}

export function withPublicEntityAdminThrottleContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = typeof key === 'string' ? key.trim() : '';
  if (!/^clear-entity-admin:(?:send|guess):[a-f0-9]{64}$/.test(normalized)) {
    throw new Error('A valid opaque Entity Admin OTP throttle key is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized,
    TENANT_CONTEXT_SETTING_NAMES.publicEntityAdminThrottleKey,
    operation
  );
}

export type PublicEntityAdminCandidate = {
  id: string;
  organizationId: string;
  role: string;
  organization: {
    id: string;
    name: string;
    status: string;
    schoolGroup: string | null;
    createdAt: Date;
  };
};

/** Read-only discovery by one exact email, returning only login-eligible account fields. */
export async function findPublicEntityAdminCandidates(
  email: string
): Promise<PublicEntityAdminCandidate[]> {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('A valid Entity Admin login email is required.');
  }
  return withPublicEntityAdminContextTransaction(
    { purpose: 'candidate', email: normalizedEmail },
    transaction => transaction.tenantUser.findMany({
      where: {
        email: { equals: normalizedEmail, mode: 'insensitive' },
        status: 'Active'
      },
      select: {
        id: true,
        organizationId: true,
        role: true,
        organization: {
          select: {
            id: true,
            name: true,
            status: true,
            schoolGroup: true,
            createdAt: true
          }
        }
      }
    }),
    { readOnly: true }
  );
}

/** Read-only exact OTP token candidate; verification re-reads it before consume. */
export async function findPublicEntityAdminOtpTokenCandidate(
  email: string,
  identifier: string
): Promise<{ token: string; expires: Date } | null> {
  return withPublicEntityAdminContextTransaction(
    { purpose: 'token-bootstrap', email },
    transaction => withPublicEntityAdminTokenContextInTransaction(
      transaction,
      identifier,
      scoped => scoped.verificationToken.findUnique({
        where: { identifier },
        select: { token: true, expires: true }
      })
    ),
    { readOnly: true }
  );
}
