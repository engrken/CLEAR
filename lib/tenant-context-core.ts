export const TENANT_CONTEXT_SETTING_NAMES = Object.freeze({
  school: "app.current_school_id",
  organization: "app.current_organization_id",
  organizationGroup: "app.current_organization_group",
  organizationGroupParent: "app.current_organization_group_parent_id",
  organizationGroupChild: "app.current_organization_group_child_id",
  organizationGroupWriteIntent: "app.current_organization_group_write_intent",
  publicOrganizationRegistration: "app.current_public_organization_registration_id",
  publicOrganizationRegistrationPurpose: "app.current_public_organization_registration_purpose",
  publicOrganizationRegistrationEmail: "app.current_public_organization_registration_email",
  publicOrganizationRegistrationSubdomain: "app.current_public_organization_registration_subdomain",
  publicRemittancePurpose: "app.current_public_remittance_purpose",
  publicRemittanceOrganizationId: "app.current_public_remittance_organization_id",
  publicRemittanceThrottleKey: "app.current_public_remittance_throttle_key",
  publicOrganizationAccessSlug: "app.current_public_organization_access_slug",
  publicOrganizationDirectoryPurpose: "app.current_public_organization_directory_purpose",
  schemaProbePurpose: "app.current_schema_probe_purpose",
  schemaProbeGlobalMobileSessionId: "app.current_schema_probe_global_mobile_session_id",
  publicMaintenancePurpose: "app.current_public_maintenance_purpose",
  publicMaintenanceTenantSlug: "app.current_public_maintenance_tenant_slug",
  publicMobileWebHandoffTicketHash: "app.current_public_mobile_web_handoff_ticket_hash",
  publicGlobalMobileSessionTokenHash: "app.current_public_global_mobile_session_token_hash",
  publicMobileSessionTokenHash: "app.current_public_mobile_session_token_hash",
  publicMobileOrganizationSlug: "app.current_public_mobile_organization_slug",
  publicStudentClearancePurpose: "app.current_public_student_clearance_purpose",
  publicStudentClearanceOrganizationId: "app.current_public_student_clearance_organization_id",
  publicStudentClearanceStudentId: "app.current_public_student_clearance_student_id",
  publicStudentClearanceIdentityHash: "app.current_public_student_clearance_identity_hash",
  publicStudentClearanceTokenIdentifier: "app.current_public_student_clearance_token_identifier",
  publicStudentClearanceThrottleKey: "app.current_public_student_clearance_throttle_key",
  publicDepartmentOtpPurpose: "app.current_public_department_otp_purpose",
  publicDepartmentOtpOrganizationId: "app.current_public_department_otp_organization_id",
  publicDepartmentOtpUserId: "app.current_public_department_otp_user_id",
  publicDepartmentOtpEmailHash: "app.current_public_department_otp_email_hash",
  publicDepartmentOtpThrottleKey: "app.current_public_department_otp_throttle_key",
  publicGlobalAdminIdentityEmail: "app.current_public_global_admin_identity_email",
  publicGlobalAdminIdentityEmailList: "app.current_public_global_admin_identity_email_list",
  publicGlobalAdminSessionId: "app.current_public_global_admin_session_id",
  publicGlobalAdminSessionVersion: "app.current_public_global_admin_session_version",
  publicEmailRotationPurpose: "app.current_public_email_rotation_purpose",
  publicEmailRotationActor: "app.current_public_email_rotation_actor",
  publicEmailRotationOrganizationId: "app.current_public_email_rotation_organization_id",
  publicEmailRotationAccountId: "app.current_public_email_rotation_account_id",
  publicEmailRotationCurrentEmail: "app.current_public_email_rotation_current_email",
  publicEmailRotationTargetEmail: "app.current_public_email_rotation_target_email",
  publicEmailRotationSessionKey: "app.current_public_email_rotation_session_key",
  publicEmailRotationTokenIdentifier: "app.current_public_email_rotation_token_identifier",
  publicEmailRotationThrottleKey: "app.current_public_email_rotation_throttle_key",
  publicEntityAdminPurpose: "app.current_public_entity_admin_purpose",
  publicEntityAdminEmail: "app.current_public_entity_admin_email",
  publicEntityAdminOrganizationId: "app.current_public_entity_admin_organization_id",
  publicEntityAdminAccountId: "app.current_public_entity_admin_account_id",
  publicEntityAdminTokenIdentifier: "app.current_public_entity_admin_token_identifier",
  publicEntityAdminThrottleKey: "app.current_public_entity_admin_throttle_key",
  publicGlobalAdminOtpPurpose: "app.current_public_global_admin_otp_purpose",
  publicGlobalAdminOtpEmailHash: "app.current_public_global_admin_otp_email_hash",
  publicGlobalAdminOtpEmail: "app.current_public_global_admin_otp_email",
  publicGlobalAdminOtpAdminId: "app.current_public_global_admin_otp_admin_id",
  publicGlobalAdminOtpTokenIdentifier: "app.current_public_global_admin_otp_token_identifier",
  publicGlobalAdminOtpThrottleKey: "app.current_public_global_admin_otp_throttle_key"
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

  const maxSelectorLength =
    settingName === TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmailList ? 1_024 : 255;
  if (normalizedTenantId.length > maxSelectorLength) {
    throw new Error("Transaction-local selector exceeds the supported length.");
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


export const WORKER_SCOPE_SETTING_NAME = "app.current_worker_scope" as const;

export const WORKER_CONTEXT_SCOPES = Object.freeze({
  digitalReceiptQueue: "digital-receipt-delivery-queue",
  automatedBackupOrganizationInventory: "automated-backup-organization-inventory",
} as const);

type WorkerContextScope = typeof WORKER_CONTEXT_SCOPES[keyof typeof WORKER_CONTEXT_SCOPES];

/**
 * Installs one allowlisted worker capability for the lifetime of the current
 * transaction. Callers must authenticate the worker before opening the scope;
 * this setting is context plumbing, not authentication or an isolation boundary.
 */
async function withTransactionLocalWorkerContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  workerScope: WorkerContextScope,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  if (!Object.values(WORKER_CONTEXT_SCOPES).includes(workerScope)) {
    throw new Error("Unsupported worker context scope.");
  }

  return runTransaction(async transaction => {
    const configuredRows = await transaction.$queryRawUnsafe<Array<{ worker_scope: string }>>(
      "SELECT set_config($1, $2, true) AS worker_scope",
      WORKER_SCOPE_SETTING_NAME,
      workerScope
    );
    if (configuredRows[0]?.worker_scope !== workerScope) {
      throw new Error("PostgreSQL did not confirm the requested worker scope.");
    }

    const verificationRows = await transaction.$queryRawUnsafe<Array<{ worker_scope: string | null }>>(
      "SELECT current_setting($1, true) AS worker_scope",
      WORKER_SCOPE_SETTING_NAME
    );
    if (verificationRows[0]?.worker_scope !== workerScope) {
      throw new Error("PostgreSQL did not retain the requested worker scope.");
    }

    return operation(transaction);
  });
}

/**
 * Narrow capability for scheduled digital-receipt queue discovery. The
 * callback may read only queue metadata from DigitalReceiptDelivery
 * (id, organizationId, status, nextAttemptAt, attempts), never message content
 * or other tenant tables. Every candidate is reloaded under its organization.
 *
 * Future RLS must pair this scope with a dedicated runtime role and column
 * grants limited to those queue fields. This helper is not a substitute for
 * database policies or privilege separation.
 */
export function withTransactionLocalDigitalReceiptQueueContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  return withTransactionLocalWorkerContext(
    runTransaction,
    WORKER_CONTEXT_SCOPES.digitalReceiptQueue,
    operation
  );
}

/**
 * Narrow capability for scheduled backup organization discovery. The caller
 * must authenticate the cron request before invoking this helper. The callback
 * may select only Organization.id and Organization.subdomain; all backup
 * contents must be loaded later in a separate organization-context transaction.
 *
 * Future RLS must pair this exact scope with a dedicated runtime role whose
 * Organization column grants expose only id and subdomain. This helper is
 * context plumbing, not authentication or a substitute for those controls.
 */
export function withTransactionLocalAutomatedBackupOrganizationInventoryContext<
  Tx extends TenantContextTransaction,
  TResult
>(
  runTransaction: TenantContextTransactionRunner<Tx>,
  operation: (transaction: Tx) => Promise<TResult>
): Promise<TResult> {
  return withTransactionLocalWorkerContext(
    runTransaction,
    WORKER_CONTEXT_SCOPES.automatedBackupOrganizationInventory,
    operation
  );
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
