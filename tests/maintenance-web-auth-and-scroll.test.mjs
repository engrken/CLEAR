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

test('Global Admin OTP data access is email-scoped and transaction-local', () => {
  const otp = read('lib/super-admin-otp.ts');
  const admin = read('lib/super-admin.ts');
  const context = read('lib/tenant-context.ts');
  const core = read('lib/tenant-context-core.ts');

  assert.doesNotMatch(otp, /\bprisma\./);
  assert.match(otp, /withGlobalAdminOtpContextTransaction/);
  assert.match(otp, /findEligibleGlobalAdminInTransaction/);
  assert.match(otp, /lockOtpThrottleRows/);
  assert.match(otp, /ORDER BY "key" FOR UPDATE/);
  assert.match(otp, /VerificationToken[^;]*FOR UPDATE/);
  assert.match(otp, /token: token\.token/);
  assert.match(otp, /consumed\.count !== 1/);
  assert.match(otp, /withGlobalAdminContextInTransaction/);
  assert.match(otp, /tx\.globalSuperAdmin\.updateMany/);
  assert.ok(otp.includes('globalTx.globalAdminAudit.create'));

  assert.doesNotMatch(admin, /\bprisma\./);
  assert.match(admin, /withGlobalAdminOtpContextTransaction/);
  assert.match(admin, /withGlobalAdminContextTransaction/);
  assert.match(admin, /withGlobalAdminIdentityRegistryContextTransaction/);
  assert.match(admin, /findEligibleGlobalAdminInTransaction/);
  assert.match(admin, /select: \{ email: true \}/,
    'The separate reserved-email registry lookup returns only email values.');

  assert.match(context, /withGlobalAdminOtpContextTransaction/);
  assert.match(context, /withGlobalAdminIdentityRegistryContextTransaction/);
  assert.match(context, /withGlobalAdminContextInTransaction/);
  assert.match(context, /GlobalAdminPrincipalContextError/);
  assert.match(core, /globalAdminOtp: "app\.current_global_admin_otp_email"/);
  assert.match(core, /globalAdminIdentityEmails: "app\.current_global_admin_identity_emails"/);
  assert.match(core, /normalizedEmails\.length > 100/);
  assert.match(core, /withTransactionLocalGlobalAdminOtpContext/);
});

test('Global Admin OTP provider delivery remains outside the email-scoped transaction', () => {
  const otp = read('lib/super-admin-otp.ts');
  const issueStart = otp.indexOf('export async function issueSuperAdminOtp');
  const issueEnd = otp.indexOf('// ----------------------------------------------------------------- VERIFY', issueStart);
  const issue = otp.slice(issueStart, issueEnd);
  const transaction = issue.indexOf('withGlobalAdminOtpContextTransaction');
  const provider = issue.indexOf('await sendEmail');
  assert.ok(transaction > -1 && provider > transaction);
  assert.match(issue, /await tx\.verificationToken\.upsert/);
  assert.match(issue, /await withGlobalAdminOtpContextTransaction\(normalizedEmail/);
});

test('Global Admin OTP response remains enumeration-safe and failed attempts remain bounded', () => {
  const otp = read('lib/super-admin-otp.ts');
  const route = read('app/api/auth/send-otp/route.ts');
  assert.match(otp, /If this email is authorized, a verification code has been sent/);
  assert.match(otp, /MAX_GUESSES = 5/);
  assert.match(otp, /MAX_SENDS_PER_WINDOW = 5/);
  assert.ok(otp.includes('const SEND_COOLDOWN_MS = 60 * 1000;'));
  assert.ok(otp.includes('const LOCK_MS = 30 * 60 * 1000;'));
  assert.match(otp, /timingSafeEqual/);
  assert.match(route, /issueSuperAdminOtp\(email\)/);
  assert.doesNotMatch(route, /console\.log\(.*email/i);
});

test('Global Admin OTP eligibility and throttle rows are locked by one exact email capability', () => {
  const otp = read('lib/super-admin-otp.ts');
  const admin = read('lib/super-admin.ts');
  const context = read('lib/tenant-context.ts');
  const core = read('lib/tenant-context-core.ts');

  assert.match(admin, /FROM "GlobalSuperAdmin" WHERE lower\(btrim\("email"\)\) = \$1 FOR SHARE/);
  assert.match(admin, /withGlobalAdminOtpContextTransaction\(clean/);
  assert.match(core, /app\.current_global_admin_otp_email/);
  assert.match(core, /current_setting\(\$1, true\) AS otp_email/);
  assert.match(context, /withGlobalAdminOtpContextTransaction/);
  assert.match(context, /withGlobalAdminIdentityRegistryContextTransaction/);
  assert.match(context, /withGlobalAdminContextInTransaction/);

  assert.match(otp, /SELECT "key" FROM "AuthThrottle" WHERE "key" IN \(\$1, \$2\) ORDER BY "key" FOR UPDATE/);
  assert.match(otp, /SELECT "identifier" FROM "VerificationToken" WHERE "identifier" = \$1 FOR UPDATE/);
  assert.match(otp, /withGlobalAdminContextInTransaction\(\s*tx,/);
  assert.match(otp, /status: 'Active'/);
  assert.match(otp, /sessionVersion: account\.sessionVersion/);
  assert.match(otp, /BOOTSTRAP_GLOBAL_SIGN_IN/);
  assert.match(otp, /ACTIVATE_GLOBAL_ADMIN/);
  assert.match(otp, /GLOBAL_ADMIN_SIGN_IN/);
});

test('Global Admin OTP email failure deletes only the exact token without exposing identity', () => {
  const otp = read('lib/super-admin-otp.ts');
  assert.match(otp, /catch \{\s*console\.error\('\[admin-otp\] delivery failure \(details suppressed\)'\)/);
  assert.match(otp, /where: \{ identifier: normalizedEmail, token: tokenHash \}/);
  assert.doesNotMatch(otp, /console\.(?:log|error)\([^)]*(?:normalizedEmail|code|tokenHash)/);
});

