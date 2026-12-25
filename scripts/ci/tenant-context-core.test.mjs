import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TENANT_CONTEXT_SETTING_NAMES,
  GLOBAL_ADMIN_CONTEXT_SETTING_NAME,
  withTransactionLocalTenantContext,
  withTransactionLocalGlobalAdminContext,
  setTransactionLocalOrganizationGroupProvisioningContext,
  ORGANIZATION_GROUP_PROVISIONING_INTENT
} from '../../lib/tenant-context-core.ts';

function createFakeTransaction(configuredValue = 'org-a') {
  const calls = [];
  let currentValue = null;
  const transaction = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('set_config')) {
        currentValue = configuredValue;
        return [{ tenant_id: configuredValue }];
      }
      return [{ tenant_id: currentValue }];
    }
  };
  return { transaction, calls };
}

test('binds public organization registration context as a separate transaction-local setting', async () => {
  const fake = createFakeTransaction('registration-123');
  let receivedTransaction;
  const result = await withTransactionLocalTenantContext(
    async work => work(fake.transaction),
    ' registration-123 ',
    TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistration,
    async transaction => {
      receivedTransaction = transaction;
      return 'verified-registration';
    }
  );
  assert.equal(result, 'verified-registration');
  assert.equal(receivedTransaction, fake.transaction);
  assert.deepEqual(fake.calls, [
    {
      sql: 'SELECT set_config($1, $2, true) AS tenant_id',
      values: ['app.current_public_organization_registration_id', 'registration-123']
    },
    {
      sql: 'SELECT current_setting($1, true) AS tenant_id',
      values: ['app.current_public_organization_registration_id']
    }
  ]);
});

test('public registration provisioning compares all submitted tenant fields to its locked registration row', async () => {
  const { readFileSync } = await import('node:fs');
  const helper = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../../lib/provisioning/core.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../app/api/public/organization-registration/verify/route.ts', import.meta.url), 'utf8');
  assert.ok(helper.includes('withVerifiedPublicOrganizationRegistrationTransaction'));
  assert.ok(helper.includes('FOR SHARE'));
  assert.ok(helper.includes('verifiedAt.getTime()'));
  assert.ok(helper.includes('registration.attempts > 5'));
  assert.ok(core.includes("if ('registrationId' in authority)"));
  assert.ok(core.includes("actor !== 'PUBLIC_VERIFIED_REGISTRATION'"));
  for (const field of ['organizationName', 'subdomain', 'type', 'adminName', 'adminEmail', 'academicYear', 'calendarMode']) {
    assert.ok(core.includes('registration.' + field), 'Verified public registration must match ' + field);
  }
  assert.ok(core.includes('withGlobalAdminContextTransaction(authority, provisionInTransaction'));
  assert.ok(route.includes('registrationId: id'));
  assert.ok(route.includes('verifiedAt: lockTime'));
  assert.ok(!route.includes('withGlobalAdminContextTransaction'));
});

test('binds organization group context as a separate transaction-local setting', async () => {
  const fake = createFakeTransaction('group-a');
  let receivedTransaction;
  const result = await withTransactionLocalTenantContext(
    async work => work(fake.transaction),
    ' group-a ',
    TENANT_CONTEXT_SETTING_NAMES.organizationGroup,
    async transaction => {
      receivedTransaction = transaction;
      return 'read-only-group';
    }
  );
  assert.equal(result, 'read-only-group');
  assert.equal(receivedTransaction, fake.transaction);
  assert.deepEqual(fake.calls, [
    {
      sql: 'SELECT set_config($1, $2, true) AS tenant_id',
      values: ['app.current_organization_group', 'group-a']
    },
    {
      sql: 'SELECT current_setting($1, true) AS tenant_id',
      values: ['app.current_organization_group']
    }
  ]);
});

test('child provisioning intent binds and verifies exact parent, group and child UUID', async () => {
  const parentOrganizationId = '11111111-1111-4111-8111-111111111111';
  const childOrganizationId = '22222222-2222-4222-8222-222222222222';
  const calls = [];
  const settings = new Map();
  const transaction = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('current_setting') && values[0] === TENANT_CONTEXT_SETTING_NAMES.organization) {
        return [{ parent_organization_id: parentOrganizationId }];
      }
      if (sql.includes('set_config')) {
        settings.set(values[0], values[1]);
        return [{ setting_value: values[1] }];
      }
      if (sql.includes('current_setting')) {
        return [{ setting_value: settings.get(values[0]) ?? null }];
      }
      throw new Error('Unexpected test SQL');
    }
  };

  await setTransactionLocalOrganizationGroupProvisioningContext(transaction, {
    parentOrganizationId,
    schoolGroup: 'group-a',
    childOrganizationId,
  });

  assert.equal(settings.get('app.current_organization_group'), 'group-a');
  assert.equal(settings.get('app.current_organization_group_parent_id'), parentOrganizationId);
  assert.equal(settings.get('app.current_organization_group_child_id'), childOrganizationId);
  assert.equal(settings.get('app.current_organization_group_write_intent'), ORGANIZATION_GROUP_PROVISIONING_INTENT);
  assert.equal(calls.length, 9, 'Verify the active parent and each bound setting before continuing.');
  for (const call of calls.slice(1)) {
    assert.ok(!call.sql.includes('group-a') && !call.sql.includes(parentOrganizationId) &&
      !call.sql.includes(childOrganizationId), 'Tenant claims must remain bound parameters.');
  }
});

test('child provisioning intent requires the verified parent organization context', async () => {
  const calls = [];
  const transaction = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('current_setting')) {
        return [{ parent_organization_id: '00000000-0000-4000-8000-000000000001' }];
      }
      return [{ setting_value: values[1] }];
    }
  };

  await assert.rejects(
    setTransactionLocalOrganizationGroupProvisioningContext(transaction, {
      parentOrganizationId: '00000000-0000-4000-8000-000000000002',
      schoolGroup: 'fcu-group',
      childOrganizationId: '00000000-0000-4000-8000-000000000003',
    }),
    /must match the verified parent organization context/
  );
  assert.equal(calls.length, 1, 'No group/write-intent setting may be installed for a mismatched parent.');
});

test('child provisioning intent requires a server-generated child UUID', async () => {
  let calls = 0;
  const transaction = {
    async $queryRawUnsafe() {
      calls++;
      return [{ parent_organization_id: '00000000-0000-4000-8000-000000000001' }];
    }
  };
  await assert.rejects(
    setTransactionLocalOrganizationGroupProvisioningContext(transaction, {
      parentOrganizationId: '00000000-0000-4000-8000-000000000001',
      schoolGroup: 'fcu-group',
      childOrganizationId: 'client-controlled-id',
    }),
    /valid parent organization, child organization UUID/
  );
  assert.equal(calls, 0, 'Invalid IDs must be rejected before any PostgreSQL query.');
});

test('rejects empty tenant identifiers before opening a transaction', async () => {
  let opened = false;
  await assert.rejects(
    withTransactionLocalTenantContext(
      async work => {
        opened = true;
        return work(createFakeTransaction().transaction);
      },
      '  ',
      TENANT_CONTEXT_SETTING_NAMES.organization,
      async () => 'unreachable'
    ),
    /non-empty tenant identifier/
  );
  assert.equal(opened, false);
});

test('binds organization context and runs the operation on the same transaction client', async () => {
  const fake = createFakeTransaction('org-a');
  let receivedTransaction;
  const result = await withTransactionLocalTenantContext(
    async work => work(fake.transaction),
    ' org-a ',
    TENANT_CONTEXT_SETTING_NAMES.organization,
    async transaction => {
      receivedTransaction = transaction;
      return 'completed';
    }
  );

  assert.equal(result, 'completed');
  assert.equal(receivedTransaction, fake.transaction);
  assert.deepEqual(fake.calls, [
    {
      sql: 'SELECT set_config($1, $2, true) AS tenant_id',
      values: ['app.current_organization_id', 'org-a']
    },
    {
      sql: 'SELECT current_setting($1, true) AS tenant_id',
      values: ['app.current_organization_id']
    }
  ]);
  assert.equal(fake.calls.some(call => call.sql.includes('org-a')), false);
});

test('fails closed when PostgreSQL does not confirm the requested organization', async () => {
  const fake = createFakeTransaction('org-b');
  let operationCalled = false;
  await assert.rejects(
    withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      'org-a',
      TENANT_CONTEXT_SETTING_NAMES.organization,
      async () => {
        operationCalled = true;
      }
    ),
    /did not confirm/
  );
  assert.equal(operationCalled, false);
});

test('rejects an unsupported context setting', async () => {
  let opened = false;
  await assert.rejects(
    withTransactionLocalTenantContext(
      async work => {
        opened = true;
        return work(createFakeTransaction().transaction);
      },
      'org-a',
      'app.untrusted_setting',
      async () => 'unreachable'
    ),
    /Unsupported transaction-local/
  );
  assert.equal(opened, false);
});


test('public organization registration uses a one-use verified context, not Global Super Admin authority', async () => {
  const { readFileSync } = await import('node:fs');
  const wrapper = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../../lib/provisioning/core.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../app/api/public/organization-registration/verify/route.ts', import.meta.url), 'utf8');
  const helperStart = wrapper.indexOf('export function withVerifiedPublicOrganizationRegistrationTransaction');
  const helperEnd = wrapper.indexOf('\nexport type GlobalAdminTransactionPrincipal', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = wrapper.slice(helperStart, helperEnd);
  assert.ok(helper.includes('PUBLIC_ORG_REGISTRATION_ENABLED'));
  assert.ok(helper.includes('withTransactionLocalTenantContext'));
  assert.ok(helper.includes('TENANT_CONTEXT_SETTING_NAMES.publicOrganizationRegistration'));
  assert.ok(helper.includes('FOR SHARE'));
  assert.ok(helper.includes('verifiedAt,'));
  assert.ok(helper.includes('expiresAt: { gt: new Date() }'));
  assert.ok(helper.includes('registration.attempts > 5'));
  assert.ok(core.includes('withVerifiedPublicOrganizationRegistrationTransaction'));
  assert.ok(core.includes("actor !== 'PUBLIC_VERIFIED_REGISTRATION'"));
  assert.ok(core.includes('registration.organizationName'));
  assert.ok(core.includes('registration.adminEmail'));
  assert.ok(core.includes('withGlobalAdminContextTransaction(authority'));
  assert.ok(route.includes('registrationId: id'));
  assert.ok(route.includes('verifiedAt: lockTime'));
  assert.ok(!route.includes('withGlobalAdminContextTransaction'));
});

test('global administrator context is bound and verified on the same transaction client', async () => {
  const calls = [];
  let currentValue = null;
  const transaction = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('set_config')) {
        currentValue = values[1];
        return [{ global_admin_id: currentValue }];
      }
      return [{ global_admin_id: currentValue }];
    }
  };
  let receivedTransaction;
  const result = await withTransactionLocalGlobalAdminContext(
    async work => work(transaction),
    ' global-admin-123 ',
    async tx => {
      receivedTransaction = tx;
      return 'completed';
    }
  );
  assert.equal(result, 'completed');
  assert.equal(receivedTransaction, transaction);
  assert.deepEqual(calls, [
    {
      sql: 'SELECT set_config($1, $2, true) AS global_admin_id',
      values: [GLOBAL_ADMIN_CONTEXT_SETTING_NAME, 'global-admin-123']
    },
    {
      sql: 'SELECT current_setting($1, true) AS global_admin_id',
      values: [GLOBAL_ADMIN_CONTEXT_SETTING_NAME]
    }
  ]);
});

