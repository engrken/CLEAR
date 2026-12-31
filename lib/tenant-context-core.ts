export const TENANT_CONTEXT_SETTING_NAMES = Object.freeze({
  school: "app.current_school_id",
  organization: "app.current_organization_id",
  organizationGroup: "app.current_organization_group",
  organizationGroupParent: "app.current_organization_group_parent_id",
  organizationGroupChild: "app.current_organization_group_child_id",
  organizationGroupWriteIntent: "app.current_organization_group_write_intent",
  publicOrganizationRegistration: "app.current_public_organization_registration_id",
  publicOrganizationRegistrationEmail: "app.current_public_organization_registration_email",
  publicOrganizationRegistrationChallenge: "app.current_public_organization_registration_challenge_id",
  globalAdminOtp: "app.current_global_admin_otp_email",
  globalAdminIdentityEmails: "app.current_global_admin_identity_emails"
} as const);

export type TenantContextSettingName =
  typeof TENANT_CONTEXT_SETTING_NAMES[keyof typeof TENANT_CONTEXT_SETTING_NAMES];

export type TenantContextTransaction = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
};

export type TenantContextTransactionRunner<Tx extends TenantContextTransaction> =
  <TResult>(work: (transaction: Tx) => Promise<TResult>) => Promise<TResult>;

/**
 * Serialize bootstrap-admin authorization checks and the one-way revocation
 * insert on the same normalized email. The advisory lock also protects the
 * absent-row case, where SELECT FOR UPDATE alone cannot prevent a concurrent
 * first insert.
 */
/**
 * Serializes Global Super Admin status transitions against one shared
 * transaction-scoped roster lock. Every operation that can reduce the active
 * database-backed administrator count must acquire this lock before counting.
 */
export async function lockGlobalAdminRoster<Tx extends TenantContextTransaction>(
  transaction: Tx
): Promise<void> {
  await transaction.$queryRawUnsafe(
    "SELECT true AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended($1, 0))) AS global_admin_roster_lock",
    "clear:global-admin-roster"
  );
}

