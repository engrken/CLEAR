import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import {
  GLOBAL_ADMIN_CONTEXT_SETTING_NAME,
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext,
  withTransactionLocalGlobalAdminContext,
  withTransactionLocalGlobalAdminOtpContext,
  withTransactionLocalGlobalAdminIdentityRegistryContext,
  lockAndCheckBootstrapAdminRevocation,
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
  assert.equal(databaseUrl.pathname.slice(1), 'clear_ci');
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
  const withPublicRegistrationEmail = (adminEmail, operation) => withTransactionLocalTenantContext(
    runTransaction,
    adminEmail,
    TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationEmail,
    operation
  );
  const withPublicRegistrationChallenge = (registrationId, operation) => withTransactionLocalTenantContext(
    runTransaction,
    registrationId,
    TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationChallenge,
    operation
  );
  const withGlobalAdminOtp = (adminEmail, operation) => withTransactionLocalGlobalAdminOtpContext(
    runTransaction,
    adminEmail,
    operation
  );
  const withGlobalAdminIdentityRegistry = (emails, operation) => withTransactionLocalGlobalAdminIdentityRegistryContext(
    runTransaction,
    emails,
    operation
  );

  try {
    await prisma.$transaction(async transaction => {
      const existingRuntimeRole = await transaction.$queryRawUnsafe(
        'SELECT 1 FROM pg_roles WHERE rolname = $1',
        'clear_tenant_context_runtime_test'
      );
      if (existingRuntimeRole.length === 0) {
        await transaction.$executeRawUnsafe(
          'CREATE ROLE clear_tenant_context_runtime_test NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT'
        );
      }
      await transaction.$executeRawUnsafe(
        'ALTER ROLE clear_tenant_context_runtime_test NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT'
      );
      const runtimeRoleRows = await transaction.$queryRawUnsafe(
        'SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolcanlogin, rolinherit FROM pg_roles WHERE rolname = $1',
        'clear_tenant_context_runtime_test'
      );
      assert.equal(runtimeRoleRows.length, 1);
      for (const flag of ['rolsuper', 'rolbypassrls', 'rolcreatedb', 'rolcreaterole', 'rolreplication', 'rolcanlogin', 'rolinherit']) {
        assert.equal(runtimeRoleRows[0][flag], false, 'Synthetic runtime role must not have ' + flag);
      }
      const runtimeMembershipRows = await transaction.$queryRawUnsafe(
        'SELECT count(*)::int AS count FROM pg_auth_members WHERE member = (SELECT oid FROM pg_roles WHERE rolname = $1)',
        'clear_tenant_context_runtime_test'
      );
      assert.equal(runtimeMembershipRows[0].count, 0, 'Synthetic runtime role must not inherit privileges through role membership.');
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
        'CREATE TEMP TABLE public_registration_email_context_probe (admin_email text NOT NULL, registration_id text NOT NULL, send_count integer NOT NULL DEFAULT 1) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.public_registration_email_context_probe (admin_email, registration_id) VALUES ('admin-a@example.invalid', 'registration-a'), ('admin-b@example.invalid', 'registration-b')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT, UPDATE ON public_registration_email_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_registration_email_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_registration_email_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY public_registration_email_context_probe_isolation ON pg_temp.public_registration_email_context_probe USING (admin_email = NULLIF(current_setting('app.current_public_organization_registration_email', true), '')) WITH CHECK (admin_email = NULLIF(current_setting('app.current_public_organization_registration_email', true), ''))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE public_registration_challenge_context_probe (registration_id text NOT NULL, payload text NOT NULL, attempts integer NOT NULL DEFAULT 0) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.public_registration_challenge_context_probe (registration_id, payload) VALUES ('registration-a', 'A challenge'), ('registration-b', 'B challenge')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT, UPDATE ON public_registration_challenge_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_registration_challenge_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.public_registration_challenge_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY public_registration_challenge_context_probe_isolation ON pg_temp.public_registration_challenge_context_probe USING (registration_id = NULLIF(current_setting('app.current_public_organization_registration_challenge_id', true), '')) WITH CHECK (registration_id = NULLIF(current_setting('app.current_public_organization_registration_challenge_id', true), ''))"
      );

      await transaction.$executeRawUnsafe('DROP TABLE IF EXISTS public.organization_group_context_probe');
      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE global_admin_otp_context_probe (admin_email text NOT NULL, token_hash text NOT NULL, attempts integer NOT NULL DEFAULT 0) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.global_admin_otp_context_probe (admin_email, token_hash) VALUES ('admin-a@example.invalid', 'hash-a'), ('admin-b@example.invalid', 'hash-b')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT, UPDATE ON global_admin_otp_context_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_admin_otp_context_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_admin_otp_context_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY global_admin_otp_context_probe_isolation ON pg_temp.global_admin_otp_context_probe USING (admin_email = NULLIF(current_setting('app.current_global_admin_otp_email', true), '')) WITH CHECK (admin_email = NULLIF(current_setting('app.current_global_admin_otp_email', true), ''))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE global_admin_identity_registry_probe (admin_email text NOT NULL, label text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.global_admin_identity_registry_probe (admin_email, label) VALUES ('admin-a@example.invalid', 'A identity'), ('admin-b@example.invalid', 'B identity'), ('admin-c@example.invalid', 'C identity')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT ON global_admin_identity_registry_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_admin_identity_registry_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_admin_identity_registry_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY global_admin_identity_registry_probe_isolation ON pg_temp.global_admin_identity_registry_probe FOR SELECT USING (jsonb_exists(NULLIF(current_setting('app.current_global_admin_identity_emails', true), '')::jsonb, admin_email))"
      );

      await transaction.$executeRawUnsafe(
        'CREATE TEMP TABLE global_bootstrap_revocation_probe (email text PRIMARY KEY, revoked_by_id text NOT NULL, reason text NOT NULL) ON COMMIT PRESERVE ROWS'
      );
      await transaction.$executeRawUnsafe(
        "INSERT INTO pg_temp.global_bootstrap_revocation_probe (email, revoked_by_id, reason) VALUES ('admin-a@example.invalid', 'global-a', 'verified replacement administrator')"
      );
      await transaction.$executeRawUnsafe(
        'GRANT SELECT, INSERT ON global_bootstrap_revocation_probe TO clear_tenant_context_runtime_test'
      );
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_bootstrap_revocation_probe ENABLE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe('ALTER TABLE pg_temp.global_bootstrap_revocation_probe FORCE ROW LEVEL SECURITY');
      await transaction.$executeRawUnsafe(
        "CREATE POLICY global_bootstrap_revocation_probe_read ON pg_temp.global_bootstrap_revocation_probe FOR SELECT USING (email = NULLIF(current_setting('app.current_global_admin_otp_email', true), '') OR jsonb_exists(NULLIF(current_setting('app.current_global_admin_identity_emails', true), '')::jsonb, email))"
      );
      await transaction.$executeRawUnsafe(
        "CREATE POLICY global_bootstrap_revocation_probe_insert ON pg_temp.global_bootstrap_revocation_probe FOR INSERT WITH CHECK (revoked_by_id = NULLIF(current_setting('app.current_global_admin_id', true), ''))"
      );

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

    const readForPublicRegistrationEmail = async adminEmail => withPublicRegistrationEmail(adminEmail, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_email, registration_id, send_count FROM pg_temp.public_registration_email_context_probe ORDER BY admin_email'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      return { rows, backendPid: Number(backend.backend_pid) };
    });
    const emailA = await readForPublicRegistrationEmail('admin-a@example.invalid');
    const emailB = await readForPublicRegistrationEmail('admin-b@example.invalid');
    assert.deepEqual(emailA.rows.map(row => row.registration_id), ['registration-a']);
    assert.deepEqual(emailB.rows.map(row => row.registration_id), ['registration-b']);
    assert.equal(emailA.backendPid, emailB.backendPid,
      'Email-scoped registration lookup must isolate addresses on a reused pooled backend.');

    await withPublicRegistrationEmail('admin-a@example.invalid', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const updated = await transaction.$executeRawUnsafe(
        'UPDATE pg_temp.public_registration_email_context_probe SET send_count = send_count + 1 WHERE admin_email = $1',
        'admin-a@example.invalid'
      );
      assert.equal(updated, 1, 'An email-scoped registration may update only its own send counter.');
    });

    await assert.rejects(withPublicRegistrationEmail('admin-a@example.invalid', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'UPDATE pg_temp.public_registration_email_context_probe SET admin_email = $1 WHERE admin_email = $2',
        'admin-b@example.invalid',
        'admin-a@example.invalid'
      );
    }), /row-level security/i, 'An email-scoped registration must not change its identity to another address.');

    const unscopedEmail = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_email FROM pg_temp.public_registration_email_context_probe ORDER BY admin_email'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS admin_email',
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationEmail
      );
      return { rows, adminEmail: setting.admin_email };
    });
    assert.deepEqual(unscopedEmail.rows, [],
      'Missing public registration email context must expose no rows under the synthetic RLS policy.');
    assert.ok(unscopedEmail.adminEmail === null || unscopedEmail.adminEmail === '',
      'Public registration email context must not leak to the next pooled transaction.');

    const readForPublicRegistrationChallenge = async registrationId => withPublicRegistrationChallenge(registrationId, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT registration_id, payload FROM pg_temp.public_registration_challenge_context_probe ORDER BY registration_id'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      return { rows, backendPid: Number(backend.backend_pid) };
    });
    const challengeA = await readForPublicRegistrationChallenge('registration-a');
    const challengeB = await readForPublicRegistrationChallenge('registration-b');
    assert.deepEqual(challengeA.rows.map(row => row.registration_id), ['registration-a']);
    assert.deepEqual(challengeB.rows.map(row => row.registration_id), ['registration-b']);
    assert.equal(challengeA.backendPid, challengeB.backendPid,
      'Challenge contexts must isolate exact registrations on a reused pooled backend.');

    await withPublicRegistrationChallenge('registration-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.public_registration_challenge_context_probe (registration_id, payload) VALUES ($1, $2)',
        'registration-a',
        'allowed challenge write'
      );
      const incremented = await transaction.$executeRawUnsafe(
        'UPDATE pg_temp.public_registration_challenge_context_probe SET attempts = attempts + 1 WHERE registration_id = $1 AND payload = $2',
        'registration-a',
        'A challenge'
      );
      assert.equal(incremented, 1, 'The exact registration challenge row must accept its scoped attempt update.');
    });

    await assert.rejects(withPublicRegistrationChallenge('registration-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.public_registration_challenge_context_probe (registration_id, payload) VALUES ($1, $2)',
        'registration-b',
        'cross-registration challenge write must fail'
      );
    }), /row-level security/i);

    await assert.rejects(withPublicRegistrationChallenge('registration-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'UPDATE pg_temp.public_registration_challenge_context_probe SET registration_id = $1 WHERE registration_id = $2',
        'registration-b',
        'registration-a'
      );
    }), /row-level security/i, 'A challenge must not move or rewrite another registration identity.');

    const unscopedChallenge = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT registration_id FROM pg_temp.public_registration_challenge_context_probe ORDER BY registration_id'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS registration_id',
        TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistrationChallenge
      );
      return { rows, registrationId: setting.registration_id };
    });
    assert.deepEqual(unscopedChallenge.rows, [],
      'Missing registration challenge context must expose no rows under the synthetic RLS policy.');
    assert.ok(unscopedChallenge.registrationId === null || unscopedChallenge.registrationId === '',
      'Registration challenge context must not leak to the next pooled transaction.');

    const revocationFixtureEmail = 'bootstrap-revocation-fixture@example.invalid';
    const revocationActorId = 'ci-bootstrap-revocation-actor';
    const revocationActorEmail = 'ci-bootstrap-revoker@example.invalid';
    await prisma.globalSuperAdmin.create({
      data: {
        id: revocationActorId,
        email: revocationActorEmail,
        fullName: 'CI Bootstrap Revocation Actor',
        status: 'Active',
        invitedBy: revocationActorEmail,
        invitationExpiresAt: new Date(Date.now() + 60_000),
        activatedAt: new Date(),
      },
    });
    const beforeMarker = await withGlobalAdminOtp(revocationFixtureEmail, transaction =>
      lockAndCheckBootstrapAdminRevocation(transaction, revocationFixtureEmail)
    );
    assert.equal(beforeMarker, false, 'A fresh fixture must not be considered revoked.');

    await prisma.globalAdminBootstrapRevocation.create({
      data: {
        email: revocationFixtureEmail,
        revokedById: revocationActorId,
        revokedByEmail: revocationActorEmail,
        reason: 'Disposable PostgreSQL revocation fixture',
      },
    });
    const afterMarker = await withGlobalAdminOtp(revocationFixtureEmail, transaction =>
      lockAndCheckBootstrapAdminRevocation(transaction, revocationFixtureEmail)
    );
    assert.equal(afterMarker, true, 'The canonical helper must observe a committed revocation marker.');
    // Leave these append-only fixtures in the disposable CI database. The
    // PostgreSQL service is discarded after the job; delete cleanup is forbidden.
    const readForGlobalAdminOtp = async adminEmail => withGlobalAdminOtp(adminEmail, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_email, token_hash, attempts FROM pg_temp.global_admin_otp_context_probe ORDER BY admin_email'
      );
      const [backend] = await transaction.$queryRawUnsafe('SELECT pg_backend_pid() AS backend_pid');
      return { rows, backendPid: Number(backend.backend_pid) };
    });
    const otpA = await readForGlobalAdminOtp('admin-a@example.invalid');
    const otpB = await readForGlobalAdminOtp('admin-b@example.invalid');
    assert.deepEqual(otpA.rows.map(row => row.admin_email), ['admin-a@example.invalid']);
    assert.deepEqual(otpB.rows.map(row => row.admin_email), ['admin-b@example.invalid']);
    assert.equal(otpA.backendPid, otpB.backendPid,
      'Global Admin OTP email contexts must isolate identities on a reused pooled backend.');

    await withGlobalAdminOtp('admin-a@example.invalid', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const updated = await transaction.$executeRawUnsafe(
        'UPDATE pg_temp.global_admin_otp_context_probe SET attempts = attempts + 1 WHERE admin_email = $1',
        'admin-a@example.invalid'
      );
      assert.equal(updated, 1, 'The exact Global Admin OTP email may update its own attempt counter.');
    });
    await assert.rejects(withGlobalAdminOtp('admin-a@example.invalid', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'UPDATE pg_temp.global_admin_otp_context_probe SET admin_email = $1 WHERE admin_email = $2',
        'admin-b@example.invalid',
        'admin-a@example.invalid'
      );
    }), /row-level security/i, 'Global Admin OTP scope must not move its key to another email.');

    const unscopedOtp = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_email FROM pg_temp.global_admin_otp_context_probe ORDER BY admin_email'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS admin_email',
        TENANT_CONTEXT_SETTING_NAMES.globalAdminOtp
      );
      return { rows, adminEmail: setting.admin_email };
    });
    assert.deepEqual(unscopedOtp.rows, [],
      'Missing Global Admin OTP email context must expose no rows under the synthetic RLS policy.');
    assert.ok(unscopedOtp.adminEmail === null || unscopedOtp.adminEmail === '',
      'Global Admin OTP email context must not leak to the next pooled transaction.');

    await assert.rejects(
      withGlobalAdminIdentityRegistry([], async () => null),
      /between one and 100 valid email candidates/,
      'Identity-registry context must reject an empty candidate set before opening a transaction.'
    );
    const oversizedIdentityCandidates = Array.from(
      { length: 101 },
      (_, index) => `admin-${index}@example.invalid`
    );
    await assert.rejects(
      withGlobalAdminIdentityRegistry(oversizedIdentityCandidates, async () => null),
      /between one and 100 valid email candidates/,
      'Identity-registry context must cap candidate emails before opening a transaction.'
    );

    const registryEmails = ['ADMIN-A@example.invalid', 'admin-b@example.invalid', 'invalid', 'admin-a@example.invalid'];
    const registryRows = await withGlobalAdminIdentityRegistry(registryEmails, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      return transaction.$queryRawUnsafe(
        'SELECT admin_email, label FROM pg_temp.global_admin_identity_registry_probe ORDER BY admin_email'
      );
    });
    assert.deepEqual(registryRows.map(row => row.admin_email), [
      'admin-a@example.invalid', 'admin-b@example.invalid'
    ], 'Identity-registry context must normalize, de-duplicate and restrict reads to supplied candidate emails.');

    await withGlobalAdminIdentityRegistry(['admin-a@example.invalid'], async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await assert.rejects(transaction.$executeRawUnsafe(
        'UPDATE pg_temp.global_admin_identity_registry_probe SET label = $1 WHERE admin_email = $2',
        'not permitted',
        'admin-a@example.invalid'
      ), /permission denied/i, 'Identity-registry capability must remain SELECT-only.');
    });
    const unscopedIdentityRegistry = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      const rows = await transaction.$queryRawUnsafe(
        'SELECT admin_email FROM pg_temp.global_admin_identity_registry_probe ORDER BY admin_email'
      );
      const [setting] = await transaction.$queryRawUnsafe(
        'SELECT current_setting($1, true) AS emails',
        TENANT_CONTEXT_SETTING_NAMES.globalAdminIdentityEmails
      );
      return { rows, emails: setting.emails };
    });
    assert.deepEqual(unscopedIdentityRegistry.rows, [],
      'Missing Global Admin identity-registry context must expose no rows under the synthetic RLS policy.');
    assert.ok(unscopedIdentityRegistry.emails === null || unscopedIdentityRegistry.emails === '',
      'Global Admin identity-registry context must not leak to the next pooled transaction.');

    const bootstrapMarkerForEmail = async email => withGlobalAdminOtp(email, async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      return transaction.$queryRawUnsafe(
        'SELECT email, revoked_by_id, reason FROM pg_temp.global_bootstrap_revocation_probe ORDER BY email'
      );
    });
    const bootstrapMarkerA = await bootstrapMarkerForEmail('admin-a@example.invalid');
    const bootstrapMarkerB = await bootstrapMarkerForEmail('admin-b@example.invalid');
    assert.deepEqual(bootstrapMarkerA.map(row => row.email), ['admin-a@example.invalid']);
    assert.deepEqual(bootstrapMarkerB, [],
      'Bootstrap revocation lookup through the OTP context must be exact-email only.');

    const registryBootstrapMarkers = await withGlobalAdminIdentityRegistry(
      ['admin-a@example.invalid', 'admin-b@example.invalid'],
      async transaction => {
        await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
        return transaction.$queryRawUnsafe(
          'SELECT email FROM pg_temp.global_bootstrap_revocation_probe ORDER BY email'
        );
      }
    );
    assert.deepEqual(registryBootstrapMarkers.map(row => row.email), ['admin-a@example.invalid'],
      'Reserved-email registry may only see bootstrap revocations in its candidate set.');

    await withGlobalAdmin('global-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.global_bootstrap_revocation_probe (email, revoked_by_id, reason) VALUES ($1, $2, $3)',
        'admin-b@example.invalid',
        'global-a',
        'approved operator revocation'
      );
    });
    await assert.rejects(withGlobalAdmin('global-a', async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      await transaction.$executeRawUnsafe(
        'INSERT INTO pg_temp.global_bootstrap_revocation_probe (email, revoked_by_id, reason) VALUES ($1, $2, $3)',
        'admin-c@example.invalid',
        'global-b',
        'actor identity mismatch'
      );
    }), /row-level security/i, 'Only the authenticated Global Admin context may be recorded as the revocation actor.');

    const unscopedBootstrapMarkers = await prisma.$transaction(async transaction => {
      await transaction.$executeRawUnsafe('SET LOCAL ROLE clear_tenant_context_runtime_test');
      return transaction.$queryRawUnsafe(
        'SELECT email FROM pg_temp.global_bootstrap_revocation_probe ORDER BY email'
      );
    });
    assert.deepEqual(unscopedBootstrapMarkers, [],
      'Bootstrap revocation records must remain invisible without an exact OTP or identity-registry context.');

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