test('global administrator context fails closed when PostgreSQL does not confirm identity', async () => {
  const transaction = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('set_config')) return [{ global_admin_id: 'different-admin' }];
      return [{ global_admin_id: null }];
    }
  };
  let operationCalled = false;
  await assert.rejects(
    withTransactionLocalGlobalAdminContext(
      async work => work(transaction),
      'global-admin-123',
      async () => { operationCalled = true; }
    ),
    /did not confirm/
  );
  assert.equal(operationCalled, false);
});

test('global administrator control-plane transactions revalidate and lock the principal before mutations', async () => {
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../../app/dashboard/provisions/super-admin-actions.ts', import.meta.url), 'utf8');
  const provisionActions = readFileSync(new URL('../../app/dashboard/provisions/actions.ts', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../../lib/provisioning/core.ts', import.meta.url), 'utf8');

  const helperStart = context.indexOf('export function withGlobalAdminContextTransaction');
  const helperEnd = context.indexOf('\n}', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = context.slice(helperStart, helperEnd);
  assert.ok(helper.includes('withTransactionLocalGlobalAdminContext'));
  assert.ok(helper.includes('FOR SHARE'));
  assert.ok(helper.includes('row.status !== \'Active\''));
  assert.ok(helper.includes('row.sessionVersion !== sessionVersion'));
  assert.ok(helper.includes('row.email.trim().toLowerCase() !== email'));
  assert.ok(helper.includes('isConfiguredBootstrapAdminEmail(email)'));
  assert.ok(helper.includes('isSuperAdminEmail(email)'));
  assert.ok(helper.includes('sessionVersion !== 1'));

  const principalStart = actions.indexOf('function globalAdminPrincipal');
  const principalEnd = actions.indexOf('\n}', principalStart);
  const principal = actions.slice(principalStart, principalEnd);
  assert.ok(principal.includes('actor?.globalAdminId'));
  assert.ok(principal.includes('actor?.globalAdminVersion'));
  assert.ok(!principal.includes('actor?.id ||'));
  assert.ok(!principal.includes('globalAdminVersion ?? 1'));

  const verifiedStart = provisionActions.indexOf('async function verifiedSuperAdmin');
  const verifiedEnd = provisionActions.indexOf('\n}', verifiedStart);
  const verified = provisionActions.slice(verifiedStart, verifiedEnd);
  assert.ok(verified.includes('(user as any).globalAdminId'));
  assert.ok(verified.includes('(user as any).globalAdminVersion'));
  assert.ok(!verified.includes('user.id ||'));
  assert.ok(!verified.includes('globalAdminVersion ?? 1'));

  for (const action of ['inviteGlobalAdmin', 'renewGlobalAdminInvitation', 'updateGlobalAdminStatus']) {
    assert.ok(actions.includes('export async function ' + action));
  }
  assert.ok((actions.match(/withGlobalAdminContextTransaction\(/g) || []).length >= 3);
  for (const operation of ['provisionEntityWithTierCore', 'updateOrganizationTierCore', 'updateOrganizationStatusCore', 'updateOrganizationSchoolGroupCore']) {
    assert.ok(core.includes('export async function ' + operation));
  }
  assert.equal((core.match(/withGlobalAdminContextTransaction\(globalPrincipal/g) || []).length, 3);
  assert.ok(core.includes('isolationLevel: Prisma.TransactionIsolationLevel.Serializable'));
});

test('mobile roster changes install tenant context and revalidate officer permission in the existing transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const helper = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const writer = readFileSync(new URL('../../lib/mobile/student-roster-write.ts', import.meta.url), 'utf8');
  assert.ok(helper.includes('withOrganizationPrincipalContextInTransaction'));
  assert.ok(helper.includes('contextualTransaction.tenantUser.findFirst'));
  assert.ok(helper.includes('hasTabAccess(officer.role, officer.allowedTabs, principal.requiredTab)'));
  assert.ok(writer.includes("requiredTab: 'tab-students'"));
  assert.ok(writer.includes('withOrganizationPrincipalContextInTransaction(rawTransaction'));
  assert.ok(writer.includes('TransactionIsolationLevel.Serializable'));
});


test('shared mobile tenant read models use transaction-local organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/mobile/data.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withOrganizationContextTransaction'));
  assert.ok(source.includes('tx.fundTransfer.findMany'));
  assert.ok(source.includes('tx.collection.findMany'));
  assert.ok(source.includes('tx.student.findMany'));
  assert.ok(source.includes('tx.collectionSetup.findMany'));
  assert.ok(source.includes('tx.onlineRemittance.findFirst'));
  assert.ok(!source.includes('prisma.collection.findMany'));
  assert.ok(!source.includes('prisma.student.findMany'));
  assert.ok(!source.includes('prisma.collectionSetup.findMany'));
});


test('mobile dashboard financial calculations and companion reads share one organization transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const financials = readFileSync(new URL('../../lib/financials.ts', import.meta.url), 'utf8');
  const data = readFileSync(new URL('../../lib/mobile/data.ts', import.meta.url), 'utf8');
  assert.ok(financials.includes('db: Prisma.TransactionClient = prisma'));
  assert.ok(financials.includes('db.collection.findMany'));
  assert.ok(financials.includes('getPeriodLedger(db, organizationId, ay, term)'));
  assert.ok(!financials.includes('prisma.collection.findMany'));
  const dashboard = data.slice(data.indexOf('export async function dashboardSummary'), data.indexOf('export async function remittanceDetail'));
  assert.ok(dashboard.includes('withOrganizationContextTransaction'));
  assert.ok(dashboard.includes('computeDepartmentFinancials(org.id, ay, term, tx)'));
  assert.ok(dashboard.includes('tx.onlineRemittance.findMany'));
  assert.ok(dashboard.includes('tx.collection.findMany'));
  assert.ok(dashboard.includes('tx.penalty.findMany'));
});


test('mobile bearer session bootstrap is narrow and membership is revalidated in organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/mobile/session.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('select: {'));
  assert.ok(source.includes('organizationId: true'));
  assert.ok(source.includes('withOrganizationContextTransaction('));
  assert.ok(source.includes('tx.mobileSession.findFirst'));
  assert.ok(source.includes('tx.tenantUser'));
  assert.ok(source.includes('tx.organization'));
  assert.ok(source.includes('hasTabAccess(officer.role, officer.allowedTabs, tab)'));
  const transactionLookup = source.indexOf('tx.mobileSession.findFirst');
  const relationInclude = source.indexOf('include: { TenantUser: true, Organization: true }');
  assert.ok(transactionLookup >= 0 && relationInclude > transactionLookup);
});


test('native mobile payment preflight uses verified organization transaction context', async () => {
  const { readFileSync } = await import('node:fs');
  const route = readFileSync(new URL('../../app/api/mobile/orgs/[org]/payments/route.ts', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../../lib/financial/authorized-payment.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(route.includes('tx.student.findFirst'));
  assert.ok(route.includes('tx.collectionSetup.findFirst'));
  assert.ok(route.includes('tx.paymentRequest.findUnique'));
  assert.ok(!route.includes('prisma.student'));
  assert.ok(!route.includes('prisma.collectionSetup'));
  assert.ok(!route.includes('prisma.paymentRequest'));
  assert.ok(route.includes('{ id: org.id, subdomain: org.subdomain }'));
  assert.ok(core.includes('trustedOrganization: { id: string; subdomain: string }'));
  assert.ok(core.includes('trustedOrganization.subdomain !== cleanDepartment'));
});

test('mobile remittance detail delegates tenant reads to the shared context-scoped data helper', async () => {
  const { readFileSync } = await import('node:fs');
  const route = readFileSync(new URL('../../app/api/mobile/orgs/[org]/remittances/[id]/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('remittanceDetail(org, id)'));
  assert.ok(!route.includes('prisma.onlineRemittance'));
});


test('shared payment engine requires server-verified organization scope and has no root organization lookup', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/financial/authorized-payment.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('trustedOrganization: { id: string; subdomain: string }'));
  assert.ok(source.includes('trustedOrganization.subdomain !== cleanDepartment'));
  assert.ok(source.includes('const org = { id: trustedOrganization.id }'));
  assert.ok(!source.includes('prisma.organization'));
});

test('mobile remittance detail remains limited to the current active accounting period', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/mobile/data.ts', import.meta.url), 'utf8');
  const block = source.slice(source.indexOf('export async function remittanceDetail'));
  assert.ok(block.includes('academicYear: org.activeAy'));
  assert.ok(block.includes('term: org.activeTerm'));
});


test('web student payment preview uses the permission-guard organization and context transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/(protected)/collections/actions.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withOrganizationContextTransaction(organizationId'));
  assert.ok(source.includes('tx.student.findFirst'));
  assert.ok(source.includes('tx.collection.findMany'));
  assert.ok(!source.includes('prisma.student'));
  assert.ok(!source.includes('prisma.collection'));
  assert.ok(source.includes('id: String(officer.organizationId)'));
});

test('mobile pending remittance list uses the shared organization context wrapper', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/api/mobile/orgs/[org]/remittances/pending/route.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(source.includes('tx.onlineRemittance.findMany'));
  assert.ok(!source.includes('prisma.onlineRemittance'));
});


test('mobile academic calendar reads and serializable writes use verified organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/api/mobile/orgs/[org]/academic-calendar/route.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(source.includes('withOrganizationPrincipalContextInTransaction(transaction'));
  assert.ok(source.includes("requiredTab: 'tab-setup'"));
  assert.ok(source.includes('tx.academicPeriodConfig.upsert'));
  assert.ok(source.includes('TransactionIsolationLevel.Serializable'));
  assert.ok(!source.includes('prisma.academicPeriodConfig'));
});

test('mobile report signatory reads and writes use verified organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/api/mobile/orgs/[org]/report-signatories/route.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(source.includes('withOrganizationPrincipalContextInTransaction(transaction'));
  assert.ok(source.includes("requiredTab:'tab-report'"));
  assert.ok(source.includes('tx.signatory.deleteMany'));
  assert.ok(source.includes('tx.signatory.createMany'));
  assert.ok(source.includes('TransactionIsolationLevel.Serializable'));
});

test('mobile officer status and manage actions revalidate the administrator tab in transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const status = readFileSync(new URL('../../app/api/mobile/orgs/[org]/users/route.ts', import.meta.url), 'utf8');
  const manage = readFileSync(new URL('../../app/api/mobile/orgs/[org]/users/manage/route.ts', import.meta.url), 'utf8');
  assert.ok(status.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(status.includes('withOrganizationPrincipalContextInTransaction(transaction'));
  assert.ok(manage.includes('withOrganizationPrincipalContextInTransaction(transaction'));
  assert.ok(status.includes("requiredTab:'tab-users'"));
  assert.ok(manage.includes("requiredTab:'tab-users'"));
  assert.ok(!status.includes('prisma.tenantUser'));
  assert.ok(!manage.includes('await isReservedGlobalAdminEmail(current.email)'));
});


