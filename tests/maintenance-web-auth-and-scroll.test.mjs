import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('both browser tenant OTP entry points use narrow JSON endpoint, not Server Action POST', () => {
  const helper = read('lib/tenant-login-otp-client.ts');
  const publicLogin = read('app/department/[department]/components/OtpModal.tsx');
  const officerLogin = read('app/department/[department]/LoginModal.tsx');
  assert.match(helper, /\/api\/department\//);
  assert.match(helper, /\/auth\/request-code/);
  assert.match(helper, /method: 'POST'/);
  assert.match(helper, /credentials: 'same-origin'/);
  assert.match(helper, /response\.json\(\)\.catch/);
  for (const source of [publicLogin, officerLogin]) {
    assert.match(source, /requestTenantLoginOtp\(/);
    assert.doesNotMatch(source, /from ['"](?:\.\.\/|\.\/)auth-actions['"]/);
  }
});

test('web OTP API enforces bounded requests and delegates to existing secure unified OTP service', () => {
  const api = read('app/api/department/[department]/auth/request-code/route.ts');
  const source = read('lib/department-otp.ts');
  assert.match(api, /export async function POST/);
  assert.match(api, /raw\.length > 2048/);
  assert.match(api, /email\.length > 254/);
  assert.match(api, /issueDepartmentOtp\(department, email\)/);
  assert.match(source, /isReservedGlobalAdminEmail\(normalizedEmail\)/);
  assert.match(source, /issueSuperAdminOtp\(normalizedEmail\)/);
  assert.match(source, /const COOLDOWN_MS = 60 \* 1000/);
  assert.match(source, /const MAX_DAILY_SENDS = 10/);
  assert.match(source, /const TTL_MS = 5 \* 60 \* 1000/);
});

test('NextAuth allows Global operator recovery but disallows tenant login during FULL', () => {
  const auth = read('auth.ts');
  const verifyGlobal = auth.indexOf('verifySuperAdminOtp(email, code)');
  const policy = auth.indexOf('maintenanceForTenant(department)');
  const tenant = auth.indexOf('verifyDepartmentOtp(department, email, code)');
  assert.ok(verifyGlobal > -1 && policy > verifyGlobal && tenant > policy);
  assert.match(auth, /maintenance\.mode === 'FULL'/);
});

test('Global Administrator OTP completion uses fresh document navigation to prevent stale Bootstrap scroll locks', () => {
  const modal = read('app/dashboard/components/AdminOtpModal.tsx');
  assert.match(modal, /window\.location\.assign\(destination\)/);
  assert.doesNotMatch(modal, /router\.push\(/);
  assert.doesNotMatch(modal, /querySelectorAll\([\s\S]*?\.modal-backdrop/);
  assert.match(modal, /signIn\(/);
});


test('department OTP candidate, issue, verify and demo reviewer writes use exact organization/user/throttle selectors', () => {
  const otp = read('lib/department-otp.ts');
  const mobile = read('lib/mobile/otp.ts');
  const context = read('lib/tenant-context.ts');
  const core = read('lib/tenant-context-core.ts');
  assert.doesNotMatch(otp, /\bprisma\./);
  assert.doesNotMatch(mobile, /\bprisma\./);
  assert.ok(otp.includes('findPublicDepartmentOtpUserCandidate'));
  assert.ok(otp.includes('withPublicDepartmentOtpContextTransaction'));
  assert.ok(otp.includes('withPublicDepartmentOtpThrottleContextInTransaction'));
  assert.ok(otp.includes('departmentOtpEmailHash'));
  assert.ok(otp.includes('isGlobalSuperAdminEmail(normalizedEmail)'));
  assert.ok(otp.includes('issueSuperAdminOtp(normalizedEmail)'));
  assert.ok(mobile.includes('withPublicDepartmentOtpContextTransaction'));
  assert.ok(context.includes('withPublicDepartmentOtpContextInTransaction'));
  assert.ok(context.includes('findPublicDepartmentOtpUserCandidate'));
  for (const setting of [
    'app.current_public_department_otp_purpose',
    'app.current_public_department_otp_organization_id',
    'app.current_public_department_otp_user_id',
    'app.current_public_department_otp_email_hash',
    'app.current_public_department_otp_throttle_key',
  ]) assert.ok(core.includes(setting), setting);
});


test('department OTP reactivation clears only its exact scoped lock key', () => {
  const action = read('app/department/[department]/auth-actions.ts');
  const service = read('lib/department-otp.ts');
  const context = read('lib/tenant-context.ts');
  assert.ok(action.includes('withPublicDepartmentOtpThrottleContextInTransaction'));
  assert.ok(action.includes('const throttleKey = `dept-otp-lock:${target.id}`'));
  assert.ok(action.includes('scopedTx.authThrottle.deleteMany({ where: { key: throttleKey } })'));
  assert.doesNotMatch(service, /\bprisma\./);
  assert.doesNotMatch(read('lib/mobile/otp.ts'), /\bprisma\./);
  assert.ok(service.includes('findPublicDepartmentOtpUserCandidate'));
  assert.ok(service.includes('withPublicDepartmentOtpThrottleContextInTransaction'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicDepartmentOtpThrottleKey'));
});


test('Global Super Admin OTP uses exact bootstrap, token and throttle contexts without root Prisma access', () => {
  const otp = read('lib/super-admin-otp.ts');
  const context = read('lib/tenant-context.ts');
  const core = read('lib/tenant-context-core.ts');

  assert.doesNotMatch(otp, /\bprisma\./);
  assert.ok(otp.includes('findEligibleGlobalAdmin'));
  
  assert.ok(otp.includes('findPublicGlobalAdminOtpTokenCandidate'));
  assert.ok(otp.includes('withPublicGlobalAdminOtpContextTransaction'));
  assert.ok(otp.includes('withPublicGlobalAdminOtpThrottleContextInTransaction'));
  assert.ok(otp.includes('withPublicGlobalAdminOtpTokenContextInTransaction'));
  assert.ok(otp.includes('clear-global-admin:otp:'));
  assert.ok(otp.includes('clear-global-admin:guess:'));
  assert.ok(otp.includes('invitationExpiresAt: { gt: now }'));
  assert.ok(otp.includes('BOOTSTRAP_GLOBAL_SIGN_IN'));
  
  assert.ok(context.includes('findPublicGlobalAdminOtpTokenCandidate'));
  assert.ok(context.includes('SET TRANSACTION READ ONLY'));
  assert.ok(context.includes('withPublicGlobalAdminOtpContextInTransaction'));

  for (const setting of [
    'app.current_public_global_admin_identity_email',
    'app.current_public_global_admin_otp_purpose',
    'app.current_public_global_admin_otp_email_hash',
    'app.current_public_global_admin_otp_email',
    'app.current_public_global_admin_otp_admin_id',
    'app.current_public_global_admin_otp_token_identifier',
    'app.current_public_global_admin_otp_throttle_key',
  ]) assert.ok(core.includes(setting), setting);
});


test('Global Super Admin OTP serializes guess admission before re-reading the exact token', () => {
  const otp = read('lib/super-admin-otp.ts');
  const admission = otp.indexOf('const admitted = await scoped.authThrottle.updateMany');
  const tokenRead = otp.indexOf('const liveToken = await withPublicGlobalAdminOtpTokenContextInTransaction');
  assert.ok(admission >= 0 && tokenRead > admission);
  assert.ok(otp.includes('Undo only its'));
  assert.ok(otp.includes('failedCount: { decrement: 1 }'));
});


test('Global Super Admin identity registry and session guards use exact read-only selectors', () => {
  const admin = read('lib/super-admin.ts');
  const context = read('lib/super-admin-identity-context.ts');
  const core = read('lib/tenant-context-core.ts');

  assert.doesNotMatch(admin, /\bprisma\./);
  assert.ok(admin.includes('findPublicGlobalAdminIdentityCandidate'));
  assert.ok(admin.includes('findPublicGlobalAdminSessionCandidate'));
  assert.ok(admin.includes('findPublicReservedGlobalAdminEmails'));
  assert.ok(context.includes('SET TRANSACTION READ ONLY'));
  assert.ok(context.includes('findPublicGlobalAdminIdentityCandidate'));
  assert.ok(context.includes('findPublicGlobalAdminSessionCandidate'));
  assert.ok(context.includes('findPublicReservedGlobalAdminEmails'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmail'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminIdentityEmailList'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminSessionId'));
  assert.ok(context.includes('TENANT_CONTEXT_SETTING_NAMES.publicGlobalAdminSessionVersion'));

  for (const setting of [
    'app.current_public_global_admin_identity_email',
    'app.current_public_global_admin_session_id',
    'app.current_public_global_admin_session_version',
  ]) assert.ok(core.includes(setting), setting);
});


test('Entity Admin public login uses exact email, account, token and throttle scopes', () => {
  const route = read('app/api/entity-admin/login/route.ts');
  const context = read('lib/entity-admin-login-context.ts');
  const core = read('lib/tenant-context-core.ts');

  assert.doesNotMatch(route, /\bprisma\./);
  assert.ok(route.includes('findPublicEntityAdminCandidates'));
  assert.ok(route.includes('findPublicEntityAdminOtpTokenCandidate'));
  assert.ok(route.includes('withPublicEntityAdminContextTransaction'));
  assert.ok(route.includes('withPublicEntityAdminTokenContextInTransaction'));
  assert.ok(route.includes('withPublicEntityAdminThrottleContextInTransaction'));
  assert.ok(route.includes('FOR SHARE OF tu, org'));
  assert.ok(route.includes('createHmac'));
  assert.ok(context.includes('SET TRANSACTION READ ONLY'));
  assert.ok(context.includes('findPublicEntityAdminCandidates'));
  assert.ok(context.includes('findPublicEntityAdminOtpTokenCandidate'));

  for (const setting of [
    'app.current_public_entity_admin_purpose',
    'app.current_public_entity_admin_email',
    'app.current_public_entity_admin_organization_id',
    'app.current_public_entity_admin_account_id',
    'app.current_public_entity_admin_token_identifier',
    'app.current_public_entity_admin_throttle_key',
  ]) assert.ok(core.includes(setting), setting);
});


test('shared organization permission guard resolves tenant slugs read-only and global targets under global context', () => {
  const guard = read('lib/permissions.ts');
  const context = read('lib/tenant-context.ts');

  assert.doesNotMatch(guard, /\bprisma\./);
  assert.ok(guard.includes('findPublicActiveOrganizationAccessCandidate(slug)'));
  assert.ok(guard.includes('withGlobalAdminContextTransaction('));
  assert.ok(guard.includes('globalAdminPrincipalFromSession(sessionUser)'));
  assert.ok(context.includes('findPublicActiveOrganizationAccessCandidate'));
  const superCheck = guard.indexOf('const isSuper = await isSignedInSuperAdmin(sessionUser)');
  const globalLookup = guard.indexOf('withGlobalAdminContextTransaction(');
  assert.ok(superCheck >= 0 && globalLookup > superCheck);
});


test('backup and restore resolve target organizations only from authenticated tenant/global context', () => {
  const backup = read('app/api/backup/route.ts');
  const restore = read('app/api/restore/route.ts');
  const permissions = read('lib/permissions.ts');

  for (const [name, source] of [['backup', backup], ['restore', restore]]) {
    assert.doesNotMatch(source, /\bprisma\./, name + ' must not use root Prisma for target discovery');
    assert.ok(source.includes('resolveSessionOrganizationTarget'), name + ' must use the session-bound target resolver');
    assert.ok(source.includes('withFinancialContextTransaction'), name + ' must preserve tenant context for data work');
  }
  assert.ok(permissions.includes('resolveSessionOrganizationTarget'));
  assert.ok(permissions.includes('globalAdminPrincipalFromSession(sessionUser)'));
  assert.ok(permissions.includes('findPublicActiveOrganizationAccessCandidate(sessionDepartment)'));
  assert.ok(backup.includes('encryptClearBackup'));
  assert.ok(restore.includes('decryptClearBackup'));
  assert.ok(restore.includes('Cross-tenant record collision'));
});
