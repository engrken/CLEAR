export const TENANT_CONTEXT_SETTING_NAMES = Object.freeze({
  school: "app.current_school_id",
  organization: "app.current_organization_id",
  organizationGroup: "app.current_organization_group",
  organizationGroupParent: "app.current_organization_group_parent_id",
  organizationGroupChild: "app.current_organization_group_child_id",
  organizationGroupWriteIntent: "app.current_organization_group_write_intent"
} as const);

export type TenantContextSettingName =
  typeof TENANT_CONTEXT_SETTING_NAMES[keyof typeof TENANT_CONTEXT_SETTING_NAMES];

export type TenantContextTransaction = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
};

export type TenantContextTransactionRunner<Tx extends TenantContextTransaction> =
  <TResult>(work: (transaction: Tx) => Promise<TResult>) => Promise<TResult>;

/**
 * Installs tenant context only for the lifetime of the current interactive
 * transaction. Every protected query must use the transaction client passed
 * to the callback; using the root Prisma client escapes this context.
 *
 * This is plumbing for future RLS policies, not an application query filter
 * and not an isolation boundary until policies are installed.
 */
export async function withTransactionLocalTenantContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  tenantId: string,
  settingName: TenantContextSettingName,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  const normalizedTenantId = typeof tenantId === "string" ? tenantId.trim() : "";

  if (!normalizedTenantId) {
    throw new Error("A non-empty tenant identifier is required.");
  }

  if (normalizedTenantId.length > 255) {
    throw new Error("Tenant identifier exceeds the supported length.");
  }

  if (!Object.values(TENANT_CONTEXT_SETTING_NAMES).includes(settingName)) {
    throw new Error("Unsupported transaction-local tenant context setting.");
  }

  return runTransaction(async transaction => {
    // Both arguments are bound values; no caller-controlled SQL is interpolated.
    const configuredRows = await transaction.$queryRawUnsafe<Array<{ tenant_id: string }>>(
      "SELECT set_config($1, $2, true) AS tenant_id",
      settingName,
      normalizedTenantId
    );

    if (configuredRows[0]?.tenant_id !== normalizedTenantId) {
      throw new Error("PostgreSQL did not confirm the transaction-local tenant context.");
    }

    const verificationRows = await transaction.$queryRawUnsafe<Array<{ tenant_id: string | null }>>(
      "SELECT current_setting($1, true) AS tenant_id",
      settingName
    );

    if (verificationRows[0]?.tenant_id !== normalizedTenantId) {
      throw new Error("PostgreSQL did not retain tenant context in the active transaction.");
    }

    return operation(transaction);
  });
}


/**
 * One narrowly scoped control-plane capability for scheduled digital-receipt
 * queue discovery. The callback may read only queue metadata from
 * DigitalReceiptDelivery (id, organizationId, status, nextAttemptAt, attempts).
 * It must not read recipient addresses, message bodies, preferences, payments,
 * students, or any other tenant table. Each candidate is then processed in a
 * separate organization-context transaction.
 *
 * A future RLS migration must add a matching policy ONLY to the queue metadata
 * scan, backed by a runtime DB role whose column grants are restricted to
 * those queue fields. This helper itself is context plumbing, not a substitute
 * for that database policy or privilege review.
 */
export async function withTransactionLocalDigitalReceiptQueueContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  const settingName = "app.current_worker_scope";
  const workerScope = "digital-receipt-delivery-queue";

  return runTransaction(async transaction => {
    const configuredRows = await transaction.$queryRawUnsafe<Array<{ worker_scope: string }>>(
      "SELECT set_config($1, $2, true) AS worker_scope",
      settingName,
      workerScope
    );
    if (configuredRows[0]?.worker_scope !== workerScope) {
      throw new Error("PostgreSQL did not confirm the digital-receipt queue worker scope.");
    }

    const verificationRows = await transaction.$queryRawUnsafe<Array<{ worker_scope: string | null }>>(
      "SELECT current_setting($1, true) AS worker_scope",
      settingName
    );
    if (verificationRows[0]?.worker_scope !== workerScope) {
      throw new Error("PostgreSQL did not retain the digital-receipt queue worker scope.");
    }

    return operation(transaction);
  });
}


/**
 * Global Super Admin control-plane context. This is distinct from tenant and
 * worker contexts: it identifies one verified global principal but does not
 * select or imply membership in any Organization. The application wrapper
 * must revalidate the principal/version in the same transaction before
 * protected control-plane operations.
 */
export const GLOBAL_ADMIN_CONTEXT_SETTING_NAME = "app.current_global_admin_id" as const;

export async function withTransactionLocalGlobalAdminContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  globalAdminId: string,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  const normalizedId = typeof globalAdminId === "string" ? globalAdminId.trim() : "";
  if (!normalizedId || normalizedId.length > 255) {
    throw new Error("A valid global administrator identifier is required.");
  }

  return runTransaction(async transaction => {
    const configuredRows = await transaction.$queryRawUnsafe<Array<{ global_admin_id: string }>>(
      "SELECT set_config($1, $2, true) AS global_admin_id",
      GLOBAL_ADMIN_CONTEXT_SETTING_NAME,
      normalizedId
    );
    if (configuredRows[0]?.global_admin_id !== normalizedId) {
      throw new Error("PostgreSQL did not confirm the transaction-local global administrator context.");
    }

    const verificationRows = await transaction.$queryRawUnsafe<Array<{ global_admin_id: string | null }>>(
      "SELECT current_setting($1, true) AS global_admin_id",
      GLOBAL_ADMIN_CONTEXT_SETTING_NAME
    );
    if (verificationRows[0]?.global_admin_id !== normalizedId) {
      throw new Error("PostgreSQL did not retain global administrator context in the active transaction.");
    }

    return operation(transaction);
  });
}
