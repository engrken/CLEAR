import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('web and global mobile tenant lifecycle share one verified global transaction engine', () => {
  const web = file('app/dashboard/provisions/actions.ts');
  const core = file('lib/provisioning/core.ts');
  const api = file('app/api/mobile/global/provisions/route.ts');
  const manage = file('app/api/mobile/global/provisions/manage/route.ts');
  assert.ok(web.includes('const { actorEmail, principal } = await verifiedSuperAdmin()'));
  for (const [method, call] of [
    ['provisionEntityWithTier', 'provisionEntityWithTierCore(actorEmail, data, principal)'],
    ['updateOrganizationTier', 'updateOrganizationTierCore(actorEmail, orgId, newTier, principal)'],
    ['updateOrganizationStatus', 'updateOrganizationStatusCore(actorEmail, orgId, newStatus, principal)'],
    ['updateOrganizationSchoolGroup', 'updateOrganizationSchoolGroupCore(actorEmail, orgId, newGroup, principal)'],
  ]) {
    assert.ok(web.includes(call), method);
  }
  for (const method of [
    'provisionEntityWithTierCore', 'updateOrganizationTierCore',
    'updateOrganizationStatusCore', 'updateOrganizationSchoolGroupCore',
  ]) {
    assert.ok(core.includes('export async function ' + method + '('), method);
  }
  assert.match(core, /globalPrincipal: GlobalAdminTransactionPrincipal/);
  assert.ok((core.match(/withGlobalAdminContextTransaction\(globalPrincipal/g) || []).length >= 3);
  assert.ok(core.includes('withGlobalAdminContextTransaction(authority, provisionInTransaction, transactionOptions)'));
  assert.ok(core.includes('withVerifiedPublicOrganizationRegistrationTransaction'));
  assert.match(api, /requireGlobalMobileAdmin\(req\)/);
  assert.match(api, /withGlobalAdminContextTransaction\(principal, tx => tx\.organization\.findMany/);
  assert.match(api, /provisionEntityWithTierCore\(identity\.email,[\s\S]+?\}, principal\)/);
  assert.match(manage, /withGlobalAdminContextTransaction\(principal, tx => tx\.organization\.findUnique/);
  assert.match(manage, /updateOrganizationStatusCore\(identity\.email, org\.id, body\.value as OrganizationStatus, principal\)/);
  assert.match(manage, /updateOrganizationTierCore\(identity\.email, org\.id, body\.value as SubscriptionTier, principal\)/);
  assert.match(manage, /updateOrganizationSchoolGroupCore\(identity\.email, org\.id, body\.value as string, principal\)/);
  assert.match(core, /isConfiguredBootstrapAdminEmail\(adminEmail\)/);
  assert.match(core, /TransactionIsolationLevel\.Serializable/);
  assert.match(core, /academicPeriodConfig\.create/);
  assert.match(core, /PRESET_ROLE_TABS\.admin/);
  assert.match(core, /systemLog\.create/);
  assert.match(core, /checkGroupLimit\(existingGroupMembers\.length \+ 1/);
});

test('global provisioning requires registered superadmin and independently gated Preview or Production', () => {
  const paths = [
    'app/api/mobile/global/provisions/route.ts',
    'app/api/mobile/global/provisions/manage/route.ts',
  ];
  for (const path of paths) {
    const route = file(path);
    assert.match(route, /requireGlobalMobileAdmin\(req\)/, path);
    assert.match(route, /requireAndroidProvisioningPreview\(\)/, path);
    assert.doesNotMatch(route, /export const DELETE|export const PATCH|export const PUT/, path);
  }
  const policy = file('lib/mobile/provisioning-policy.ts');
  assert.match(policy, /VERCEL_ENV === 'preview'/);
  assert.match(policy, /VERCEL_GIT_COMMIT_REF === 'android-parity-integration'/);
  assert.match(policy, /VERCEL_ENV === 'production'/);
  assert.match(policy, /VERCEL_GIT_COMMIT_REF === 'main'/);
  assert.match(policy, /MOBILE_TENANT_OPERATIONS_ENABLED === 'true'/);
  assert.match(policy, /if \(!preview && !authorizedProduction\)/);
});

test('tenant changes require explicit server-side confirmation, and deletion remains web-only', () => {
  const create = file('app/api/mobile/global/provisions/route.ts');
  const manage = file('app/api/mobile/global/provisions/manage/route.ts');
  assert.match(create, /PROVISION \$\{slug\}/);
  assert.match(manage, /MANAGE \$\{org\.subdomain\}/);
  assert.match(manage, /updateOrganizationTierCore/);
  assert.match(manage, /updateOrganizationStatusCore/);
  assert.match(manage, /updateOrganizationSchoolGroupCore/);
  assert.doesNotMatch(manage, /deleteOrganization|\.delete\(/);
  assert.doesNotMatch(create, /deleteOrganization|\.delete\(/);
});

test('global provisioning screens are guarded and officer overview remains role-based', () => {
  const nav = file('mobile/src/app/_layout.tsx');
  for (const path of ['global/provisions/index','global/provisions/new','global/provisions/[id]']) {
    assert.ok(nav.includes(path), path);
  }
  const globals = nav.indexOf('guard={!!globalSession && !session}');
  assert.ok(globals >= 0 && nav.indexOf('global/provisions/new',globals) > globals);
  const home = file('mobile/src/app/(officer)/home.tsx');
  assert.match(home, /can\('tab-overview'\)/);
  const api = file('mobile/src/api/http.ts');
  assert.match(api, /listManagedTenants: /);
  assert.match(api, /provisionTenant: /);
  assert.match(api, /manageTenant: /);
  assert.match(file('mobile/src/api/config.ts'), /PAYMENT_WRITES_ENABLED\s*=\s*false/);
});