test('mobile portal and setup summaries use transaction-local organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const portal = readFileSync(new URL('../../app/api/mobile/orgs/[org]/portal/route.ts', import.meta.url), 'utf8');
  const setup = readFileSync(new URL('../../app/api/mobile/orgs/[org]/setup-review/route.ts', import.meta.url), 'utf8');
  assert.ok(portal.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(portal.includes('tx.student.count'));
  assert.ok(portal.includes('tx.tenantUser.count'));
  assert.ok(!portal.includes('prisma.student'));
  assert.ok(setup.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(setup.includes('tx.academicPeriodConfig.findUnique'));
  assert.ok(!setup.includes('prisma.fund'));
  assert.ok(!setup.includes('prisma.collectionSetup'));
});

test('mobile reports and receipt reference search keep tenant reads inside one context transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const reports = readFileSync(new URL('../../app/api/mobile/orgs/[org]/reports/route.ts', import.meta.url), 'utf8');
  const search = readFileSync(new URL('../../app/api/mobile/orgs/[org]/reference-search/route.ts', import.meta.url), 'utf8');
  assert.ok(reports.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(reports.includes('tx.collection.aggregate'));
  assert.ok(reports.includes('tx.audit.aggregate'));
  assert.ok(!reports.includes('prisma.collection'));
  assert.ok(search.includes('withOrganizationContextTransaction(org.id'));
  assert.ok(search.includes('tx.voidTransaction.findMany'));
  assert.ok(search.includes('tx.collection.findMany'));
  assert.ok(!search.includes('prisma.collection'));
  assert.ok(!search.includes('prisma.voidTransaction'));
});


test('mobile collaboration presence and onboarding state use the verified organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const service = readFileSync(new URL('../../lib/collaboration-service.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../app/api/mobile/orgs/[org]/onboarding/route.ts', import.meta.url), 'utf8');
  assert.ok(service.includes('withOrganizationContextTransaction(input.organizationId'));
  assert.ok(service.includes('tx.officerPagePresence.updateMany'));
  assert.ok(service.includes('tx.officerPagePresence.findMany'));
  assert.ok(service.includes('tx.officerPagePresence.deleteMany'));
  assert.ok(service.includes('withOrganizationContextTransaction(organizationId'));
  assert.ok(service.includes('tx.tenantUser.findFirst'));
  assert.ok(service.includes('tx.tenantUser.updateMany'));
  assert.ok(route.includes('getOnboardingState(org.id, officer.id'));
  assert.ok(route.includes('completeOnboarding(org.id, officer.id'));
  assert.ok(!service.includes('prisma.officerPagePresence'));
  assert.ok(!service.includes('prisma.tenantUser'));
});


test('CLEAR student clearance calculation runs its full obligation lookup in one organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/clearance.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withOrganizationContextTransaction(organizationId'));
  assert.ok(source.includes('tx.student.findFirst'));
  assert.ok(source.includes('tx.collectionSetup.findMany'));
  assert.ok(source.includes('tx.enrollment.findFirst'));
  assert.ok(source.includes('loadStudentObligationRecords(organizationId, student, ay, term, tx)'));
  assert.ok(source.includes('loadHistoricalDebts(organizationId, ay, term, student.studentId, db)'));
  assert.ok(!source.includes('prisma.student.findFirst'));
  assert.ok(!source.includes('prisma.collectionSetup.findMany'));
});

test('CLEAR penalty settlement history accepts the existing organization transaction client', async () => {
  const { readFileSync } = await import('node:fs');
  const history = readFileSync(new URL('../../lib/penalty-clearance-history.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../app/api/mobile/orgs/[org]/clearance/route.ts', import.meta.url), 'utf8');
  assert.ok(history.includes('db: Pick<Prisma.TransactionClient'));
  assert.ok(history.includes('db.penalty.findMany'));
  assert.ok(history.includes('db.penaltySettlementEvent.findMany'));
  assert.ok(!history.includes('prisma.penalty.'));
  assert.ok(route.includes('loadPenaltyClearanceHistory(org.id, result.student.id, result.student.studentId, tx)'));
  assert.ok(route.includes('isAcademicPeriodClosed(tx, org.id, org.activeAy, org.activeTerm)'));
});


test('CLEAR finance actions install organization context inside their existing transactions', async () => {
  const { readFileSync } = await import('node:fs');
  const base = new URL('../../app/department/[department]/(protected)/', import.meta.url);
  const read = (path) => readFileSync(new URL(path, base), 'utf8');
  const penalties = read('penalties/actions.ts');
  const realign = read('realign/actions.ts');
  const cashier = read('cashier-remittance/actions.ts');
  const advances = read('advances/actions.ts');
  const collectibles = read('collectibles/actions.ts');
  const liquidations = read('liquidations/actions.ts');
  const arrears = read('collections/arrears/actions.ts');
  for (const source of [penalties, realign, cashier]) {
    assert.ok(source.includes('withFinancialTransaction'));
    assert.ok(source.includes('financialTenantContextForOfficer'));
    assert.ok(!source.includes('prisma.$transaction'));
  }
  assert.ok((penalties.match(/financialTenantContextForOfficer\(/g) || []).length >= 4);
  assert.ok((realign.match(/financialTenantContextForOfficer\(/g) || []).length >= 3);
  assert.ok((cashier.match(/financialTenantContextForOfficer\(/g) || []).length >= 1);
  assert.ok((cashier.match(/transaction\(async tx =>/g) || []).length >= 2);
  assert.ok(cashier.includes('tenantContext: financialTenantContextForOfficer(organization.id, officerIdentity, tab)'));
  assert.ok(cashier.includes('}, tenantContext);'));
  assert.ok(advances.includes('withFinancialContextTransaction'));
  assert.ok(advances.includes('financialTenantContextForOfficer(organization.id, officer, "tab-advances")'));
  assert.ok(collectibles.includes('withFinancialContextTransaction'));
  assert.ok((collectibles.match(/financialTenantContextForOfficer\(/g) || []).length >= 3);
  assert.ok(!collectibles.includes('prisma.$transaction'));
  assert.ok(liquidations.includes('withFinancialContextTransaction'));
  assert.ok(liquidations.includes('financialTenantContextForOfficer(org.id, actor, "tab-audit")'));
  assert.ok(!liquidations.includes('prisma.$transaction'));
  assert.ok(arrears.includes('withFinancialContextTransaction'));
  assert.ok(arrears.includes('financialTenantContextForOfficer(org.id, user, "tab-payment")'));
  assert.ok(!arrears.includes('prisma.$transaction'));
});

test('CLEAR financial context wrapper preserves explicit authority and optional transaction semantics', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/financial-transaction.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('export function financialTenantContextForOfficer'));
  assert.ok(source.includes('kind: "tenant-user"'));
  assert.ok(source.includes('kind: "global-admin"'));
  assert.ok(source.includes('export async function withFinancialTransaction'));
  assert.ok(source.includes('export function withFinancialContextTransaction'));
  assert.ok(source.includes('withTransactionLocalTenantContext'));
  assert.ok(source.includes('revalidateFinancialAuthority(contextualTx, tenantContext)'));
  assert.ok(source.includes('TransactionIsolationLevel.Serializable'));
});

test('CLEAR receipt history uses the transaction client for receipt and student reads and mutations', async () => {
  const { readFileSync } = await import('node:fs');
  const history = readFileSync(new URL('../../app/department/[department]/(protected)/collections/history/actions.ts', import.meta.url), 'utf8');
  const data = readFileSync(new URL('../../app/department/[department]/(protected)/collections/history/receipt-data.ts', import.meta.url), 'utf8');
  assert.ok(history.includes('financialTenantContextForOfficer(organizationId, officer, "tab-payment")'));
  assert.ok(history.includes('withFinancialContextTransaction'));
  assert.ok(history.includes('getReceiptLines(organizationId, baseOr, tx)'));
  assert.ok(history.includes('tx.student.findFirst'));
  assert.ok(history.includes('tx.digitalReceiptDelivery'));
  assert.ok(!history.includes('prisma.'));
  assert.ok(data.includes('db: Pick<Prisma.TransactionClient, "collection">'));
  assert.ok(data.includes('db.collection.findMany'));
});


test('CLEAR web Students Roster actions revalidate tenant membership inside all write transactions', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/(protected)/students/actions.ts', import.meta.url), 'utf8');
  assert.equal((source.match(/withFinancialContextTransaction\(async tx =>/g) || []).length, 6);
  assert.equal((source.match(/financialTenantContextForOfficer\(orgId, officerIdentity, "tab-students"\)/g) || []).length, 6);
  assert.ok(source.includes('tx.student.findFirst'));
  assert.ok(source.includes('tx.enrollment.upsert'));
  assert.ok(source.includes('tx.systemLog.create'));
  assert.ok(!source.includes('prisma.$transaction'));
  assert.ok(!source.includes('prisma.student'));
  assert.ok(!source.includes('prisma.enrollment'));
});

test('CLEAR web Tenant User administration revalidates the admin authority in each write unit', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/(protected)/users/actions.ts', import.meta.url), 'utf8');
  assert.equal((source.match(/await withFinancialContextTransaction\(async tx =>/g) || []).length, 3);
  assert.equal((source.match(/financialTenantContextForOfficer\(organizationId, access, "tab-users"\)/g) || []).length, 3);
  assert.ok(source.includes('preventLastAdminRemoval(tx, organizationId'));
  assert.ok(source.includes('tx.tenantUser.updateMany'));
  assert.ok(source.includes('tx.tenantUser.deleteMany'));
  assert.ok(source.includes('tx.systemLog.create'));
  assert.ok(!source.includes('prisma.tenantUser'));
});

test('CLEAR web Setup actions scope opening funds, rollover reversal, and logo metadata to tenant context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/(protected)/setup/actions.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('tx.academicPeriodConfig.findMany'));
  assert.ok(!source.includes('prisma.academicPeriodConfig'));
  assert.equal((source.match(/withFinancialContextTransaction\(/g) || []).length, 4);
  assert.ok(source.includes('financialTenantContextForOfficer(organization.id, officerIdentity, "tab-setup")'));
  assert.ok(source.includes('tx.organization.update'));
  assert.ok(source.includes('tx.fundTransfer.findFirst'));
  assert.ok(!source.includes('prisma.$transaction'));
});

test('CLEAR academic calendar action uses a context-bearing Serializable transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/(protected)/setup/academic-period-actions.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withFinancialContextTransaction'));
  assert.ok(source.includes('financialTenantContextForOfficer(organization.id, officer, "tab-setup")'));
  assert.ok(source.includes('tx.academicPeriodConfig.upsert'));
  assert.ok(source.includes('TransactionIsolationLevel.Serializable'));
  assert.ok(!source.includes('prisma.$transaction'));
});


test('CLEAR shared department Server Actions keep legacy tenant writes and financial summaries in context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/actions.ts', import.meta.url), 'utf8');
  const signatories = source.slice(source.indexOf('export async function saveSignatories'), source.indexOf('// =========================================================================\n// COLLECTION'));
  const upsert = source.slice(source.indexOf('export async function upsertStudent'), source.indexOf('// Central action retained for older callers.'));
  const email = source.slice(source.indexOf('export async function updateMyEmail'), source.indexOf('// =========================================================================\n// FINANCIAL ENGINE'));
  const financials = source.slice(source.indexOf('export async function getDepartmentFinancials'), source.indexOf('// =========================================================================\n// REPORT HEADER SETTINGS'));
  const report = source.slice(source.indexOf('export async function saveReportSettings'), source.indexOf('// =========================================================================\n// COLLECTION SETUP'));
  assert.ok(signatories.includes('withFinancialContextTransaction'));
  assert.ok(signatories.includes('tx.signatory.deleteMany'));
  assert.ok(signatories.includes('tx.signatory.createMany'));
  assert.ok(signatories.includes('tx.systemLog.create'));
  assert.ok(upsert.includes('withFinancialContextTransaction'));
  assert.ok(upsert.includes('tx.student.findFirst'));
  assert.ok(upsert.includes('tx.collection.updateMany'));
  assert.ok(upsert.includes('tx.enrollment.deleteMany'));
  assert.ok(email.includes('withFinancialContextTransaction'));
  assert.ok(email.includes('tx.tenantUser.update'));
  assert.ok(financials.includes('withFinancialContextTransaction'));
  for (const model of ['collection', 'audit', 'cashAdvance', 'collectible', 'fund', 'student', 'enrollment', 'collectionSetup', 'cashierRemittance']) {
    assert.ok(financials.includes('tx.' + model + '.'));
  }
  assert.ok(report.includes('withFinancialContextTransaction'));
  assert.ok(report.includes('tx.organization.update'));
  assert.ok(report.includes('tx.systemLog.create'));
});


