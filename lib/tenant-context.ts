import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext
} from './tenant-context-core';

const TENANT_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000
} as const;

/**
 * Installs app.current_organization_id inside one interactive Prisma transaction.
 * organizationId must come from a server-authenticated, verified tenant context.
 * All work must use the supplied tx client.
 *
 * This is not an isolation boundary until reviewed RLS policies are installed.
 * It is intentionally not wired into existing application flows yet.
 */
export function withOrganizationContextTransaction<TResult>(
  organizationId: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<TResult>
): Promise<TResult> {
  const runTransaction = <T>(
    callback: (transaction: Prisma.TransactionClient) => Promise<T>
  ) => prisma.$transaction(callback, TENANT_TRANSACTION_OPTIONS);

  return withTransactionLocalTenantContext(
    runTransaction,
    organizationId,
    TENANT_CONTEXT_SETTING_NAMES.organization,
    operation
  );
}