test('organization and officer FOR SHARE locks serialize tenant authorization revocation', {
  skip: process.env.CI !== 'true'
}, async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required.');
  const databaseUrl = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(databaseUrl.hostname),
    'Refusing to run principal-lock tests against a remote database.');
  assert.equal(databaseUrl.pathname.slice(1), 'clear_ci');
  databaseUrl.searchParams.set('connection_limit', '2');

  const lockPrisma = new PrismaClient({ datasources: { db: { url: databaseUrl.toString() } } });
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    await lockPrisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.clear_principal_user_lock_probe');
    await lockPrisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.clear_principal_org_lock_probe');
    await lockPrisma.$executeRawUnsafe(
      'CREATE TABLE public.clear_principal_org_lock_probe (organization_id text PRIMARY KEY, status text NOT NULL)'
    );
    await lockPrisma.$executeRawUnsafe(
      'CREATE TABLE public.clear_principal_user_lock_probe (tenant_user_id text PRIMARY KEY, organization_id text NOT NULL REFERENCES public.clear_principal_org_lock_probe(organization_id), role text NOT NULL, allowed_tabs text NOT NULL, status text NOT NULL)'
    );
    await lockPrisma.$executeRawUnsafe(
      "INSERT INTO public.clear_principal_org_lock_probe VALUES ('org-a', 'Active')"
    );
    await lockPrisma.$executeRawUnsafe(
      "INSERT INTO public.clear_principal_user_lock_probe VALUES ('officer-a', 'org-a', 'admin', 'tab-overview', 'Active')"
    );

    async function assertRevocationWaits(mutationSql, values) {
      let releaseHolder;
      let signalHolderReady;
      let signalUpdateStarted;
      const holdSignal = new Promise(resolve => { releaseHolder = resolve; });
      const readySignal = new Promise(resolve => { signalHolderReady = resolve; });
      const updateSignal = new Promise(resolve => { signalUpdateStarted = resolve; });
      let holderTransaction;
      let updaterPromise;
      let updaterPid;

      const holderPromise = lockPrisma.$transaction(async tx => {
        holderTransaction = tx;
        const organizationRows = await tx.$queryRawUnsafe(
          'SELECT organization_id FROM public.clear_principal_org_lock_probe WHERE organization_id = $1 FOR SHARE',
          'org-a'
        );
        assert.equal(organizationRows.length, 1);
        const officerRows = await tx.$queryRawUnsafe(
          'SELECT tenant_user_id FROM public.clear_principal_user_lock_probe WHERE tenant_user_id = $1 AND organization_id = $2 AND status = $3 FOR SHARE',
          'officer-a', 'org-a', 'Active'
        );
        assert.equal(officerRows.length, 1);
        signalHolderReady();
        await holdSignal;
      }, { maxWait: 10_000, timeout: 15_000 });

      try {
        await readySignal;
        updaterPromise = lockPrisma.$transaction(async tx => {
          const pidRows = await tx.$queryRawUnsafe('SELECT pg_backend_pid() AS pid');
          updaterPid = Number(pidRows[0].pid);
          signalUpdateStarted();
          return tx.$executeRawUnsafe(mutationSql, ...values);
        }, { maxWait: 10_000, timeout: 15_000 });

        await updateSignal;
        let waitingOnLock = false;
        for (let attempt = 0; attempt < 50; attempt++) {
          const activity = await holderTransaction.$queryRawUnsafe(
            'SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1',
            updaterPid,
          );
          if (activity[0]?.wait_event_type === 'Lock') {
            waitingOnLock = true;
            break;
          }
          await delay(20);
        }
        assert.equal(waitingOnLock, true,
          'Concurrent tenant membership/lifecycle revocation must wait for the protected transaction.');
        releaseHolder();
        await holderPromise;
        assert.equal(await updaterPromise, 1);
      } catch (error) {
        releaseHolder();
        await holderPromise.catch(() => {});
        await updaterPromise?.catch(() => {});
        throw error;
      }
    }

    await assertRevocationWaits(
      "UPDATE public.clear_principal_user_lock_probe SET status = 'Inactive' WHERE tenant_user_id = $1",
      ['officer-a']
    );
    await lockPrisma.$executeRawUnsafe(
      "UPDATE public.clear_principal_user_lock_probe SET status = 'Active' WHERE tenant_user_id = 'officer-a'"
    );
    await assertRevocationWaits(
      "UPDATE public.clear_principal_user_lock_probe SET allowed_tabs = 'tab-viewer' WHERE tenant_user_id = $1",
      ['officer-a']
    );
    await lockPrisma.$executeRawUnsafe(
      "UPDATE public.clear_principal_user_lock_probe SET allowed_tabs = 'tab-overview' WHERE tenant_user_id = 'officer-a'"
    );
    await assertRevocationWaits(
      "UPDATE public.clear_principal_org_lock_probe SET status = 'Inactive' WHERE organization_id = $1",
      ['org-a']
    );
    // Restore an active organization after the preceding tenant-user lifecycle
    // case; the Global Admin test independently holds its admin/org locks.
    await lockPrisma.$executeRawUnsafe(
      "UPDATE public.clear_principal_org_lock_probe SET status = 'Active' WHERE organization_id = 'org-a'"
    );
    await lockPrisma.$executeRawUnsafe(
      'CREATE TABLE public.clear_principal_global_lock_probe (global_admin_id text PRIMARY KEY, email text NOT NULL, status text NOT NULL, session_version integer NOT NULL)'
    );
    await lockPrisma.$executeRawUnsafe(
      "INSERT INTO public.clear_principal_global_lock_probe VALUES ('global-a', 'global@example.invalid', 'Active', 1)"
    );

    async function assertGlobalAdminRevocationWaits(mutationSql, values) {
      let releaseHolder;
      let signalHolderReady;
      let signalUpdateStarted;
      const holdSignal = new Promise(resolve => { releaseHolder = resolve; });
      const readySignal = new Promise(resolve => { signalHolderReady = resolve; });
      const updateSignal = new Promise(resolve => { signalUpdateStarted = resolve; });
      let holderTransaction;
      let updaterPromise;
      let updaterPid;

      const holderPromise = lockPrisma.$transaction(async tx => {
        holderTransaction = tx;
        const adminRows = await tx.$queryRawUnsafe(
          'SELECT global_admin_id FROM public.clear_principal_global_lock_probe WHERE global_admin_id = $1 AND status = $2 FOR SHARE',
          'global-a', 'Active'
        );
        assert.equal(adminRows.length, 1);
        const organizationRows = await tx.$queryRawUnsafe(
          'SELECT organization_id FROM public.clear_principal_org_lock_probe WHERE organization_id = $1 AND status = $2 FOR SHARE',
          'org-a', 'Active'
        );
        assert.equal(organizationRows.length, 1);
        signalHolderReady();
        await holdSignal;
      }, { maxWait: 10_000, timeout: 15_000 });

      try {
        await readySignal;
        updaterPromise = lockPrisma.$transaction(async tx => {
          const pidRows = await tx.$queryRawUnsafe('SELECT pg_backend_pid() AS pid');
          updaterPid = Number(pidRows[0].pid);
          signalUpdateStarted();
          return tx.$executeRawUnsafe(mutationSql, ...values);
        }, { maxWait: 10_000, timeout: 15_000 });

        await updateSignal;
        let waitingOnLock = false;
        for (let attempt = 0; attempt < 50; attempt++) {
          const activity = await holderTransaction.$queryRawUnsafe(
            'SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1',
            updaterPid,
          );
          if (activity[0]?.wait_event_type === 'Lock') {
            waitingOnLock = true;
            break;
          }
          await delay(20);
        }
        assert.equal(waitingOnLock, true,
          'Global Admin session or organization revocation must wait on the global-first principal locks.');
        releaseHolder();
        await holderPromise;
        assert.equal(await updaterPromise, 1);
      } catch (error) {
        releaseHolder();
        await holderPromise.catch(() => {});
        await updaterPromise?.catch(() => {});
        throw error;
      }
    }

    await assertGlobalAdminRevocationWaits(
      'UPDATE public.clear_principal_global_lock_probe SET session_version = session_version + 1 WHERE global_admin_id = $1',
      ['global-a']
    );
    await lockPrisma.$executeRawUnsafe(
      "UPDATE public.clear_principal_org_lock_probe SET status = 'Active' WHERE organization_id = 'org-a'"
    );
    await assertGlobalAdminRevocationWaits(
      "UPDATE public.clear_principal_org_lock_probe SET status = 'Inactive' WHERE organization_id = $1",
      ['org-a']
    );
  } finally {
    await lockPrisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.clear_principal_global_lock_probe').catch(() => {});
    await lockPrisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.clear_principal_user_lock_probe').catch(() => {});
    await lockPrisma.$executeRawUnsafe('DROP TABLE IF EXISTS public.clear_principal_org_lock_probe').catch(() => {});
    await lockPrisma.$disconnect();
  }
});