test('CLEAR legacy department actions scope signatory, student, profile, and report writes', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/actions.ts', import.meta.url), 'utf8');
  const signatories = source.slice(source.indexOf('export async function saveSignatories'), source.indexOf('// =========================================================================\n// COLLECTION'));
  const upsert = source.slice(source.indexOf('export async function upsertStudent'), source.indexOf('// Central action retained for older callers.'));
  const email = source.slice(source.indexOf('export async function updateMyEmail'), source.indexOf('// =========================================================================\n// FINANCIAL ENGINE'));
  const financials = source.slice(source.indexOf('export async function getDepartmentFinancials'), source.indexOf('// =========================================================================\n// REPORT HEADER SETTINGS'));
  const report = source.slice(source.indexOf('export async function saveReportSettings'), source.indexOf('// =========================================================================\n// COLLECTION SETUP'));
  assert.ok(signatories.includes('financialTenantContextForOfficer(organizationId, officer, "tab-report")'));
  assert.ok(signatories.includes('tx.signatory.deleteMany'));
  assert.ok(signatories.includes('tx.signatory.createMany'));
  assert.ok(upsert.includes('financialTenantContextForOfficer(organizationId, officer, "tab-students")'));
  assert.ok(upsert.includes('tx.student.findFirst'));
  assert.ok(upsert.includes('tx.collection.updateMany'));
  assert.ok(upsert.includes('tx.enrollment.deleteMany'));
  assert.ok(email.includes("financialTenantContextForOfficer(organizationId, access, 'tab-overview')"));
  assert.ok(email.includes('tx.tenantUser.update'));
  assert.ok(financials.includes('withFinancialContextTransaction'));
  for (const model of ['collection', 'audit', 'cashAdvance', 'collectible', 'fund', 'student', 'enrollment', 'collectionSetup', 'cashierRemittance']) {
    assert.ok(financials.includes('tx.' + model + '.'));
  }
  assert.ok(report.includes('tx.organization.findUnique'));
  assert.ok(report.includes('tx.organization.update'));
  assert.ok(report.includes('tx.systemLog.create'));
  assert.ok(!report.includes('prisma.organization'));
});


test('CLEAR inline collection-fee Server Actions and page reads use one authorized tenant context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/(protected)/setup/collections/page.tsx', import.meta.url), 'utf8');
  assert.equal((source.match(/withFinancialContextTransaction\(/g) || []).length, 3);
  assert.ok(source.includes('financialTenantContextForOfficer(orgId, officer, \'tab-setup\')'));
  assert.ok(source.includes('tx.collectionSetup.create'));
  assert.ok(source.includes('tx.collectionSetup.delete'));
  assert.ok(source.includes('getPeriodLedger(tx, orgId, ay, term)'));
  assert.ok(!source.includes('prisma.$transaction'));
  assert.ok(!source.includes('prisma.collectionSetup'));
  assert.ok(!source.includes('getPeriodLedger(prisma'));
});

test('CLEAR email preference writes use member or signed-token public authority, not root Prisma', async () => {
  const { readFileSync } = await import('node:fs');
  const member = readFileSync(new URL('../../app/department/[department]/(protected)/email-preferences/actions.ts', import.meta.url), 'utf8');
  const link = readFileSync(new URL('../../app/email/preferences/actions.ts', import.meta.url), 'utf8');
  const financial = readFileSync(new URL('../../lib/financial-transaction.ts', import.meta.url), 'utf8');
  assert.ok(member.includes('requireTenantMember(dep)'));
  assert.ok(member.includes('financialTenantContextForMember(organizationId, member)'));
  assert.ok(member.includes('tx.transactionEmailPreference.upsert'));
  assert.ok(!member.includes('prisma.'));
  assert.ok(link.includes('verifyEmailPreferenceLink(token)'));
  assert.ok(link.includes('authority: { kind: "public" }'));
  assert.ok(link.includes('tx.transactionEmailPreference.upsert'));
  assert.ok(!link.includes('prisma.'));
  assert.ok(financial.includes('export function financialTenantContextForMember'));
  assert.ok(financial.includes('authority.requiredTab && !hasTabAccess'));
});

test('CLEAR tenant account-status mutation has only a narrow identity bootstrap root read', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/department/[department]/auth-actions.ts', import.meta.url), 'utf8');
  const action = source.slice(source.indexOf('export async function updateUserAccountStatus'));
  assert.ok(action.includes('select: { organizationId: true, email: true }'));
  assert.ok(action.includes('isReservedGlobalAdminEmail(targetBootstrap.email)'));
  assert.ok(action.includes('withFinancialContextTransaction'));
  assert.ok(action.includes('tx.tenantUser.findFirst'));
  assert.ok(action.includes('tx.tenantUser.updateMany'));
  assert.ok(action.includes('tx.authThrottle.deleteMany'));
  assert.ok(action.includes('tx.systemLog.create'));
  assert.ok(action.includes('target.email !== targetBootstrap.email'));
  assert.ok(!action.includes('isReservedGlobalAdminEmail(target.email)'));
  assert.ok(!action.includes('prisma.tenantUser.updateMany'));
  assert.ok(!action.includes('prisma.authThrottle'));
});


test('digital receipt worker context is fixed, transaction-local and uses the same client', async () => {
  const { withTransactionLocalDigitalReceiptQueueContext } = await import('../../lib/tenant-context-core.ts');
  const calls = [];
  let currentScope = null;
  const tx = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('set_config')) {
        currentScope = values[1];
        return [{ worker_scope: currentScope }];
      }
      return [{ worker_scope: currentScope }];
    },
  };
  let operationTx = null;
  const result = await withTransactionLocalDigitalReceiptQueueContext(
    async work => work(tx),
    async received => {
      operationTx = received;
      return 'queue-only';
    }
  );
  assert.equal(result, 'queue-only');
  assert.equal(operationTx, tx);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].values, ['app.current_worker_scope', 'digital-receipt-delivery-queue']);
  assert.deepEqual(calls[1].values, ['app.current_worker_scope']);
  assert.ok(calls.every(call => !call.sql.includes('DigitalReceiptDelivery')));
});

test('digital receipt worker callback fails closed when scope verification fails', async () => {
  const { withTransactionLocalDigitalReceiptQueueContext } = await import('../../lib/tenant-context-core.ts');
  let called = false;
  const tx = {
    async $queryRawUnsafe(sql) {
      return sql.includes('set_config')
        ? [{ worker_scope: 'wrong-scope' }]
        : [{ worker_scope: 'wrong-scope' }];
    },
  };
  await assert.rejects(
    withTransactionLocalDigitalReceiptQueueContext(async work => work(tx), async () => {
      called = true;
      return 'unsafe';
    }),
    /did not confirm/
  );
  assert.equal(called, false);
});

test('automated backup inventory worker context is fixed, transaction-local and uses the same client', async () => {
  const { withTransactionLocalAutomatedBackupOrganizationInventoryContext } = await import('../../lib/tenant-context-core.ts');
  const calls = [];
  let currentScope = null;
  const tx = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('set_config')) {
        currentScope = values[1];
        return [{ worker_scope: currentScope }];
      }
      return [{ worker_scope: currentScope }];
    },
  };
  let operationTx = null;
  const result = await withTransactionLocalAutomatedBackupOrganizationInventoryContext(
    async work => work(tx),
    async received => {
      operationTx = received;
      return 'inventory-only';
    }
  );
  assert.equal(result, 'inventory-only');
  assert.equal(operationTx, tx);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].values, ['app.current_worker_scope', 'automated-backup-organization-inventory']);
  assert.deepEqual(calls[1].values, ['app.current_worker_scope']);
});

test('automated backup inventory worker context fails closed when scope verification fails', async () => {
  const { withTransactionLocalAutomatedBackupOrganizationInventoryContext } = await import('../../lib/tenant-context-core.ts');
  let called = false;
  const tx = {
    async $queryRawUnsafe(sql) {
      return sql.includes('set_config')
        ? [{ worker_scope: 'digital-receipt-delivery-queue' }]
        : [{ worker_scope: 'digital-receipt-delivery-queue' }];
    },
  };
  await assert.rejects(
    withTransactionLocalAutomatedBackupOrganizationInventoryContext(async work => work(tx), async () => {
      called = true;
      return 'unsafe';
    }),
    /did not confirm/
  );
  assert.equal(called, false);
});

test('automated backup cron authenticates first and lists only minimal organization metadata in a read-only worker scope', () => {
  const route = readFileSync(new URL('../../app/api/cron/backup/route.ts', import.meta.url), 'utf8');
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../../lib/tenant-context-core.ts', import.meta.url), 'utf8');

  assert.ok(route.includes('timingSafeEqual'));
  assert.ok(route.indexOf('if (!cronSecret') < route.indexOf('await listAutomatedBackupOrganizationCandidates'));
  assert.ok(route.includes('listAutomatedBackupOrganizationCandidates()'));
  assert.ok(!route.includes('import { prisma'));
  assert.ok(!route.includes('prisma.organization.findMany'));
  assert.ok(core.includes('automated-backup-organization-inventory'));
  assert.ok(context.includes("SET TRANSACTION READ ONLY"));
  assert.ok(context.includes('withTransactionLocalAutomatedBackupOrganizationInventoryContext'));
  assert.ok(context.includes('select: { id: true, subdomain: true }'));
  assert.ok(!context.includes('select: { id: true, subdomain: true, name: true }'));
});

