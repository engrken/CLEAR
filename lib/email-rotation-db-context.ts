import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext
} from '@/lib/tenant-context-core';

export type EmailRotationActor = 'officer' | 'student';
export type EmailRotationPurpose =
  | 'identity-check'
  | 'send'
  | 'verify'
  | 'request-new'
  | 'confirm'
  | 'cleanup'
  | 'throttle';

export type EmailRotationDatabaseScope = {
  actor: EmailRotationActor;
  orgId: string;
  accountId: string;
  currentEmail: string;
  sessionKey: string;
  targetEmail?: string;
};

const TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000
} as const;

function normalizeScope(scope: EmailRotationDatabaseScope, purpose: EmailRotationPurpose) {
  const actor = scope?.actor;
  const orgId = typeof scope?.orgId === 'string' ? scope.orgId.trim() : '';
  const accountId = typeof scope?.accountId === 'string' ? scope.accountId.trim() : '';
  const currentEmail = typeof scope?.currentEmail === 'string' ? scope.currentEmail.trim().toLowerCase() : '';
  const targetEmail = typeof scope?.targetEmail === 'string' && scope.targetEmail.trim()
    ? scope.targetEmail.trim().toLowerCase()
    : currentEmail;
  const sessionKey = typeof scope?.sessionKey === 'string' ? scope.sessionKey.trim() : '';
  const purposes: EmailRotationPurpose[] = [
    'identity-check', 'send', 'verify', 'request-new', 'confirm', 'cleanup', 'throttle'
  ];
  const validEmail = (value: string) =>
    value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (!purposes.includes(purpose) || (actor !== 'officer' && actor !== 'student') ||
      !orgId || orgId.length > 255 || !accountId || accountId.length > 255 ||
      !validEmail(currentEmail) || !validEmail(targetEmail) ||
      !sessionKey || sessionKey.length > 255) {
    throw new Error('A valid tenant email-rotation transaction scope is required.');
  }
  return { actor, orgId, accountId, currentEmail, targetEmail, sessionKey, purpose };
}

/** Installs organization, actor, account, email and session selectors on an existing transaction. */
export function withEmailRotationContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  scope: EmailRotationDatabaseScope,
  purpose: EmailRotationPurpose,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = normalizeScope(scope, purpose);
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized.orgId,
    TENANT_CONTEXT_SETTING_NAMES.organization,
    orgTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
      async callback => callback(orgTx),
      normalized.purpose,
      TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationPurpose,
      purposeTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
        async callback => callback(purposeTx),
        normalized.actor,
        TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationActor,
        actorTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
          async callback => callback(actorTx),
          normalized.orgId,
          TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationOrganizationId,
          tenantTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
            async callback => callback(tenantTx),
            normalized.accountId,
            TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationAccountId,
            accountTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
              async callback => callback(accountTx),
              normalized.currentEmail,
              TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationCurrentEmail,
              currentEmailTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
                async callback => callback(currentEmailTx),
                normalized.targetEmail,
                TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationTargetEmail,
                targetEmailTx => withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
                  async callback => callback(targetEmailTx),
                  normalized.sessionKey,
                  TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationSessionKey,
                  operation
                )
              )
            )
          )
        )
      )
    )
  );
}

export function withEmailRotationContextTransaction<TResult>(
  scope: EmailRotationDatabaseScope,
  purpose: EmailRotationPurpose,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>,
  options: {
    readOnly?: boolean;
    isolationLevel?: Prisma.TransactionIsolationLevel;
    timeoutMs?: number;
  } = {}
): Promise<TResult> {
  const timeout = options.timeoutMs ?? TRANSACTION_OPTIONS.timeout;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000) {
    throw new Error('Invalid email-rotation transaction timeout.');
  }
  return prisma.$transaction(async transaction => {
    if (options.readOnly) {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    }
    return withEmailRotationContextInTransaction(transaction, scope, purpose, operation);
  }, {
    ...TRANSACTION_OPTIONS,
    timeout,
    ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {})
  });
}

/** Exact OTP, verified-marker or student-clearance-session row. */
export function withEmailRotationTokenContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  identifier: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = typeof identifier === 'string' ? identifier.trim() : '';
  if (!/^clear-email-rotation:(?:otp|verified):[a-f0-9]{64}$/.test(normalized) &&
      !/^clear-student:session:[a-f0-9]{64}$/.test(normalized)) {
    throw new Error('A valid opaque email-rotation token identifier is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized,
    TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationTokenIdentifier,
    operation
  );
}

/** Exact HMAC-derived source/account throttle record. */
export function withEmailRotationThrottleContextInTransaction<TResult>(
  transaction: Prisma.TransactionClient,
  key: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const normalized = typeof key === 'string' ? key.trim() : '';
  if (!/^clear-email-rotation:(?:source|verify|send:(?:current|new)|guess:(?:current|new)):[a-f0-9]{64}$/.test(normalized)) {
    throw new Error('A valid opaque email-rotation throttle key is required.');
  }
  return withTransactionLocalTenantContext<Prisma.TransactionClient, TResult>(
    async callback => callback(transaction),
    normalized,
    TENANT_CONTEXT_SETTING_NAMES.publicEmailRotationThrottleKey,
    operation
  );
}
