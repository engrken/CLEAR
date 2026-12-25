import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import {
  GLOBAL_ADMIN_CONTEXT_SETTING_NAME,
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext,
  withTransactionLocalGlobalAdminContext,
  withTransactionLocalDigitalReceiptQueueContext,
  withTransactionLocalAutomatedBackupOrganizationInventoryContext,
  setTransactionLocalOrganizationGroupProvisioningContext
} from '../../lib/tenant-context-core.ts';

const settingName = 'app.current_organization_id';

test('transaction-local organization context enforces synthetic RLS and clears on commit/rollback', {
  skip: process.env.CI !== 'true'
}, async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required.');
  const databaseUrl = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(databaseUrl.hostname),
    'Refusing to run tenant-context integration tests against a remote database.');
  assert.equal(databaseUrl.pathname.replace(/^\//, ''), 'clear_ci');
  databaseUrl.searchParams.set('connection_limit', '1');

  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl.toString() } }
  });
  const runTransaction = callback =>
    prisma.$transaction(callback, { maxWait: 10_000, timeout: 15_000 });
  const withOrganization = (organizationId, operation) => withTransactionLocalTenantContext(
    runTransaction,
    organizationId,
    settingName,
    operation
  );
  const withGlobalAdmin = (globalAdminId, operation) => withTransactionLocalGlobalAdminContext(
    runTransaction,
    globalAdminId,
    operation
  );
  const withPublicRegistration = (registrationId, operation) => withTransactionLocalTenantContext(
    runTransaction,
    registrationId,
    TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistration,
    operation
  );

  try {
    await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe(
        "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clear_tenant_context_runtime_test') THEN CREATE ROLE clear_tenant_context_runtime_test NOLOGIN; END IF; END $$"
      );
      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE tenant_context_probe (tenant_id text NOT NULL, label text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.tenant_context_probe (tenant_id, label) VALUES ('org-a', 'A row'), ('org-b', 'B row')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT ON tenant_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE tenant_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE tenant_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY tenant_context_probe_isolation ON tenant_context_probe USING (tenant_id = NULLIF(current_setting('app.current_organization_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.current_organization_id', true), ''))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE global_admin_context_probe (admin_id text NOT NULL, label text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.global_admin_context_probe (admin_id, label) VALUES ('global-a', 'A admin row'), ('global-b', 'B admin row')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT ON global_admin_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE global_admin_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE global_admin_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY global_admin_context_probe_isolation ON global_admin_context_probe USING (admin_id = NULLIF(current_setting('app.current_global_admin_id', true), ''))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE public_registration_context_probe (registration_id text NOT NULL, payload text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.public_registration_context_probe (registration_id, payload) VALUES ('registration-a', 'A tenant registration'), ('registration-b', 'B tenant registration')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT ON public_registration_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_registration_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_registration_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY public_registration_context_probe_isolation ON pg_temp.public_registration_context_probe USING (registration_id = NULLIF(current_setting('app.current_public_organization_registration_id', true), '')) WITH CHECK (registration_id = NULLIF(current_setting('app.current_public_organization_registration_id', true), ''))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE backup_worker_inventory_probe (organization_id text NOT NULL, subdomain text NOT NULL, tenant_payload text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.backup_worker_inventory_probe (organization_id, subdomain, tenant_payload) VALUES ('org-a', 'alpha', 'A tenant payload'), ('org-b', 'bravo', 'B tenant payload')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT (organization_id, subdomain) ON backup_worker_inventory_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.backup_worker_inventory_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.backup_worker_inventory_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY backup_worker_inventory_probe_policy ON pg_temp.backup_worker_inventory_probe USING (current_setting('app.current_worker_scope', true) = 'automated-backup-organization-inventory')"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE public_mobile_directory_probe (subdomain text NOT NULL, name text NOT NULL, type text NOT NULL, logo text, active_ay text NOT NULL, active_term text NOT NULL, status text NOT NULL, private_payload text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.public_mobile_directory_probe (subdomain, name, type, logo, active_ay, active_term, status, private_payload) VALUES ('alpha', 'Alpha School', 'Organization', NULL, 'AY1', 'Term1', 'Active', 'private-a'), ('bravo', 'Bravo School', 'Department', 'https://example.invalid/logo.png', 'AY2', 'Term2', 'Active', 'private-b'), ('closed', 'Closed School', 'Department', NULL, 'AY3', 'Term3', 'Inactive', 'private-c')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT (subdomain, name, type, logo, active_ay, active_term, status) ON public_mobile_directory_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_mobile_directory_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_mobile_directory_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY public_mobile_directory_probe_policy ON pg_temp.public_mobile_directory_probe USING (current_setting('app.current_public_organization_directory_purpose', true) = 'mobile-public-directory' AND status = 'Active')"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE public_maintenance_policy_probe (scope_key text NOT NULL, mode text NOT NULL, reason text NOT NULL, expires_at timestamptz, updated_at timestamptz NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.public_maintenance_policy_probe (scope_key, mode, reason, expires_at, updated_at) VALUES ('GLOBAL', 'READ_ONLY', 'global maintenance', NULL, now()), ('tenant:school-alpha', 'FULL', 'alpha maintenance', NULL, now()), ('tenant:school-bravo', 'FULL', 'bravo maintenance', NULL, now())"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT (scope_key, mode, reason, expires_at, updated_at) ON public_maintenance_policy_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_maintenance_policy_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_maintenance_policy_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY public_maintenance_policy_probe_policy ON pg_temp.public_maintenance_policy_probe USING (current_setting('app.current_public_maintenance_purpose', true) = 'public-maintenance-state' AND NULLIF(current_setting('app.current_public_maintenance_tenant_slug', true), '') IS NOT NULL AND (scope_key = 'GLOBAL' OR (current_setting('app.current_public_maintenance_tenant_slug', true) <> '__global__' AND scope_key = 'tenant:' || current_setting('app.current_public_maintenance_tenant_slug', true))))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE public_maintenance_notice_probe (id text NOT NULL, scope_key text NOT NULL, state text NOT NULL, mode text NOT NULL, title text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, updated_at timestamptz NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.public_maintenance_notice_probe (id, scope_key, state, mode, title, starts_at, ends_at, updated_at) VALUES ('n-global', 'GLOBAL', 'SCHEDULED', 'READ_ONLY', 'Global notice', now(), now() + interval '1 day', now()), ('n-alpha', 'tenant:school-alpha', 'SCHEDULED', 'FULL', 'Alpha notice', now(), now() + interval '1 day', now()), ('n-bravo', 'tenant:school-bravo', 'SCHEDULED', 'FULL', 'Bravo notice', now(), now() + interval '1 day', now())"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT (id, scope_key, state, mode, title, starts_at, ends_at, updated_at) ON public_maintenance_notice_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_maintenance_notice_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_maintenance_notice_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY public_maintenance_notice_probe_policy ON pg_temp.public_maintenance_notice_probe USING (current_setting('app.current_public_maintenance_purpose', true) = 'public-maintenance-state' AND NULLIF(current_setting('app.current_public_maintenance_tenant_slug', true), '') IS NOT NULL AND (scope_key = 'GLOBAL' OR (current_setting('app.current_public_maintenance_tenant_slug', true) <> '__global__' AND scope_key = 'tenant:' || current_setting('app.current_public_maintenance_tenant_slug', true))))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE global_mobile_session_schema_probe (id text NOT NULL, private_payload text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.global_mobile_session_schema_probe (id, private_payload) VALUES ('__clear_diag_never_exists__', 'private session material')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT (id) ON global_mobile_session_schema_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_mobile_session_schema_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_mobile_session_schema_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY global_mobile_session_schema_probe_policy ON pg_temp.global_mobile_session_schema_probe USING (current_setting('app.current_schema_probe_purpose', true) = 'global-mobile-session-schema-probe' AND id = current_setting('app.current_schema_probe_global_mobile_session_id', true))"
      );

      await transaction.$executeRawUnsafe('DROP TABLE IF EXISTS public.organization_group_context_probe');
      await transaction.$executeRawUnsafe(
        'CREATE TABLE public.organization_group_context_probe (group_id text NOT NULL, organization_id text NOT NULL, label text NOT NULL)'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO public.organization_group_context_probe (group_id, organization_id, label) VALUES ('group-a', 'org-a1', 'A1 row'), ('group-a', 'org-a2', 'A2 row'), ('group-b', 'org-b1', 'B1 row')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT ON public.organization_group_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE public.organization_group_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE public.organization_group_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY organization_group_context_probe_isolation ON public.organization_group_context_probe USING (group_id = NULLIF(current_setting('app.current_organization_group', true), '')) WITH CHECK (group_id = NULLIF(current_setting('app.current_organization_group', true), '') AND current_setting('app.current_organization_group_write_intent', true) = 'child-entity-provisioning' AND NULLIF(current_setting('app.current_organization_group_parent_id', true), '') = NULLIF(current_setting('app.current_organization_id', true), '') AND NULLIF(current_setting('app.current_organization_group_child_id', true), '') IS NOT NULL AND organization_id = NULLIF(current_setting('app.current_organization_group_child_id', true), ''))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TABLE public.organization_group_parent_write_probe (group_id text NOT NULL, organization_id text NOT NULL PRIMARY KEY, label text NOT NULL)'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO public.organization_group_parent_write_probe (group_id, organization_id, label) VALUES ('default-school', '11111111-1111-4111-8111-111111111111', 'parent'), ('group-a', '11111111-1111-4111-8111-111111111112', 'sibling')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT, UPDATE ON public.organization_group_parent_write_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE public.organization_group_parent_write_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE public.organization_group_parent_write_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY organization_group_parent_write_probe_policy ON public.organization_group_parent_write_probe USING ((organization_id = NULLIF(current_setting('app.current_organization_group_parent_id', true), '') AND organization_id = NULLIF(current_setting('app.current_organization_id', true), '')) OR (group_id = NULLIF(current_setting('app.current_organization_group', true), '') AND organization_id = NULLIF(current_setting('app.current_organization_group_child_id', true), ''))) WITH CHECK (group_id = NULLIF(current_setting('app.current_organization_group', true), '') AND current_setting('app.current_organization_group_write_intent', true) = 'child-entity-provisioning' AND NULLIF(current_setting('app.current_organization_group_parent_id', true), '') = NULLIF(current_setting('app.current_organization_id', true), '') AND NULLIF(current_setting('app.current_organization_group_child_id', true), '') IS NOT NULL AND organization_id IN (NULLIF(current_setting('app.current_organization_group_parent_id', true), ''), NULLIF(current_setting('app.current_organization_group_child_id', true), '')))"
      );
    });

    const readForOrganization = async organizationId => withOrganization(organizationId, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT tenant_id, label FROM pg_temp.tenant_context_probe ORDER BY tenant_id'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      return { rows, backendPid: Number(backend.backend_pid) };
    });

    const orgA = await readForOrganization('org-a');
    const orgB = await readForOrganization('org-b');
    assert.deepEqual(orgA.rows.map(row => row.tenant_id), ['org-a']);
    assert.deepEqual(orgB.rows.map(row => row.tenant_id), ['org-b']);
    assert.equal(orgA.backendPid, orgB.backendPid, 'Pool max=1 must reuse the same PostgreSQL backend.');

    await withOrganization('org-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.tenant_context_probe (tenant_id, label) VALUES ($1, $2)',
        'org-a',
        'allowed write'
      );
    });

    await assert.rejects(withOrganization('org-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.tenant_context_probe (tenant_id, label) VALUES ($1, $2)',
        'org-b',
        'cross-organization write must fail'
      );
    }));

    await assert.rejects(withOrganization('org-b', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      throw new Error('intentional rollback');
    }), /intentional rollback/);

    const unscoped = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT tenant_id FROM pg_temp.tenant_context_probe ORDER BY tenant_id'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS tenant_id', settingName
      );
      return { rows, tenantId: setting.tenant_id };
    });

    assert.deepEqual(unscoped.rows, [], 'Missing organization context must expose no rows under the synthetic RLS policy.');
    assert.ok(unscoped.tenantId === null || unscoped.tenantId === '',
      'Transaction-local organization context must not leak into the next pooled transaction.');

    const readForPublicRegistration = async registrationId => withPublicRegistration(registrationId, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT registration_id, payload FROM pg_temp.public_registration_context_probe ORDER BY registration_id'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      return { rows, backendPid: Number(backend.backend_pid) };
    });
    const registrationA = await readForPublicRegistration('registration-a');
    const registrationB = await readForPublicRegistration('registration-b');
    assert.deepEqual(registrationA.rows.map(row => row.registration_id), ['registration-a']);
    assert.deepEqual(registrationB.rows.map(row => row.registration_id), ['registration-b']);
    assert.equal(registrationA.backendPid, registrationB.backendPid,
      'Public-registration GUC must isolate one-use provisioning transactions on the same pooled backend.');

    await withPublicRegistration('registration-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.public_registration_context_probe (registration_id, payload) VALUES ($1, $2)',
        'registration-a',
        'allowed registration-scoped write'
      );
      await assert.rejects(transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.public_registration_context_probe (registration_id, payload) VALUES ($1, $2)',
        'registration-b',
        'cross-registration write must fail'
      ));
    });

    const unscopedRegistration = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT registration_id FROM pg_temp.public_registration_context_probe ORDER BY registration_id'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS registration_id',
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistration
      );
      return { rows, registrationId: setting.registration_id };
    });
    assert.deepEqual(unscopedRegistration.rows, [],
      'Missing public-registration context must expose no rows under the synthetic RLS policy.');
    assert.ok(unscopedRegistration.registrationId === null || unscopedRegistration.registrationId === '',
      'Public-registration context must not leak to the next pooled transaction.');

    const readForGlobalAdmin = async globalAdminId => withGlobalAdmin(globalAdminId, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_id, label FROM pg_temp.global_admin_context_probe ORDER BY admin_id'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      return { rows, backendPid: Number(backend.backend_pid) };
    });

    const globalA = await readForGlobalAdmin('global-a');
    const globalB = await readForGlobalAdmin('global-b');
    assert.deepEqual(globalA.rows.map(row => row.admin_id), ['global-a']);
    assert.deepEqual(globalB.rows.map(row => row.admin_id), ['global-b']);
    assert.equal(globalA.backendPid, globalB.backendPid,
      'Global-admin context must also isolate transactions that reuse one pooled PostgreSQL backend.');

    const globallyUnscoped = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_id FROM pg_temp.global_admin_context_probe ORDER BY admin_id'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS global_admin_id', GLOBAL_ADMIN_CONTEXT_SETTING_NAME
      );
      return { rows, globalAdminId: setting.global_admin_id };
    });
    assert.deepEqual(globallyUnscoped.rows, [],
      'Missing global-admin context must expose no global rows under the synthetic RLS policy.');
    assert.ok(globallyUnscoped.globalAdminId === null || globallyUnscoped.globalAdminId === '',
      'Transaction-local global-admin context must not leak into the next pooled transaction.');

    const runReadOnlyTransaction = callback => prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return callback(transaction);
    }, { maxWait: 10_000, timeout: 15_000 });
    const withOrganizationGroup = (schoolGroup, operation) => withTransactionLocalTenantContext(
      runReadOnlyTransaction,
      schoolGroup,
      TENANT_CONTEXT_SETTING_NAMES.organizationGroup,
      operation
    );
    const readForOrganizationGroup = async schoolGroup => withOrganizationGroup(schoolGroup, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT group_id, organization_id, label FROM public.organization_group_context_probe ORDER BY organization_id'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      const [readOnly] = await transaction.$queryRawUnsafe(
        "SELECT current_setting('transaction_read_only') AS read_only"
      );
      return { rows, backendPid: Number(backend.backend_pid), readOnly: readOnly.read_only };
    });
    const groupA = await readForOrganizationGroup('group-a');
    const groupB = await readForOrganizationGroup('group-b');
    assert.deepEqual(groupA.rows.map(row => row.organization_id), ['org-a1', 'org-a2']);
    assert.deepEqual(groupB.rows.map(row => row.organization_id), ['org-b1']);
    assert.equal(groupA.backendPid, groupB.backendPid,
      'Organization-group context must remain isolated on the same pooled PostgreSQL backend.');
    assert.equal(groupA.readOnly, 'on');
    assert.equal(groupB.readOnly, 'on');

    await assert.rejects(withOrganizationGroup('group-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        "INSERT INTO public.organization_group_context_probe (group_id, organization_id, label) VALUES ('group-a', 'org-a3', 'write must fail')"
      );
    }), /read.only transaction/i, 'Shared organization-group context must not authorize writes.');

    const groupUnscoped = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT organization_id FROM public.organization_group_context_probe ORDER BY organization_id'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS school_group', TENANT_CONTEXT_SETTING_NAMES.organizationGroup
      );
      return { rows, schoolGroup: setting.school_group };
    });
    assert.deepEqual(groupUnscoped.rows, [],
      'Missing organization-group context must expose no rows under the synthetic RLS policy.');
    assert.ok(groupUnscoped.schoolGroup === null || groupUnscoped.schoolGroup === '',
      'Transaction-local organization-group context must not leak into the next pooled transaction.');

    const withBackupInventory = operation => prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalAutomatedBackupOrganizationInventoryContext(
        async work => work(transaction),
        async scopedTransaction => {
          await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
          return operation(scopedTransaction);
        }
      );
    }, { maxWait: 10_000, timeout: 15_000 });

    const backupInventory = await withBackupInventory(async transaction => {
      const rows = await transaction.$queryRawUnsafe(
        'SELECT organization_id, subdomain FROM pg_temp.backup_worker_inventory_probe ORDER BY organization_id'
      );
      const [scope] = await transaction.$queryRawUnsafe(
        "SELECT current_setting('app.current_worker_scope', true) AS worker_scope"
      );
      const [readOnly] = await transaction.$queryRawUnsafe(
        "SELECT current_setting('transaction_read_only') AS read_only"
      );
      return { rows, workerScope: scope.worker_scope, readOnly: readOnly.read_only };
    });
    assert.deepEqual(backupInventory.rows, [
      { organization_id: 'org-a', subdomain: 'alpha' },
      { organization_id: 'org-b', subdomain: 'bravo' },
    ]);
    assert.equal(backupInventory.workerScope, 'automated-backup-organization-inventory');
    assert.equal(backupInventory.readOnly, 'on');

    await assert.rejects(withBackupInventory(transaction => transaction.$queryRawUnsafe(
      'SELECT tenant_payload FROM pg_temp.backup_worker_inventory_probe'
    )), /permission denied/i,
    'The backup inventory worker must not read tenant payload columns.');

    const receiptWorkerInventory = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalDigitalReceiptQueueContext(
        async work => work(transaction),
        async scopedTransaction => {
          await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
          return scopedTransaction.$queryRawUnsafe(
            'SELECT organization_id, subdomain FROM pg_temp.backup_worker_inventory_probe ORDER BY organization_id'
          );
        }
      );
    }, { maxWait: 10_000, timeout: 15_000 });
    assert.deepEqual(receiptWorkerInventory, [],
      'A different worker capability must not read the backup organization inventory.');

    const publicDirectory = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalTenantContext(
        async work => work(transaction),
        'mobile-public-directory',
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationDirectoryPurpose,
        async scopedTransaction => {
          await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
          return scopedTransaction.$queryRawUnsafe(
            'SELECT subdomain, name, type, logo, active_ay, active_term FROM pg_temp.public_mobile_directory_probe ORDER BY name'
          );
        }
      );
    }, { maxWait: 10_000, timeout: 15_000 });
    assert.deepEqual(publicDirectory, [
      {
        subdomain: 'alpha',
        name: 'Alpha School',
        type: 'Organization',
        logo: null,
        active_ay: 'AY1',
        active_term: 'Term1',
      },
      {
        subdomain: 'bravo',
        name: 'Bravo School',
        type: 'Department',
        logo: 'https://example.invalid/logo.png',
        active_ay: 'AY2',
        active_term: 'Term2',
      },
    ]);

    await assert.rejects(prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalTenantContext(
        async work => work(transaction),
        'mobile-public-directory',
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationDirectoryPurpose,
        async scopedTransaction => {
          await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
          return scopedTransaction.$queryRawUnsafe(
            'SELECT private_payload FROM pg_temp.public_mobile_directory_probe'
          );
        }
      );
    }, { maxWait: 10_000, timeout: 15_000 }), /permission denied/i,
    'The public mobile directory role must not read private organization columns.');

    const unscopedDirectory = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      return transaction.$queryRawUnsafe(
        'SELECT subdomain FROM pg_temp.public_mobile_directory_probe ORDER BY subdomain'
      );
    }, { maxWait: 10_000, timeout: 15_000 });
    assert.deepEqual(unscopedDirectory, [],
      'Missing directory purpose must expose no public organization rows.');

    const withPublicMaintenance = (tenantSlug, operation) => prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalTenantContext(
        async work => work(transaction),
        'public-maintenance-state',
        'app.current_public_maintenance_purpose',
        async purposeTransaction => withTransactionLocalTenantContext(
          async work => work(purposeTransaction),
          tenantSlug || '__global__',
          'app.current_public_maintenance_tenant_slug',
          async scopedTransaction => {
            await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
            return operation(scopedTransaction);
          }
        )
      );
    }, { maxWait: 10_000, timeout: 15_000 });

    const alphaMaintenance = await withPublicMaintenance('school-alpha', async transaction => {
      const [policies, notices] = await Promise.all([
        transaction.$queryRawUnsafe('SELECT scope_key, mode FROM pg_temp.public_maintenance_policy_probe ORDER BY scope_key'),
        transaction.$queryRawUnsafe('SELECT id, scope_key, title FROM pg_temp.public_maintenance_notice_probe ORDER BY id'),
      ]);
      const [readOnly] = await transaction.$queryRawUnsafe("SELECT current_setting('transaction_read_only') AS read_only");
      return { policies, notices, readOnly: readOnly.read_only };
    });
    assert.deepEqual(alphaMaintenance.policies, [
      { scope_key: 'GLOBAL', mode: 'READ_ONLY' },
      { scope_key: 'tenant:school-alpha', mode: 'FULL' },
    ]);
    assert.deepEqual(alphaMaintenance.notices.map(row => row.id), ['n-alpha', 'n-global']);
    assert.equal(alphaMaintenance.readOnly, 'on');

    const globalMaintenance = await withPublicMaintenance(null, async transaction => {
      const [policies, notices] = await Promise.all([
        transaction.$queryRawUnsafe('SELECT scope_key, mode FROM pg_temp.public_maintenance_policy_probe ORDER BY scope_key'),
        transaction.$queryRawUnsafe('SELECT id, scope_key, title FROM pg_temp.public_maintenance_notice_probe ORDER BY id'),
      ]);
      return { policies, notices };
    });
    assert.deepEqual(globalMaintenance.policies, [{ scope_key: 'GLOBAL', mode: 'READ_ONLY' }]);
    assert.deepEqual(globalMaintenance.notices.map(row => row.id), ['n-global']);

    const unscopedMaintenance = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const [policies, notices] = await Promise.all([
        transaction.$queryRawUnsafe('SELECT scope_key FROM pg_temp.public_maintenance_policy_probe ORDER BY scope_key'),
        transaction.$queryRawUnsafe('SELECT id FROM pg_temp.public_maintenance_notice_probe ORDER BY id'),
      ]);
      return { policies, notices };
    }, { maxWait: 10_000, timeout: 15_000 });
    assert.deepEqual(unscopedMaintenance, { policies: [], notices: [] },
      'Maintenance state without purpose and tenant scope must expose no rows.');

    const schemaProbe = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalTenantContext(
        async work => work(transaction),
        'global-mobile-session-schema-probe',
        'app.current_schema_probe_purpose',
        async purposeTransaction => withTransactionLocalTenantContext(
          async work => work(purposeTransaction),
          '__clear_diag_never_exists__',
          'app.current_schema_probe_global_mobile_session_id',
          async scopedTransaction => {
            await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
            return scopedTransaction.$queryRawUnsafe(
              "SELECT id FROM pg_temp.global_mobile_session_schema_probe WHERE id = '__clear_diag_never_exists__'"
            );
          }
        )
      );
    }, { maxWait: 10_000, timeout: 15_000 });
    assert.deepEqual(schemaProbe, [{ id: '__clear_diag_never_exists__' }]);

    await assert.rejects(prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return withTransactionLocalTenantContext(
        async work => work(transaction),
        'global-mobile-session-schema-probe',
        'app.current_schema_probe_purpose',
        async purposeTransaction => withTransactionLocalTenantContext(
          async work => work(purposeTransaction),
          '__clear_diag_never_exists__',
          'app.current_schema_probe_global_mobile_session_id',
          async scopedTransaction => {
            await scopedTransaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
            return scopedTransaction.$queryRawUnsafe(
              'SELECT private_payload FROM pg_temp.global_mobile_session_schema_probe'
            );
          }
        )
      );
    }, { maxWait: 10_000, timeout: 15_000 }), /permission denied/i,
    'Schema diagnostic must not read GlobalMobileSession payload columns.');

    const unscopedSchemaProbe = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      return transaction.$queryRawUnsafe(
        "SELECT id FROM pg_temp.global_mobile_session_schema_probe WHERE id = '__clear_diag_never_exists__'"
      );
    }, { maxWait: 10_000, timeout: 15_000 });
    assert.deepEqual(unscopedSchemaProbe, [],
      'Missing schema-probe purpose and ID must expose no session rows.');

    const parentOrganizationId = '11111111-1111-4111-8111-111111111111';
    const childOrganizationId = '22222222-2222-4222-8222-222222222222';
    await withOrganization(parentOrganizationId, async transaction => {
      await setTransactionLocalOrganizationGroupProvisioningContext(transaction, {
        parentOrganizationId,
        schoolGroup: 'group-a',
        childOrganizationId,
      });
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      // Organization rows have a separate, narrower policy: only this exact
      // parent may receive the initial group assignment, and only the exact
      // pre-generated child ID may be inserted.
      const parentUpdate = await transaction.$executeRawUnsafe(
        'UPDATE public.organization_group_parent_write_probe SET group_id = $1 WHERE organization_id = $2',
        'group-a', parentOrganizationId
      );
      assert.equal(parentUpdate, 1, 'The current parent organization may receive its initial group assignment.');
      await transaction.$executeRawUnsafe(
        'INSERT INTO public.organization_group_parent_write_probe (group_id, organization_id, label) VALUES ($1, $2, $3)',
        'group-a', childOrganizationId, 'child organization'
      );
      const siblingUpdate = await transaction.$executeRawUnsafe(
        'UPDATE public.organization_group_parent_write_probe SET label = $1 WHERE organization_id = $2',
        'unauthorized change', '11111111-1111-4111-8111-111111111112'
      );
      assert.equal(siblingUpdate, 0, 'A group admin cannot update a sibling Organization row.');
      await transaction.$executeRawUnsafe('SAVEPOINT reject_unapproved_parent_insert');
      await assert.rejects(transaction.$executeRawUnsafe(
        'INSERT INTO public.organization_group_parent_write_probe (group_id, organization_id, label) VALUES ($1, $2, $3)',
        'group-a', '33333333-3333-4333-8333-333333333333', 'unapproved child'
      ), /row-level security/i);
      await transaction.$executeRawUnsafe('ROLLBACK TO SAVEPOINT reject_unapproved_parent_insert');
      await transaction.$executeRawUnsafe('RELEASE SAVEPOINT reject_unapproved_parent_insert');
      // Only the pre-generated child ID is writable under this purpose-bound intent.
      await transaction.$executeRawUnsafe(
        'INSERT INTO public.organization_group_context_probe (group_id, organization_id, label) VALUES ($1, $2, $3)',
        'group-a', childOrganizationId, 'child tenant data'
      );
      await transaction.$executeRawUnsafe('SAVEPOINT reject_sibling_child_data');
      await assert.rejects(transaction.$executeRawUnsafe(
        'INSERT INTO public.organization_group_context_probe (group_id, organization_id, label) VALUES ($1, $2, $3)',
        'group-a', 'org-a2', 'must not write to a sibling'
      ), /row-level security/i);
      await transaction.$executeRawUnsafe('ROLLBACK TO SAVEPOINT reject_sibling_child_data');
      await transaction.$executeRawUnsafe('RELEASE SAVEPOINT reject_sibling_child_data');
      await transaction.$executeRawUnsafe('SAVEPOINT reject_unapproved_child_data');
      await assert.rejects(transaction.$executeRawUnsafe(
        'INSERT INTO public.organization_group_context_probe (group_id, organization_id, label) VALUES ($1, $2, $3)',
        'group-a', '33333333-3333-4333-8333-333333333333', 'must not write an unapproved child'
      ), /row-level security/i);
      await transaction.$executeRawUnsafe('ROLLBACK TO SAVEPOINT reject_unapproved_child_data');
      await transaction.$executeRawUnsafe('RELEASE SAVEPOINT reject_unapproved_child_data');
    });

    // A group GUC alone is a read scope, not a write permission. The explicit
    // provisioning intent and parent/child claims are required by WITH CHECK.
    await withOrganization('11111111-1111-4111-8111-111111111111', async transaction => {
      await transaction.$queryRawUnsafe(
        "SELECT set_config('app.current_organization_group', $1, true)", 'group-a'
      );
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe('SAVEPOINT reject_missing_group_write_intent');
      await assert.rejects(transaction.$executeRawUnsafe(
        'INSERT INTO public.organization_group_context_probe (group_id, organization_id, label) VALUES ($1, $2, $3)',
        'group-a', 'org-a4', 'missing write intent must fail'
      ), /row-level security/i);
      await transaction.$executeRawUnsafe('ROLLBACK TO SAVEPOINT reject_missing_group_write_intent');
      await transaction.$executeRawUnsafe('RELEASE SAVEPOINT reject_missing_group_write_intent');
    });
  } finally {
    await prisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.organization_group_context_probe').catch(() => {});
    await prisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.organization_group_parent_write_probe').catch(() => {});
    await prisma.$disconnect();
  }
});