test('native mobile financial review reads use only the authenticated organization transaction', () => {
  const route = readFileSync(new URL('../../app/api/mobile/orgs/[org]/finance-review/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('requireMobileOfficer(req, slug, PERMISSION[mode])'));
  assert.ok(!route.includes("import { prisma }"));
  assert.ok(!route.includes('prisma.'));
  for (const model of ['penalty', 'cashAdvance', 'audit', 'collection']) {
    assert.ok(route.includes(`withOrganizationContextTransaction(org.id, tx => tx.${model}.findMany({`),
      `The ${model} review query must use the verified organization transaction.`);
  }
  const authPosition = route.indexOf('requireMobileOfficer(req, slug, PERMISSION[mode])');
  for (const model of ['penalty', 'cashAdvance', 'audit', 'collection']) {
    assert.ok(authPosition < route.indexOf(`tx.${model}.findMany`),
      `The ${model} review query must occur after officer authorization.`);
  }
});

test('public remittance worker selectors are purpose-bound and use the same transaction client', async () => {
  const { withPublicRemittanceContextInTransaction } = await import('../../lib/tenant-context.ts');
  const calls = [];
  let currentValue = null;
  const transaction = {
    async $queryRawUnsafe(sql, ...values) {
      calls.push({ sql, values });
      if (sql.includes('set_config')) {
        currentValue = values[1];
      }
      return [{ tenant_id: currentValue }];
    },
  };
  let callbackTransaction = null;
  const result = await withPublicRemittanceContextInTransaction(
    transaction,
    'org-public-a',
    'submit',
    async scoped => {
      callbackTransaction = scoped;
      return 'scoped-submit';
    }
  );
  assert.equal(result, 'scoped-submit');
  assert.equal(callbackTransaction, transaction);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map(call => call.values), [
    ['app.current_public_remittance_purpose', 'submit'],
    ['app.current_public_remittance_purpose'],
    ['app.current_public_remittance_organization_id', 'org-public-a'],
    ['app.current_public_remittance_organization_id'],
  ]);
});

test('public remittance uses an Active slug bootstrap, exact rate-limit key and scoped write transaction', () => {
  const route = readFileSync(new URL('../../app/department/[department]/(protected)/remittances/actions.ts', import.meta.url), 'utf8');
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../../lib/tenant-context-core.ts', import.meta.url), 'utf8');

  assert.ok(!route.includes('prisma.'));
  assert.ok(route.includes('findPublicActiveOrganizationAccessCandidate(cleanDepartment)'));
  assert.ok(route.includes('withPublicRemittanceThrottleContextTransaction('));
  assert.ok(route.includes('withPublicRemittanceContextInTransaction(tx, orgId, \'submit\''));
  assert.ok(route.includes('MAX_SUBMISSIONS_IN_WINDOW = 5'));
  assert.ok(route.includes('RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000'));
  assert.ok(route.includes('ON CONFLICT ("key") DO UPDATE'));
  assert.ok(context.includes('withPublicRemittanceContextInTransaction'));
  assert.ok(context.includes('withPublicRemittanceThrottleContextTransaction'));
  assert.ok(context.includes("isolationLevel: Prisma.TransactionIsolationLevel.Serializable"));
  assert.ok(core.includes('app.current_public_remittance_purpose'));
  assert.ok(core.includes('app.current_public_remittance_organization_id'));
  assert.ok(core.includes('app.current_public_remittance_throttle_key'));
});

test('tenant-sensitive legacy Server Actions derive the organization from verified access', () => {
  const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
  const paths = [
    'app/department/[department]/(protected)/cashier-remittance/actions.ts',
    'app/department/[department]/(protected)/collectibles/actions.ts',
    'app/department/[department]/(protected)/collections/arrears/actions.ts',
    'app/department/[department]/(protected)/liquidations/actions.ts',
    'app/department/[department]/(protected)/students/actions.ts',
    'app/department/[department]/(protected)/void/actions.ts',
    'app/department/[department]/(protected)/remittances/actions.ts',
  ];
  for (const path of paths) {
    const source = read(path);
    assert.ok(!source.includes('prisma.'), path + ' must not use root Prisma model delegates');
  }
  const academic = read('app/department/[department]/(protected)/setup/academic-period-actions.ts');
  const setup = read('app/department/[department]/(protected)/setup/actions.ts');
  const logoForm = read('app/department/[department]/(protected)/setup/EditLogoForm.tsx');
  const setupClient = read('app/department/[department]/(protected)/setup/SetupClient.tsx');
  const voidAction = read('app/department/[department]/(protected)/void/actions.ts');
  const liquidations = read('app/department/[department]/(protected)/liquidations/actions.ts');
  const students = read('app/department/[department]/(protected)/students/actions.ts');

  assert.ok(academic.includes('withOrganizationContextTransaction(organizationId'));
  assert.ok(academic.includes('financialTenantContextForOfficer(organizationId, officer, "tab-setup")'));
  assert.ok(setup.includes('const organizationId = String(user.organizationId || "").trim()'));
  assert.ok(!setup.includes('prisma.'));
  assert.ok(setup.includes('withFinancialContextTransaction('));
  assert.ok(logoForm.includes('updateEntityLogo(department, formData)'));
  assert.ok(!logoForm.includes('formData.append("organizationId"'));
  assert.ok(setupClient.includes('<EditLogoForm'));
  assert.ok(setupClient.includes('department={department}'));
  assert.ok(voidAction.includes('String(officer.organizationId || "").trim()'));
  assert.ok(liquidations.includes('String(actor.organizationId || "").trim()'));
  assert.ok(students.includes('String((actor as any).organizationId || "").trim()'));
});

test('arrears reconciliation and shared department access remain in scoped transactions', () => {
  const report = readFileSync(new URL('../../app/department/[department]/(protected)/reports/arrears-reconciliation-actions.ts', import.meta.url), 'utf8');
  const actions = readFileSync(new URL('../../app/department/[department]/actions.ts', import.meta.url), 'utf8');
  const legacyAuth = readFileSync(new URL('../../app/department/[department]/auth-actions.ts', import.meta.url), 'utf8');

  assert.ok(!report.includes('prisma.'));
  assert.ok(report.includes('withFinancialContextTransaction(async (tx)'));
  assert.ok(report.includes('financialTenantContextForOfficer(organizationId, officer, "tab-reports")'));
  assert.ok(report.includes('isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead'));
  assert.ok(actions.includes('withGlobalAdminOrganizationContextTransaction'));
  assert.ok(actions.includes('withOrganizationContextTransaction(normalizedOrganizationId'));
  assert.ok(actions.includes('requireTenantMember(cleanDept)'));
  assert.ok(!actions.includes('await prisma.organization.findUnique'));
  assert.ok(!actions.includes('await prisma.tenantUser.findFirst'));
  assert.ok(!legacyAuth.includes('prisma.'));
  assert.ok(legacyAuth.includes('issueDepartmentOtp'));
});

test('global mobile session schema probe binds one read-only sentinel and exact ID', async () => {
  const entries = [
    ['schemaProbePurpose', 'global-mobile-session-schema-probe'],
    ['schemaProbeGlobalMobileSessionId', '__clear_diag_never_exists__'],
  ];
  const expected = {
    schemaProbePurpose: 'app.current_schema_probe_purpose',
    schemaProbeGlobalMobileSessionId: 'app.current_schema_probe_global_mobile_session_id',
  };
  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }

  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const identity = readFileSync(new URL('../../app/api/internal/db-identity/route.ts', import.meta.url), 'utf8');
  const mobile = readFileSync(new URL('../../app/api/mobile/health/route.ts', import.meta.url), 'utf8');
  const start = context.indexOf('export function probeGlobalMobileSessionSchema');
  const end = context.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start);
  const helper = context.slice(start, end);
  assert.ok(helper.includes("SET TRANSACTION READ ONLY"));
  assert.ok(helper.includes('GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_PURPOSE'));
  assert.ok(helper.includes('GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_ID'));
  assert.ok(helper.includes('TENANT_CONTEXT_SETTING_NAMES.schemaProbePurpose'));
  assert.ok(helper.includes('TENANT_CONTEXT_SETTING_NAMES.schemaProbeGlobalMobileSessionId'));
  assert.ok(helper.includes('where: { id: GLOBAL_MOBILE_SESSION_SCHEMA_PROBE_ID }'));
  assert.ok(helper.includes('select: { id: true }'));
  assert.ok(!helper.includes('findMany'));
  assert.ok(!identity.includes('prisma.'));
  assert.ok(!mobile.includes('prisma.'));
  assert.ok(identity.includes('probeGlobalMobileSessionSchema()'));
  assert.ok(mobile.includes('probeGlobalMobileSessionSchema()'));
});

test('public mobile organization directory exposes only Active public fields through a read-only purpose context', async () => {
  const entries = [
    ['publicOrganizationDirectoryPurpose', 'mobile-public-directory'],
  ];
  const expected = {
    publicOrganizationDirectoryPurpose: 'app.current_public_organization_directory_purpose',
  };
  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }

  const route = readFileSync(new URL('../../app/api/mobile/orgs/route.ts', import.meta.url), 'utf8');
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const serializer = readFileSync(new URL('../../lib/mobile/serialize.ts', import.meta.url), 'utf8');
  const helperStart = context.indexOf('export function listPublicMobileOrganizationDirectory');
  const helperEnd = context.indexOf('\n}', helperStart) + 2;
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = context.slice(helperStart, helperEnd);
  assert.ok(route.includes('listPublicMobileOrganizationDirectory('));
  assert.ok(route.includes('isDemoReviewerEnabled() ? null : DEMO_ORG_SLUG'));
  assert.ok(!route.includes('prisma.'));
  assert.ok(helper.includes("SET TRANSACTION READ ONLY"));
  assert.ok(helper.includes('TENANT_CONTEXT_SETTING_NAMES.publicOrganizationDirectoryPurpose'));
  assert.ok(helper.includes("status: 'Active'"));
  for (const field of ['subdomain', 'name', 'type', 'logo', 'activeAy', 'activeTerm']) {
    assert.ok(helper.includes(field + ': true'), 'Expected public directory field ' + field);
  }
  for (const privateField of ['id: true', 'email: true', 'reportSchoolAddress: true', 'schoolGroup: true']) {
    assert.ok(!helper.includes(privateField), 'Private organization field must not be selected: ' + privateField);
  }
  assert.ok(serializer.includes("'subdomain' | 'name' | 'type' | 'logo' | 'activeAy' | 'activeTerm'"));
});

test('receipt dispatch globally scans metadata only and processes content under organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/digital-receipts.ts', import.meta.url), 'utf8');
  const preferences = readFileSync(new URL('../../lib/transaction-email-preferences.ts', import.meta.url), 'utf8');
  const metadataSelect = source.slice(source.indexOf('const select = {'), source.indexOf('} as const;', source.indexOf('const select = {')));
  assert.ok(source.includes('withDigitalReceiptQueueContextTransaction(tx =>'));
  assert.ok(source.includes('withOrganizationContextTransaction(candidate.organizationId'));
  assert.ok(source.includes('tx.digitalReceiptDelivery.findFirst'));
  assert.ok(preferences.includes('tx.transactionEmailPreference.findUnique'));
  assert.ok(source.includes('tx.collection.findMany'));
  assert.ok(metadataSelect.includes('organizationId: true'));
  assert.ok(metadataSelect.includes('attempts: true'));
  assert.ok(!metadataSelect.includes('recipientEmail'));
  assert.ok(!metadataSelect.includes('subject:'));
  assert.ok(!metadataSelect.includes('html:'));
  assert.ok(source.includes('sendEmail({'));
  assert.ok(!source.includes('prisma.digitalReceiptDelivery'));
  assert.ok(!source.includes('prisma.collection'));
});


test('CLEAR web tenant permission guard revalidates active membership in organization context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/permissions.ts', import.meta.url), 'utf8');
  const loadAccess = source.slice(source.indexOf('async function loadAccess'), source.indexOf('type Access ='));
  assert.ok(loadAccess.includes('tx.organization.findUnique'));
  assert.ok(loadAccess.includes('assertTenantSessionScope(sessionUser.organizationId, org.id)'));
  assert.ok(loadAccess.includes('financialTenantContextForMember(org.id, { id: tenantUserId })'));
  assert.ok(loadAccess.includes('withFinancialContextTransaction(tx => tx.tenantUser.findFirst'));
  assert.ok(loadAccess.includes('status: \'Active\''));

  assert.ok(!loadAccess.includes('prisma.'));
  assert.ok(loadAccess.includes('if (isSuper)'));
});


test('CLEAR automated backup enumerates registry IDs only and exports each tenant inside context', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/api/cron/backup/route.ts', import.meta.url), 'utf8');
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  assert.ok(!source.includes('prisma.'));
  assert.ok(source.includes('listAutomatedBackupOrganizationCandidates()'));
  assert.ok(context.includes('withTransactionLocalAutomatedBackupOrganizationInventoryContext'));
  assert.ok(context.includes("SET TRANSACTION READ ONLY"));
  assert.ok(context.includes('select: { id: true, subdomain: true }'));
  assert.ok(source.includes('withOrganizationContextTransaction(orgId, async tx =>'));
  for (const model of ['organization', 'student', 'enrollment', 'collection', 'collectionSetup', 'collectible', 'fund', 'fundTransfer', 'fundRealignment', 'penalty', 'cashAdvance', 'audit', 'expenseItem', 'onlineRemittance', 'cashierRemittance', 'voidTransaction', 'systemLog', 'signatory', 'tenantUser']) {
    assert.ok(source.includes('tx.' + model + '.'));
  }
  assert.ok(!/prisma\\.(student|enrollment|collection|collectionSetup|collectible|fund|fundTransfer|fundRealignment|penalty|cashAdvance|audit|expenseItem|onlineRemittance|cashierRemittance|voidTransaction|systemLog|signatory|tenantUser)\\./.test(source));
  assert.ok(source.indexOf('await put(') > source.indexOf('withOrganizationContextTransaction(orgId, async tx =>'));
  assert.ok(source.includes('withOrganizationContextTransaction(orgId, tx => tx.systemLog.create'));
});