export async function lockAndCheckBootstrapAdminRevocation<Tx extends TenantContextTransaction>(
  transaction: Tx,
  email: string
): Promise<boolean> {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new Error("A valid bootstrap administrator email is required.");
  }

  await transaction.$queryRawUnsafe(
    "SELECT true AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended($1, 0))) AS bootstrap_revocation_lock",
    "clear:bootstrap-admin-revocation:" + normalizedEmail
  );
  const rows = await transaction.$queryRawUnsafe<Array<{ email: string }>>(
    'SELECT "email" FROM "GlobalAdminBootstrapRevocation" WHERE "email" = $1',
    normalizedEmail
  );
  return rows.length > 0;
}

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

  const maximumContextLength =
    settingName === TENANT_CONTEXT_SETTING_NAMES.globalAdminIdentityEmails ? 32_768 : 255;
  if (normalizedTenantId.length > maximumContextLength) {
    throw new Error("Transaction-local context value exceeds the supported length.");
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
 * Purpose-bound read-only worker capability for backup organization discovery.
 * The callback is invoked only by the wrapper with a read-only Prisma transaction
 * and may use the organization delegate's minimal id/subdomain projection.
 * Production RLS must pair this scope with a dedicated runtime role and
 * column-limited SELECT grants; a transaction-local marker alone is not trust.
 */
export async function withTransactionLocalBackupOrganizationRegistryContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  const settingName = "app.current_worker_scope";
  const workerScope = "backup-organization-registry";

  return runTransaction(async transaction => {
    const configuredRows = await transaction.$queryRawUnsafe<Array<{ worker_scope: string }>>(
      "SELECT set_config($1, $2, true) AS worker_scope",
      settingName,
      workerScope
    );
    if (configuredRows[0]?.worker_scope !== workerScope) {
      throw new Error("PostgreSQL did not confirm the backup organization registry worker scope.");
    }

    const verificationRows = await transaction.$queryRawUnsafe<Array<{ worker_scope: string | null }>>(
      "SELECT current_setting($1, true) AS worker_scope",
      settingName
    );
    if (verificationRows[0]?.worker_scope !== workerScope) {
      throw new Error("PostgreSQL did not retain the backup organization registry worker scope.");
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


export const ORGANIZATION_GROUP_PROVISIONING_INTENT = "child-entity-provisioning" as const;

/**
 * Adds a purpose-bound write intent to an already verified parent-tenant
 * transaction. This does not authenticate the caller or replace the parent
 * TenantUser revalidation performed by the outer organization context.
 */
export async function setTransactionLocalOrganizationGroupProvisioningContext(
  transaction: TenantContextTransaction,
  input: {
    parentOrganizationId: string;
    schoolGroup: string;
    childOrganizationId: string;
  }
): Promise<void> {
  const parentOrganizationId = String(input.parentOrganizationId || "").trim();
  const schoolGroup = String(input.schoolGroup || "").trim();
  const childOrganizationId = String(input.childOrganizationId || "").trim();
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(parentOrganizationId) || !uuidPattern.test(childOrganizationId) ||
      !schoolGroup || schoolGroup.length > 255) {
    throw new Error("A valid parent organization, child organization UUID and school group are required.");
  }

  const [activeParent] = await transaction.$queryRawUnsafe<Array<{ parent_organization_id: string | null }>>(
    "SELECT NULLIF(current_setting($1, true), '') AS parent_organization_id",
    TENANT_CONTEXT_SETTING_NAMES.organization
  );
  if (activeParent?.parent_organization_id !== parentOrganizationId) {
    throw new Error("Child provisioning intent must match the verified parent organization context.");
  }

  const values = [
    ["app.current_organization_group", schoolGroup],
    ["app.current_organization_group_parent_id", parentOrganizationId],
    ["app.current_organization_group_child_id", childOrganizationId],
    ["app.current_organization_group_write_intent", ORGANIZATION_GROUP_PROVISIONING_INTENT],
  ] as const;

  for (const [settingName, value] of values) {
    const configured = await transaction.$queryRawUnsafe<Array<{ setting_value: string }>>(
      "SELECT set_config($1, $2, true) AS setting_value",
      settingName,
      value
    );
    if (configured[0]?.setting_value !== value) {
      throw new Error("PostgreSQL did not confirm the child-provisioning transaction context.");
    }
    const verified = await transaction.$queryRawUnsafe<Array<{ setting_value: string | null }>>(
      "SELECT current_setting($1, true) AS setting_value",
      settingName
    );
    if (verified[0]?.setting_value !== value) {
      throw new Error("PostgreSQL did not retain child-provisioning transaction context.");
    }
  }
}


export async function withTransactionLocalGlobalAdminOtpContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  email: string,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new Error("A valid Global Admin OTP email scope is required.");
  }

  return runTransaction(async transaction => {
    const configuredRows = await transaction.$queryRawUnsafe<Array<{ otp_email: string }>>(
      "SELECT set_config($1, $2, true) AS otp_email",
      TENANT_CONTEXT_SETTING_NAMES.globalAdminOtp,
      normalizedEmail
    );
    if (configuredRows[0]?.otp_email !== normalizedEmail) {
      throw new Error("PostgreSQL did not confirm the Global Admin OTP email context.");
    }

    const verificationRows = await transaction.$queryRawUnsafe<Array<{ otp_email: string | null }>>(
      "SELECT current_setting($1, true) AS otp_email",
      TENANT_CONTEXT_SETTING_NAMES.globalAdminOtp
    );
    if (verificationRows[0]?.otp_email !== normalizedEmail) {
      throw new Error("PostgreSQL did not retain the Global Admin OTP email context.");
    }

    return operation(transaction);
  });
}


/**
 * Narrow identity-registry capability for tenant-user collision checks. The
 * bounded JSON email set is supplied by the server-side caller and is intended
 * to authorize only SELECT of matching GlobalSuperAdmin.email values. It is
 * not a general Global Admin context and must not expose other account fields.
 */
export async function withTransactionLocalGlobalAdminIdentityRegistryContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  emailValues: readonly unknown[],
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  const normalizedEmails = [...new Set(
    emailValues
      .map(value => typeof value === "string" ? value.trim().toLowerCase() : "")
      .filter(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254)
  )].sort();

  if (normalizedEmails.length === 0 || normalizedEmails.length > 100) {
    throw new Error("The Global Admin email registry context requires between one and 100 valid email candidates.");
  }

  const encodedEmails = JSON.stringify(normalizedEmails);
  if (encodedEmails.length > 32_768) {
    throw new Error("The Global Admin email registry context exceeds the supported size.");
  }

  return withTransactionLocalTenantContext(
    runTransaction,
    encodedEmails,
    TENANT_CONTEXT_SETTING_NAMES.globalAdminIdentityEmails,
    operation
  );
}