test('Global Mobile tenant reads require the exact live session and isolate the selected organization', {
  skip: process.env.CI !== 'true'
}, async () => {
  assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required.');
  const databaseUrl = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(databaseUrl.hostname),
    'Refusing Global Mobile tenant tests against a remote database.');
  assert.equal(databaseUrl.pathname.slice(1), 'clear_ci');
  databaseUrl.searchParams.set('connection_limit', '1');

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl.toString() } } });
  const suffix = Math.random().toString(36).slice(2, 12);
  const sessionTable = 'clear_global_mobile_session_' + suffix;
  const organizationTable = 'clear_global_mobile_org_' + suffix;
  const dataTable = 'clear_global_mobile_data_' + suffix;
  const quoteIdentifier = value => '"' + value + '"';
  const runTransaction = callback =>
    prisma.$transaction(callback, { maxWait: 10_000, timeout: 15_000 });
  const withGlobalAdmin = (adminId, operation) =>
    withTransactionLocalGlobalAdminContext(runTransaction, adminId, operation);

  try {
    const existingRole = await prisma.$queryRawUnsafe(
      'SELECT 1 FROM pg_roles WHERE rolname = $1',
      'clear_tenant_context_runtime_test'
    );
    if (existingRole.length === 0) {
      await prisma.$executeRawUnsafe(
        'CREATE ROLE clear_tenant_context_runtime_test NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT'
      );
    }
    await prisma.$executeRawUnsafe(
      'ALTER ROLE clear_tenant_context_runtime_test NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT'
    );

    await prisma.$executeRawUnsafe(
      `CREATE TABLE public.${quoteIdentifier(sessionTable)} (
        session_id text PRIMARY KEY,
        admin_id text NOT NULL,
        admin_email text NOT NULL,
        admin_version integer NOT NULL,
        revoked_at timestamptz,
        expires_at timestamptz NOT NULL
      )`
    );
    await prisma.$executeRawUnsafe(
      `CREATE TABLE public.${quoteIdentifier(organizationTable)} (
        id text PRIMARY KEY,
        subdomain text NOT NULL UNIQUE
      )`
    );
    await prisma.$executeRawUnsafe(
      `CREATE TABLE public.${quoteIdentifier(dataTable)} (
        admin_id text NOT NULL,
        organization_id text NOT NULL,
        payload text NOT NULL
      )`
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO public.${quoteIdentifier(sessionTable)}
        (session_id, admin_id, admin_email, admin_version, revoked_at, expires_at)
       VALUES
        ('mobile-a', 'global-a', 'admin-a@example.invalid', 7, NULL, CURRENT_TIMESTAMP + INTERVAL '1 hour'),
        ('mobile-b', 'global-b', 'admin-b@example.invalid', 4, NULL, CURRENT_TIMESTAMP + INTERVAL '1 hour'),
        ('mobile-revoked', 'global-a', 'admin-a@example.invalid', 7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '1 hour'),
        ('mobile-expired', 'global-a', 'admin-a@example.invalid', 7, NULL, CURRENT_TIMESTAMP - INTERVAL '1 second'),
        ('mobile-old-version', 'global-a', 'admin-a@example.invalid', 6, NULL, CURRENT_TIMESTAMP + INTERVAL '1 hour')`
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO public.${quoteIdentifier(organizationTable)} (id, subdomain)
       VALUES ('org-a-id', 'org-a'), ('org-b-id', 'org-b')`
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO public.${quoteIdentifier(dataTable)} (admin_id, organization_id, payload)
       VALUES
        ('global-a', 'org-a-id', 'A admin / A organization'),
        ('global-a', 'org-b-id', 'A admin / B organization'),
        ('global-b', 'org-a-id', 'B admin / A organization'),
        ('global-b', 'org-b-id', 'B admin / B organization')`
    );
    await prisma.$executeRawUnsafe(
      `GRANT SELECT ON public.${quoteIdentifier(dataTable)} TO clear_tenant_context_runtime_test`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE public.${quoteIdentifier(dataTable)} ENABLE ROW LEVEL SECURITY`
    );
    await prisma.$executeRawUnsafe(
      `ALTER TABLE public.${quoteIdentifier(dataTable)} FORCE ROW LEVEL SECURITY`
    );
    await prisma.$executeRawUnsafe(
      `CREATE POLICY ${quoteIdentifier('clear_global_mobile_policy_' + suffix)}
       ON public.${quoteIdentifier(dataTable)}
       FOR SELECT
       USING (
         admin_id = NULLIF(current_setting('app.current_global_admin_id', true), '')
         AND organization_id = NULLIF(current_setting('app.current_organization_id', true), '')
       )`
    );

    async function readGlobalTenant({ adminId, email, version, sessionId, subdomain }) {
      return withGlobalAdmin(adminId, async transaction => {
        const sessions = await transaction.$queryRawUnsafe(
          `SELECT session_id FROM public.${quoteIdentifier(sessionTable)}
           WHERE session_id = $1
             AND admin_id = $2
             AND LOWER(admin_email) = $3
             AND admin_version = $4
             AND revoked_at IS NULL
             AND expires_at > CURRENT_TIMESTAMP
           FOR SHARE`,
          sessionId, adminId, email.toLowerCase(), version
        );
        if (sessions.length !== 1) {
          throw new Error('global mobile session is not active for this administrator generation');
        }

        const organizations = await transaction.$queryRawUnsafe(
          `SELECT id FROM public.${quoteIdentifier(organizationTable)}
           WHERE subdomain = $1
           FOR SHARE`,
          subdomain
        );
        if (organizations.length !== 1) {
          throw new Error('requested organization is unavailable');
        }

        return withTransactionLocalTenantContext(
          async callback => callback(transaction),
          organizations[0].id,
          TENANT_CONTEXT_SETTING_NAMES.organization,
          async scopedTransaction => {
            await scopedTransaction.$executeRawUnsafe(
              'SET LOCAL ROLE clear_tenant_context_runtime_test'
            );
            return scopedTransaction.$queryRawUnsafe(
              `SELECT payload FROM public.${quoteIdentifier(dataTable)} ORDER BY payload`
            );
          }
        );
      });
    }

    const organizationA = await readGlobalTenant({
      adminId: 'global-a', email: 'ADMIN-A@example.invalid', version: 7,
      sessionId: 'mobile-a', subdomain: 'org-a',
    });
    assert.deepEqual(organizationA.map(row => row.payload), ['A admin / A organization']);

    // A Global Super Admin may deliberately inspect another tenant, but the
    // requested Organization context still limits that response to one tenant.
    const organizationB = await readGlobalTenant({
      adminId: 'global-a', email: 'admin-a@example.invalid', version: 7,
      sessionId: 'mobile-a', subdomain: 'org-b',
    });
    assert.deepEqual(organizationB.map(row => row.payload), ['A admin / B organization']);

    for (const sessionId of ['mobile-b', 'mobile-revoked', 'mobile-expired', 'mobile-old-version']) {
      await assert.rejects(
        readGlobalTenant({
          adminId: 'global-a', email: 'admin-a@example.invalid', version: 7,
          sessionId, subdomain: 'org-a',
        }),
        /global mobile session is not active/
      );
    }
    await assert.rejects(
      readGlobalTenant({
        adminId: 'global-a', email: 'admin-a@example.invalid', version: 7,
        sessionId: 'mobile-a', subdomain: 'missing-org',
      }),
      /requested organization is unavailable/
    );
  } finally {
    await prisma.$executeRawUnsafe(
      `DROP TABLE IF EXISTS public.${quoteIdentifier(dataTable)}`
    ).catch(() => {});
    await prisma.$executeRawUnsafe(
      `DROP TABLE IF EXISTS public.${quoteIdentifier(organizationTable)}`
    ).catch(() => {});
    await prisma.$executeRawUnsafe(
      `DROP TABLE IF EXISTS public.${quoteIdentifier(sessionTable)}`
    ).catch(() => {});
    await prisma.$disconnect();
  }
});