test('CLEAR manual backup export and restore revalidate target authority in tenant transactions', async () => {
  const { readFileSync } = await import('node:fs');
  const backup = readFileSync(new URL('../../app/api/backup/route.ts', import.meta.url), 'utf8');
  const restore = readFileSync(new URL('../../app/api/restore/route.ts', import.meta.url), 'utf8');
  assert.ok(backup.includes('requireOrgAdmin(organizationBootstrap.subdomain)'));
  assert.ok(backup.includes('withFinancialContextTransaction(async tx =>'));
  assert.ok(backup.includes('financialTenantContextForOfficer(orgId, access, \'tab-overview\')'));
  assert.ok(backup.includes('tx.systemLog.create'));
  assert.ok(!/prisma\.(student|enrollment|collection|collectionSetup|collectible|fund|fundTransfer|fundRealignment|penalty|cashAdvance|audit|expenseItem|onlineRemittance|cashierRemittance|voidTransaction|systemLog|signatory|tenantUser)\./.test(backup));
  assert.ok(restore.includes('requireOrgAdmin(organization.subdomain)'));
  assert.ok(restore.includes('withFinancialContextTransaction(async tx =>'));
  assert.ok(restore.includes('financialTenantContextForOfficer(orgId, access, \'tab-overview\')'));
  assert.ok(restore.includes('tx.systemLog.create'));
  assert.ok(!restore.includes('prisma.$transaction'));
  assert.ok(!/prisma\.(student|enrollment|collection|audit|systemLog|tenantUser)\./.test(restore));
});

test('CLEAR digital receipt queue keeps global discovery metadata-only and uses tenant context for content', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../lib/digital-receipts.ts', import.meta.url), 'utf8');
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withDigitalReceiptQueueContextTransaction'));
  assert.ok(source.includes('withOrganizationContextTransaction(candidate.organizationId'));
  assert.ok(source.includes('withOrganizationContextTransaction(claim.job.organizationId'));
  assert.ok(source.includes('getTransactionEmailPreference('));
  assert.ok(source.includes('await sendEmail('));
  assert.ok(source.indexOf('await sendEmail(') > source.indexOf('return {\n        kind: "send"'));
  assert.ok(context.includes('withTransactionLocalDigitalReceiptQueueContext'));
  assert.ok(context.includes('candidate receipt queue metadata'));
});


test('CLEAR User Management uses tenant/global transaction authority and a minimal reserved-email lookup', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../../app/department/[department]/(protected)/users/page.tsx', import.meta.url), 'utf8');
  const identity = readFileSync(new URL('../../lib/super-admin.ts', import.meta.url), 'utf8');
  assert.ok(page.includes('withFinancialContextTransaction'));
  assert.ok(page.includes('financialTenantContextForMember'));
  assert.ok(page.includes('currentAdmin.role'));
  assert.ok(page.includes('withGlobalAdminContextTransaction'));
  assert.ok(page.includes('globalAdminPrincipalFromSession(access)'));
  assert.ok(page.includes('findReservedGlobalAdminEmails(dbUsers.map(u => u.email))'));
  assert.ok(!page.includes('prisma.'));
  const helperStart = identity.indexOf('export async function findReservedGlobalAdminEmails');
  const helperEnd = identity.indexOf('\n}', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = identity.slice(helperStart, helperEnd);
  assert.ok(helper.includes('select: { email: true }'));
  assert.ok(helper.includes('isConfiguredBootstrapAdminEmail'));
  assert.ok(!helper.includes('select: { id: true, email: true'));
});

test('CLEAR global-admin transaction context is distinct, row-locked, and session-version verified', async () => {
  const { readFileSync } = await import('node:fs');
  const core = readFileSync(new URL('../../lib/tenant-context-core.ts', import.meta.url), 'utf8');
  const wrapper = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  assert.ok(core.includes('app.current_global_admin_id'));
  assert.ok(core.includes('withTransactionLocalGlobalAdminContext'));
  assert.ok(core.includes('current_setting($1, true)'));
  assert.ok(wrapper.includes('withGlobalAdminContextTransaction'));
  assert.ok(wrapper.includes('FOR SHARE'));
  assert.ok(wrapper.includes("row.status !== 'Active'"));
  assert.ok(wrapper.includes('row.sessionVersion !== sessionVersion'));
  assert.ok(wrapper.includes('isConfiguredBootstrapAdminEmail(email)'));
  assert.ok(wrapper.includes('isSuperAdminEmail(email)'));
  assert.ok(wrapper.includes('GlobalAdminPrincipalContextError'));
});

test('CLEAR global-admin control-plane read pages and mobile overview use verified global context', async () => {
  const { readFileSync } = await import('node:fs');
  const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
  const context = read('lib/tenant-context.ts');
  const maintenanceService = read('lib/maintenance/service.ts');
  const provisions = read('app/dashboard/provisions/page.tsx');
  const admins = read('app/dashboard/provisions/administrators/page.tsx');
  const audit = read('app/dashboard/provisions/security-audit/page.tsx');
  const maintenance = read('app/dashboard/provisions/maintenance/page.tsx');
  const mobileOverview = read('app/api/mobile/global/overview/route.ts');
  const mobileMaintenance = read('app/api/mobile/global/maintenance/route.ts');
  const entitySession = read('lib/entity-session.ts');
  const entityPortal = read('app/dashboard/entity/portal/page.tsx');

  assert.ok(context.includes('globalAdminPrincipalFromSession'));
  assert.ok(context.includes('session?.globalAdminId'));
  assert.ok(context.includes('session?.globalAdminVersion'));
  assert.ok(!context.includes('session?.id ||'));
  assert.ok(!context.includes('globalAdminVersion ?? 1'));

  for (const [name, source] of [
    ['provisioning dashboard', provisions],
    ['global administrator directory', admins],
    ['security audit page', audit],
    ['maintenance control page', maintenance],
  ]) {
    assert.ok(source.includes('globalAdminPrincipalFromSession'), name);
    assert.ok(source.includes('withGlobalAdminContextTransaction(principal'), name);
    assert.ok(!source.includes('prisma.'), name + ' must not bypass the global context wrapper');
  }
  assert.ok(maintenance.includes('maintenanceForTenant(null, tx)'));
  assert.ok(maintenanceService.includes('tx?: Prisma.TransactionClient'));
  assert.ok(maintenanceService.includes('const client = tx ?? prisma'));
  assert.ok(maintenanceService.includes('client.maintenancePolicy.findMany'));
  assert.ok(maintenanceService.includes('client.maintenanceNotice.findMany'));

  assert.ok(mobileOverview.includes('requireGlobalMobileAdmin(req)'));
  assert.ok(mobileOverview.includes('withGlobalAdminContextTransaction(principal'));
  assert.ok(!mobileOverview.includes('prisma.'));
  assert.ok(mobileOverview.includes('tx.organization.findMany'));
  assert.ok(mobileOverview.includes('tx.globalSuperAdmin.groupBy'));
  assert.ok(mobileOverview.includes('tx.tenantUser.groupBy'));

  assert.ok(mobileMaintenance.includes('requireGlobalMobileAdmin(req)'));
  assert.ok(mobileMaintenance.includes('withGlobalAdminContextTransaction(principal'));
  assert.ok(!mobileMaintenance.includes('prisma.'));
  assert.ok(mobileMaintenance.includes('tx.maintenanceNotice.findMany'));
  assert.ok(mobileMaintenance.includes('tx.maintenanceAudit.create'));

  assert.ok(entitySession.includes('financialTenantContextForMember'));
  assert.ok(entitySession.includes('withFinancialContextTransaction(tx => tx.tenantUser.findFirst'));
  assert.ok(!entitySession.includes('prisma.tenantUser.'));
  assert.ok(entitySession.includes('globalAdminId: permitted.id'));
  assert.ok(entitySession.includes('globalAdminVersion: permitted.sessionVersion'));
  assert.ok(entityPortal.includes('globalAdminPrincipalFromSession(identity)'));
  assert.ok(entityPortal.includes('withGlobalAdminContextTransaction'));
  assert.ok(entityPortal.includes('financialTenantContextForMember'));
  assert.ok(entityPortal.includes('withOrganizationGroupContextTransaction'));
  assert.ok(!entityPortal.includes('prisma.'));
  const groupStart = context.indexOf('export type OrganizationGroupTransactionPrincipal');
  const groupEnd = context.indexOf('export type GlobalAdminTransactionPrincipal', groupStart);
  const groupContext = context.slice(groupStart, groupEnd);
  assert.ok(groupContext.includes('SET TRANSACTION READ ONLY'));
  assert.ok(groupContext.includes('withTransactionLocalTenantContext'));
  assert.ok(groupContext.includes('tenantUser.findFirst'));
  assert.ok(groupContext.includes('member.organization.schoolGroup'));
  assert.ok(groupContext.includes('TENANT_CONTEXT_SETTING_NAMES.organizationGroup'));
  assert.ok(groupContext.includes("['admin', 'administrator']"));
  assert.ok(groupContext.includes("schoolGroup.toLowerCase() === 'default-school'"));
});

test('Entity Portal child provisioning uses one verified tenant transaction for all DB work', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../../app/dashboard/entity/actions.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('withFinancialContextTransaction'));
  assert.ok(source.includes('financialTenantContextForMember(session.organizationId, { id: session.tenantUserId })'));
  assert.ok(source.includes('assertMaintenanceWritesAllowed(session.subdomain ? [session.subdomain] : [], tx)'));
  assert.ok(source.includes('tx.tenantUser.findFirst'));
  assert.ok(source.includes('tx.organization.findUnique'));
  assert.ok(source.includes('tx.organization.count'));
  assert.ok(source.includes('tx.organization.update'));
  assert.ok(source.includes('tx.organization.create'));
  assert.ok(source.includes('randomUUID()'));
  assert.ok(source.includes('const childOrganizationId = randomUUID()'));
  assert.ok(source.includes('setOrganizationGroupProvisioningContextInTransaction(tx, {'));
  assert.ok(source.includes('childOrganizationId,'));
  assert.ok(source.includes('id: childOrganizationId'));
  assert.ok(source.includes('tx.tenantUser.create'));
  assert.ok(source.includes('tx.systemLog.create'));
  assert.ok(source.indexOf('setOrganizationGroupProvisioningContextInTransaction(tx, {') <
    source.indexOf('tx.organization.create'));
  assert.ok(source.includes('newOrganization.id !== childOrganizationId'));
  assert.ok(source.includes('Prisma.TransactionIsolationLevel.Serializable'));
  assert.ok(!source.includes('prisma.'));
  assert.ok(!source.includes('await assertMaintenanceWritesAllowed(session.subdomain ? [session.subdomain] : [])'));
});

test('CLEAR global admin lifecycle, provisioning and maintenance mutations use global context not root Prisma', async () => {
  const { readFileSync } = await import('node:fs');
  const lifecycle = readFileSync(new URL('../../app/dashboard/provisions/super-admin-actions.ts', import.meta.url), 'utf8');
  const provisioning = readFileSync(new URL('../../lib/provisioning/core.ts', import.meta.url), 'utf8');
  const provisioningActions = readFileSync(new URL('../../app/dashboard/provisions/actions.ts', import.meta.url), 'utf8');
  const maintenance = readFileSync(new URL('../../app/dashboard/provisions/maintenance/actions.ts', import.meta.url), 'utf8');
  assert.equal((lifecycle.match(/withGlobalAdminContextTransaction\(principal/g) || []).length, 3);
  assert.ok(!lifecycle.includes('prisma.'));
  assert.equal((provisioning.match(/withGlobalAdminContextTransaction\(globalPrincipal/g) || []).length, 3);
  assert.ok(!provisioning.includes('prisma.'));
  assert.ok(provisioningActions.includes('provisionEntityWithTierCore(actorEmail, data, principal)'));
  assert.ok(provisioningActions.includes('updateOrganizationTierCore(actorEmail, orgId, newTier, principal)'));
  assert.ok(provisioningActions.includes('withGlobalAdminContextTransaction(principal'));
  assert.ok(!provisioningActions.includes('prisma.'));
  assert.equal((maintenance.match(/withGlobalAdminContextTransaction\(principal/g) || []).length, 3);
  assert.equal((maintenance.match(/assertScopeExists\(tx,/g) || []).length, 3);
  assert.ok(!maintenance.includes('prisma.'));
});


test('CLEAR Global Mobile sessions use only token-hash bootstrap and global-context revalidation', async () => {
  const { readFileSync } = await import('node:fs');
  const session = readFileSync(new URL('../../lib/mobile/global-session.ts', import.meta.url), 'utf8');
  const tenant = readFileSync(new URL('../../lib/mobile/global-tenant.ts', import.meta.url), 'utf8');
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../app/api/mobile/global/auth/session/route.ts', import.meta.url), 'utf8');
  assert.ok(session.includes('findPublicGlobalMobileSessionCandidate(hashToken(token))'));
  assert.ok(session.includes('withGlobalAdminContextTransaction'));
  assert.ok(session.includes('FROM "GlobalMobileSession"'));
  assert.ok(session.includes('FOR NO KEY UPDATE'));
  assert.ok(session.includes('tx.globalSuperAdmin.findUnique'));
  assert.ok(session.includes('tx.globalMobileSession.updateMany'));
  assert.ok(!session.includes('prisma.'));
  assert.ok(context.includes('findPublicGlobalMobileSessionCandidate'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalMobileSessionTokenHash'));
  assert.ok(context.includes('SET TRANSACTION READ ONLY'));
  assert.ok(tenant.includes('withGlobalAdminContextTransaction'));
  assert.ok(!tenant.includes('prisma.'));
  assert.ok(route.includes('revokeGlobalMobileSession(session.id,'));
});

test('CLEAR Global Mobile maintenance and cross-tenant read APIs use explicit global context', async () => {
  const { readFileSync } = await import('node:fs');
  const maintenance = readFileSync(new URL('../../app/api/mobile/global/maintenance/route.ts', import.meta.url), 'utf8');
  const overview = readFileSync(new URL('../../app/api/mobile/global/overview/route.ts', import.meta.url), 'utf8');
  const remittances = readFileSync(new URL('../../app/api/mobile/global/orgs/[org]/remittances/route.ts', import.meta.url), 'utf8');
  assert.equal((maintenance.match(/withGlobalAdminContextTransaction\(/g) || []).length, 3);
  assert.ok(maintenance.includes('tx.organization.findUnique'));
  assert.ok(maintenance.includes('tx.maintenanceNotice.create'));
  assert.ok(maintenance.includes('tx.maintenanceAudit.create'));
  assert.ok(!maintenance.includes('prisma.'));
  assert.ok(overview.includes('withGlobalAdminContextTransaction(principal'));
  assert.ok(overview.includes('tx.organization.findMany'));
  assert.ok(!overview.includes('prisma.'));
  assert.ok(remittances.includes('withGlobalAdminContextTransaction('));
  assert.ok(remittances.includes('tx.onlineRemittance.findMany'));
  assert.ok(!remittances.includes('prisma.'));
});


test('CLEAR child-entity provisioning uses purpose-bound parent/group/child context within the parent tenant transaction', async () => {
  const { readFileSync } = await import('node:fs');
  const core = readFileSync(new URL('../../lib/tenant-context-core.ts', import.meta.url), 'utf8');
  const wrapper = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const action = readFileSync(new URL('../../app/dashboard/entity/actions.ts', import.meta.url), 'utf8');
  assert.ok(core.includes('ORGANIZATION_GROUP_PROVISIONING_INTENT = "child-entity-provisioning"'));
  assert.ok(core.includes('setTransactionLocalOrganizationGroupProvisioningContext'));
  assert.ok(core.includes('app.current_organization_group_parent_id'));
  assert.ok(core.includes('app.current_organization_group_child_id'));
  assert.ok(core.includes('app.current_organization_group_write_intent'));
  assert.ok(core.includes('activeParent?.parent_organization_id !== parentOrganizationId'));
  assert.ok(core.includes('!uuidPattern.test(parentOrganizationId) || !uuidPattern.test(childOrganizationId)'));
  assert.ok(wrapper.includes('setOrganizationGroupProvisioningContextInTransaction'));
  assert.ok(action.includes('financialTenantContextForMember(session.organizationId, { id: session.tenantUserId })'));
  assert.equal((action.match(/setOrganizationGroupProvisioningContextInTransaction\(tx,/g) || []).length, 1);
  assert.ok(action.indexOf('setOrganizationGroupProvisioningContextInTransaction(tx') < action.indexOf('const groupAlreadyExists'));
  assert.ok(action.includes('const childOrganizationId = randomUUID()'));
  assert.ok(action.includes('childOrganizationId,\n        });'));
  assert.ok(action.indexOf('childOrganizationId,\n        });') < action.indexOf('const newOrganization = await tx.organization.create'));
  assert.ok(action.indexOf('if (newOrganization.id !== childOrganizationId)') < action.indexOf('await tx.tenantUser.create'));
  assert.ok(!action.includes('prisma.'));
});


test('binds the public mobile handoff ticket digest to an exact transaction-local setting', async () => {
  const digest = 'a'.repeat(64);
  assert.equal(
    TENANT_CONTEXT_SETTING_NAMES.publicMobileWebHandoffTicketHash,
    'app.current_public_mobile_web_handoff_ticket_hash'
  );
  const fake = createFakeTransaction(digest);
  let received;
  await withTransactionLocalTenantContext(
    async work => work(fake.transaction),
    digest,
    TENANT_CONTEXT_SETTING_NAMES.publicMobileWebHandoffTicketHash,
    async transaction => { received = transaction; }
  );
  assert.equal(received, fake.transaction);
  assert.deepEqual(fake.calls, [
    {
      sql: 'SELECT set_config($1, $2, true) AS tenant_id',
      values: ['app.current_public_mobile_web_handoff_ticket_hash', digest],
    },
    {
      sql: 'SELECT current_setting($1, true) AS tenant_id',
      values: ['app.current_public_mobile_web_handoff_ticket_hash'],
    },
  ]);
});


test('binds a public Global Mobile Session token digest to an exact transaction-local setting', async () => {
  const digest = 'c'.repeat(64);
  assert.equal(
    TENANT_CONTEXT_SETTING_NAMES.publicGlobalMobileSessionTokenHash,
    'app.current_public_global_mobile_session_token_hash'
  );
  const fake = createFakeTransaction(digest);
  let received;
  await withTransactionLocalTenantContext(
    async work => work(fake.transaction),
    digest,
    TENANT_CONTEXT_SETTING_NAMES.publicGlobalMobileSessionTokenHash,
    async transaction => { received = transaction; }
  );
  assert.equal(received, fake.transaction);
  assert.deepEqual(fake.calls, [
    {
      sql: 'SELECT set_config($1, $2, true) AS tenant_id',
      values: ['app.current_public_global_mobile_session_token_hash', digest],
    },
    {
      sql: 'SELECT current_setting($1, true) AS tenant_id',
      values: ['app.current_public_global_mobile_session_token_hash'],
    },
  ]);
});

test('Global Mobile Session bootstrap is read-only and revalidates the bearer session inside global principal context', () => {
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const session = readFileSync(new URL('../../lib/mobile/global-session.ts', import.meta.url), 'utf8');
  assert.ok(context.includes('findPublicGlobalMobileSessionCandidate'));
  assert.ok(context.includes("SET TRANSACTION READ ONLY"));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalMobileSessionTokenHash'));
  assert.doesNotMatch(session, /\bprisma\./);
  assert.ok(session.includes('findPublicGlobalMobileSessionCandidate(hashToken(token))'));
  assert.ok(session.includes('withGlobalAdminContextTransaction'));
  assert.ok(session.includes('FROM "GlobalMobileSession"'));
  assert.ok(session.includes('FOR NO KEY UPDATE'));
  assert.ok(session.includes('tx.globalSuperAdmin.findUnique'));
  assert.ok(session.includes('tx.globalMobileSession.updateMany'));
  assert.ok(session.indexOf('withGlobalAdminContextTransaction') < session.indexOf('FROM "GlobalMobileSession"'));
});


test('binds public student clearance purposes and exact record keys to distinct transaction-local settings', async () => {
  const entries = [
    ['publicStudentClearancePurpose', 'session-read'],
    ['publicStudentClearanceOrganizationId', 'org-student-ci'],
    ['publicStudentClearanceStudentId', 'student-row-ci'],
    ['publicStudentClearanceIdentityHash', 'a'.repeat(64)],
    ['publicStudentClearanceTokenIdentifier', 'clear-student:session:' + 'b'.repeat(64)],
    ['publicStudentClearanceThrottleKey', 'clear-student:guess:' + 'c'.repeat(64)],
  ];
  const expected = {
    publicStudentClearancePurpose: 'app.current_public_student_clearance_purpose',
    publicStudentClearanceOrganizationId: 'app.current_public_student_clearance_organization_id',
    publicStudentClearanceStudentId: 'app.current_public_student_clearance_student_id',
    publicStudentClearanceIdentityHash: 'app.current_public_student_clearance_identity_hash',
    publicStudentClearanceTokenIdentifier: 'app.current_public_student_clearance_token_identifier',
    publicStudentClearanceThrottleKey: 'app.current_public_student_clearance_throttle_key',
  };
  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }

  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const auth = readFileSync(new URL('../../lib/mobile/student-clearance-auth.ts', import.meta.url), 'utf8');
  assert.ok(context.includes('findPublicStudentClearanceSessionCandidate'));
  assert.ok(context.includes("SET TRANSACTION READ ONLY"));
  assert.doesNotMatch(auth, /\bprisma\./);
});


test('binds department OTP purpose, organization, user, email digest and throttle key independently', async () => {
  const entries = [
    ['publicDepartmentOtpPurpose', 'issue'],
    ['publicDepartmentOtpOrganizationId', 'org-dept-otp-ci'],
    ['publicDepartmentOtpUserId', 'tenant-user-ci'],
    ['publicDepartmentOtpEmailHash', 'd'.repeat(64)],
    ['publicDepartmentOtpThrottleKey', 'dept-otp-lock:tenant-user-ci'],
  ];
  const expected = {
    publicDepartmentOtpPurpose: 'app.current_public_department_otp_purpose',
    publicDepartmentOtpOrganizationId: 'app.current_public_department_otp_organization_id',
    publicDepartmentOtpUserId: 'app.current_public_department_otp_user_id',
    publicDepartmentOtpEmailHash: 'app.current_public_department_otp_email_hash',
    publicDepartmentOtpThrottleKey: 'app.current_public_department_otp_throttle_key',
  };
  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }
  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const otp = readFileSync(new URL('../../lib/department-otp.ts', import.meta.url), 'utf8');
  const mobile = readFileSync(new URL('../../lib/mobile/otp.ts', import.meta.url), 'utf8');
  assert.ok(context.includes('findPublicDepartmentOtpUserCandidate'));
  assert.ok(context.includes('withPublicDepartmentOtpContextTransaction'));
  assert.ok(context.includes('withPublicDepartmentOtpThrottleContextInTransaction'));
  assert.doesNotMatch(otp, /\bprisma\./);
  assert.doesNotMatch(mobile, /\bprisma\./);
});


test('public registration scope selectors bind purpose, email, slug and exact ID independently', async () => {
  const entries = [
    ['publicOrganizationRegistrationPurpose', 'request'],
    ['publicOrganizationRegistrationEmail', 'owner@example.invalid'],
    ['publicOrganizationRegistrationSubdomain', 'new-school'],
    ['publicOrganizationRegistration', '11111111-1111-4111-8111-111111111111'],
  ];
  const expected = {
    publicOrganizationRegistrationPurpose: 'app.current_public_organization_registration_purpose',
    publicOrganizationRegistrationEmail: 'app.current_public_organization_registration_email',
    publicOrganizationRegistrationSubdomain: 'app.current_public_organization_registration_subdomain',
    publicOrganizationRegistration: 'app.current_public_organization_registration_id',
  };

  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }

  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const request = readFileSync(new URL('../../app/api/public/organization-registration/route.ts', import.meta.url), 'utf8');
  const verify = readFileSync(new URL('../../app/api/public/organization-registration/verify/route.ts', import.meta.url), 'utf8');
  assert.ok(context.includes('withPublicOrganizationRegistrationRequestContextTransaction'));
  assert.ok(context.includes('withPublicOrganizationRegistrationIdContextTransaction'));
  assert.ok(context.includes('PUBLIC_REGISTRATION_PURPOSES.provision'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmail'));
  assert.ok(request.includes('withPublicOrganizationRegistrationRequestContextTransaction'));
  assert.ok(verify.includes("withPublicOrganizationRegistrationIdContextTransaction"));
  assert.ok(!request.includes('prisma.'));
  assert.ok(!verify.includes('prisma.'));
});

test('Global Super Admin OTP selector registry binds identity, purpose, admin, token and throttle keys', async () => {
  const entries = [
    ['publicOrganizationAccessSlug', 'college-of-engineering'],
    ['publicGlobalAdminIdentityEmail', 'admin@example.invalid'],
    ['publicGlobalAdminIdentityEmailList', '["admin@example.invalid"]'],
    ['publicGlobalAdminSessionId', 'global-admin-ci'],
    ['publicGlobalAdminSessionVersion', '3'],
    ['publicEmailRotationPurpose', 'confirm'],
    ['publicEmailRotationActor', 'officer'],
    ['publicEmailRotationOrganizationId', 'org-email-rotation-ci'],
    ['publicEmailRotationAccountId', 'account-email-rotation-ci'],
    ['publicEmailRotationCurrentEmail', 'old@example.invalid'],
    ['publicEmailRotationTargetEmail', 'new@example.invalid'],
    ['publicEmailRotationSessionKey', 'session-email-rotation-ci'],
    ['publicEmailRotationTokenIdentifier', 'clear-email-rotation:otp:' + 'e'.repeat(64)],
    ['publicEmailRotationThrottleKey', 'clear-email-rotation:send:new:' + 'f'.repeat(64)],
    ['publicEntityAdminPurpose', 'verify'],
    ['publicEntityAdminEmail', 'admin@example.invalid'],
    ['publicEntityAdminOrganizationId', 'entity-org-ci'],
    ['publicEntityAdminAccountId', 'entity-user-ci'],
    ['publicEntityAdminTokenIdentifier', 'clear-entity-admin:otp:' + 'a'.repeat(64)],
    ['publicEntityAdminThrottleKey', 'clear-entity-admin:guess:' + 'b'.repeat(64)],
    ['publicGlobalAdminOtpPurpose', 'verify'],
    ['publicGlobalAdminOtpEmail', 'admin@example.invalid'],
    ['publicGlobalAdminOtpEmailHash', 'b'.repeat(64)],
    ['publicGlobalAdminOtpAdminId', 'global-admin-ci'],
    ['publicGlobalAdminOtpTokenIdentifier', 'clear-global-admin:otp:' + 'c'.repeat(64)],
    ['publicGlobalAdminOtpThrottleKey', 'clear-global-admin:guess:' + 'd'.repeat(64)],
  ];
  const expected = {
    publicOrganizationAccessSlug: 'app.current_public_organization_access_slug',
    publicGlobalAdminIdentityEmail: 'app.current_public_global_admin_identity_email',
    publicGlobalAdminIdentityEmailList: 'app.current_public_global_admin_identity_email_list',
    publicGlobalAdminSessionId: 'app.current_public_global_admin_session_id',
    publicGlobalAdminSessionVersion: 'app.current_public_global_admin_session_version',
    publicEmailRotationPurpose: 'app.current_public_email_rotation_purpose',
    publicEmailRotationActor: 'app.current_public_email_rotation_actor',
    publicEmailRotationOrganizationId: 'app.current_public_email_rotation_organization_id',
    publicEmailRotationAccountId: 'app.current_public_email_rotation_account_id',
    publicEmailRotationCurrentEmail: 'app.current_public_email_rotation_current_email',
    publicEmailRotationTargetEmail: 'app.current_public_email_rotation_target_email',
    publicEmailRotationSessionKey: 'app.current_public_email_rotation_session_key',
    publicEmailRotationTokenIdentifier: 'app.current_public_email_rotation_token_identifier',
    publicEmailRotationThrottleKey: 'app.current_public_email_rotation_throttle_key',
    publicEntityAdminPurpose: 'app.current_public_entity_admin_purpose',
    publicEntityAdminEmail: 'app.current_public_entity_admin_email',
    publicEntityAdminOrganizationId: 'app.current_public_entity_admin_organization_id',
    publicEntityAdminAccountId: 'app.current_public_entity_admin_account_id',
    publicEntityAdminTokenIdentifier: 'app.current_public_entity_admin_token_identifier',
    publicEntityAdminThrottleKey: 'app.current_public_entity_admin_throttle_key',
    publicGlobalAdminOtpPurpose: 'app.current_public_global_admin_otp_purpose',
    publicGlobalAdminOtpEmail: 'app.current_public_global_admin_otp_email',
    publicGlobalAdminOtpEmailHash: 'app.current_public_global_admin_otp_email_hash',
    publicGlobalAdminOtpAdminId: 'app.current_public_global_admin_otp_admin_id',
    publicGlobalAdminOtpTokenIdentifier: 'app.current_public_global_admin_otp_token_identifier',
    publicGlobalAdminOtpThrottleKey: 'app.current_public_global_admin_otp_throttle_key',
  };

  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }

  const helper = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const identityContext = readFileSync(new URL('../../lib/super-admin-identity-context.ts', import.meta.url), 'utf8');
  const otp = readFileSync(new URL('../../lib/super-admin-otp.ts', import.meta.url), 'utf8');
  assert.ok(helper.includes('withPublicGlobalAdminOtpContextInTransaction'));
  assert.ok(helper.includes('findPublicGlobalAdminOtpTokenCandidate'));
  assert.ok(identityContext.includes('findPublicGlobalAdminIdentityCandidate'));
  assert.ok(identityContext.includes('findPublicGlobalAdminSessionCandidate'));
  assert.ok(identityContext.includes('findPublicReservedGlobalAdminEmails'));
  assert.ok(otp.includes('findEligibleGlobalAdmin'));
  assert.doesNotMatch(otp, /\bprisma\./);
});


test('Global Admin reserved-email JSON selector supports bounded three-address batches only', async () => {
  const emails = [
    'a'.repeat(242) + '@bbbbbbb.com',
    'c'.repeat(242) + '@ddddddd.com',
    'e'.repeat(242) + '@fffffff.com',
  ];
  const selector = JSON.stringify(emails);
  assert.ok(selector.length > 255 && selector.length <= 1024);
  const fake = createFakeTransaction(selector);
  await withTransactionLocalTenantContext(
    async work => work(fake.transaction),
    selector,
    TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmailList,
    async transaction => assert.equal(transaction, fake.transaction)
  );
  assert.equal(fake.calls[0].values[1], selector);

  await assert.rejects(
    withTransactionLocalTenantContext(
      async work => work(createFakeTransaction('x'.repeat(1025)).transaction),
      'x'.repeat(1025),
      TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmailList,
      async () => undefined
    ),
    /exceeds the supported length/
  );
});

test('public maintenance reads bind purpose and one exact tenant or global-only scope', async () => {
  const entries = [
    ['publicMaintenancePurpose', 'public-maintenance-state'],
    ['publicMaintenanceTenantSlug', 'school-alpha'],
    ['publicMaintenanceTenantSlug', '__global__'],
  ];
  const expected = {
    publicMaintenancePurpose: 'app.current_public_maintenance_purpose',
    publicMaintenanceTenantSlug: 'app.current_public_maintenance_tenant_slug',
  };
  for (const [setting, value] of entries) {
    assert.equal(TENANT_CONTEXT_SETTING_NAMES[setting], expected[setting]);
    const fake = createFakeTransaction(value);
    await withTransactionLocalTenantContext(
      async work => work(fake.transaction),
      value,
      TENANT_CONTEXT_SETTING_NAMES[setting],
      async transaction => assert.equal(transaction, fake.transaction)
    );
    assert.equal(fake.calls.length, 2);
    assert.equal(fake.calls[0].values[0], expected[setting]);
    assert.equal(fake.calls[0].values[1], value);
    assert.equal(fake.calls[1].values[0], expected[setting]);
  }

  const context = readFileSync(new URL('../../lib/tenant-context.ts', import.meta.url), 'utf8');
  const service = readFileSync(new URL('../../lib/maintenance/service.ts', import.meta.url), 'utf8');
  const status = readFileSync(new URL('../../app/api/maintenance/status/route.ts', import.meta.url), 'utf8');
  const notices = readFileSync(new URL('../../app/api/maintenance/notices/route.ts', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../../app/dashboard/provisions/maintenance/page.tsx', import.meta.url), 'utf8');
  assert.ok(context.includes('withPublicMaintenanceStateContextInTransaction'));
  assert.ok(context.includes('withPublicMaintenanceStateContextTransaction'));
  assert.ok(context.includes('PUBLIC_MAINTENANCE_GLOBAL_ONLY_SCOPE'));
  assert.ok(context.includes("SET TRANSACTION READ ONLY"));
  assert.ok(service.includes('withPublicMaintenanceStateContextTransaction('));
  assert.ok(service.includes('withPublicMaintenanceStateContextInTransaction(tx, slug, operation)'));
  assert.ok(service.includes("scopeKey: { in: keys }"));
  assert.ok(!service.includes('prisma.'));
  assert.ok(status.includes('maintenancePublicState(slug)'));
  assert.ok(notices.includes('maintenancePublicState(tenant)'));
  assert.ok(page.includes('withGlobalAdminContextTransaction(principal'));
  assert.ok(page.includes('tx.maintenancePolicy.findMany'));
  assert.ok(page.includes('tx.maintenanceNotice.findMany'));
  assert.ok(page.includes('tx.organization.findMany'));
});

test('shared system audit logger scopes SystemLog inserts to the verified organization', () => {
  const logger = readFileSync(new URL('../../lib/logger.ts', import.meta.url), 'utf8');
  const mobile = readFileSync(new URL('../../app/api/mobile/orgs/[org]/auth/verify-code/route.ts', import.meta.url), 'utf8');
  assert.ok(logger.includes('withOrganizationContextTransaction(normalizedOrganizationId'));
  assert.ok(logger.includes('tx.systemLog.create'));
  assert.ok(!logger.includes('prisma.'));
  assert.ok(mobile.indexOf('getOrgOr404(slug)') < mobile.indexOf('verifyMobileCode(org, email, code)'));
  assert.ok(mobile.indexOf('verifyMobileCode(org, email, code)') < mobile.indexOf('logSystemAction(org.id'));
  assert.ok(mobile.includes('logSystemAction(org.id, officer.fullName'));
});

