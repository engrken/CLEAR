#!/usr/bin/env node
/**
 * v1.6.0 source gate for the approved web-first, READ-ONLY FINANCE release.
 * Play Internal success authorizes a store-distributed AAB for controlled tester QA only, not production.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const read = p => readFileSync(resolve(root, p), 'utf8');
const blockers = [];
const phase = process.argv.includes('--readonly-uat') ? 'readonly-uat' : process.argv.includes('--play-internal') ? 'play-internal' : process.argv.includes('--production') ? 'production' : 'pre-apk';
const config = read('mobile/src/api/config.ts');
const portal = read('mobile/src/app/(officer)/more.tsx');
const student = read('mobile/src/app/(officer)/students.tsx');
const profile = read('mobile/src/app/officer/profile.tsx');
const security = read('mobile/src/lib/biometrics.ts');
const gate = read('lib/mobile/production-readonly.ts');
const bundle = JSON.parse(read('mobile/app.json'));
const eas = JSON.parse(read('mobile/eas.json'));

// Read-only financial policy is an explicit release REQUIREMENT, not a blocker.
// Never let a future environmental flag silently convert the APK to a cashier.
for (const flag of ['PAYMENT_WRITES_ENABLED', 'REMITTANCE_WRITES_ENABLED', 'MOBILE_BUSINESS_WRITES_ENABLED']) {
  if (!new RegExp('export const ' + flag + '\\s*=\\s*false\\s*;').test(config)) {
    blockers.push(flag + ' must remain hard-disabled for web-first v1.6.0');
  }
}
if (!/if \(verb === 'POST' && FINANCIAL_POSTS\.test\(path\)\) return false/.test(gate) ||
    /env\.financialWritesEnabled === true/.test(gate) ||
    /MOBILE_FINANCIAL_WRITES_ENABLED === 'true'/.test(read('lib/mobile/http.ts'))) {
  blockers.push('Mobile cash POST must stay hard-disabled on the backend regardless of deployment flags');
}
if (!read('mobile/src/lib/write-permissions.ts').includes('cashSensitiveActions.has(action)')) {
  blockers.push('Android cash-affecting write grants must be denied regardless of capability replies');
}

if (!/TENANT_OPERATIONS_ENABLED/.test(config) || !/EXPO_PUBLIC_CLEAR_TENANT_OPERATIONS/.test(config)) {
  blockers.push('Tenant operations must remain separately gated');
}
if (!gate.includes('canRunMobileRosterWrites') ||
    !student.includes("canOfferMobileWrite(capability.data, 'students.create'") ||
    !student.includes("canOfferMobileWrite(capability.data, 'students.update'") ||
    !config.includes('STUDENT_ROSTER_WRITES_ENABLED')) {
  blockers.push('Native student roster create/update must be independently server-granted');
}

if (!/requestOfficerEmailChangeCurrentCode/.test(profile) ||
    !/verifyOfficerEmailChangeCurrentCode/.test(profile) ||
    !/confirmOfficerEmailChange/.test(profile)) {
  blockers.push('Native profile email editing must require dual-address OTP');
}
if (!security.includes('SecureStore.setItemAsync(PROOF') ||
    !security.includes('requireAuthentication: true') ||
    !read('mobile/src/app/_layout.tsx').includes('unlockWithBiometrics(identity)') ||
    !read('mobile/src/app/_layout.tsx').includes('biometricPromptActive.current')) {
  blockers.push('Real-device biometric app-lock, prompt background protection and OTP fallback missing');
}

if (!portal.includes('openDepartmentModule(session.org.subdomain, m.webPath!)') ||
    !portal.includes('switchToDepartmentWebPortal') ||
    !read('mobile/src/lib/links.ts').includes('WEB_MODULE_PATHS.has(route)')) {
  blockers.push('First-party role-protected financial web handoff missing');
}

if (!/name="finance-review"/.test(read('mobile/src/app/(officer)/_layout.tsx')) ||
    !/name="void-audit"/.test(read('mobile/src/app/(officer)/_layout.tsx'))) {
  blockers.push('Read-only financial review and Void audit screens missing');
}
if (!existsSync(resolve(root,'mobile/src/app/(officer)/clearance-admin.tsx')) ||
    !read('mobile/src/app/(officer)/_layout.tsx').includes("can('tab-clearance')")) {
  blockers.push('Authorized native officer clearance review is missing');
}
if (!existsSync(resolve(root, 'app/api/mobile/orgs/[org]/users/manage/route.ts')) ||
    !read('mobile/src/app/(officer)/users.tsx').includes('OfficerEditor') ||
    !read('app/api/mobile/orgs/[org]/write-capabilities/route.ts').includes("'tenant.roles.manage'") ||
    !read('lib/mobile/production-readonly.ts').includes('canRunMobileTenantUserManageWrites')) {
  blockers.push('Native officer creation and role/permission editing require independent server authorization');
}
if (!existsSync(resolve(root, 'app/api/mobile/orgs/[org]/setup-review/route.ts')) ||
    !existsSync(resolve(root, 'mobile/src/app/(officer)/setup-review.tsx'))) {
  blockers.push('Financial setup must provide a permissioned native read-only configuration review');
}
if (!existsSync(resolve(root, 'app/api/mobile/orgs/[org]/academic-calendar/route.ts')) ||
    !existsSync(resolve(root, 'mobile/src/app/(officer)/academic-calendar.tsx')) ||
    !gate.includes('canRunMobileAcademicSettingsWrites')) {
  blockers.push('Academic Calendar native configuration needs an audited independent server grant');
}
if (!existsSync(resolve(root,'app/api/mobile/orgs/[org]/report-signatories/route.ts')) ||
    !existsSync(resolve(root,'mobile/src/app/(officer)/report-presentation.tsx')) ||
    !gate.includes('canRunMobileReportSignatoryWrites')) {
  blockers.push('Noncash native report signatories need an independent server capability');
}
if (!existsSync(resolve(root,'app/api/mobile/orgs/[org]/reports/route.ts')) ||
    !existsSync(resolve(root,'app/api/mobile/orgs/[org]/realign-review/route.ts')) ||
    !read('mobile/src/app/(officer)/_layout.tsx').includes("can('tab-transfer')")) {
  blockers.push('Financial reporting and fund movement require safe native role-scoped reviews');
}
if (!existsSync(resolve(root, 'app/api/mobile/orgs/[org]/collectibles/route.ts')) ||
    !existsSync(resolve(root, 'mobile/src/app/(officer)/collectibles.tsx')) ||
    !read('mobile/src/app/(officer)/_layout.tsx').includes("can('tab-collectibles')")) {
  blockers.push('Native Collectibles needs a protected read-only workspace and server route');
}

if (!existsSync(resolve(root,'app/api/mobile/global/write-capabilities/route.ts')) ||
    !read('mobile/src/app/global/provisions/new.tsx').includes('getGlobalManagementCapabilities') ||
    !read('lib/mobile/production-readonly.ts').includes('canRunMobileGlobalTenantOperations')) {
  blockers.push('Native tenant provisioning/management needs independent global server grants');
}
if (!existsSync(resolve(root,'app/api/mobile/global/maintenance/route.ts')) ||
    !existsSync(resolve(root,'mobile/src/app/global/maintenance.tsx')) ||
    !gate.includes('canRunMobileGlobalMaintenanceWrites') ||
    !read('lib/maintenance/rules.ts').includes("path === '/api/mobile/global/maintenance'")) {
  blockers.push('Global Maintenance requires protected native schedule and recovery controls');
}
if (!existsSync(resolve(root, 'app/api/mobile/orgs/[org]/students/manage/route.ts')) ||
    !existsSync(resolve(root, 'app/api/mobile/orgs/[org]/write-capabilities/route.ts'))) {
  blockers.push('Roster server authorization routes missing');
}

const fundReview = read('mobile/src/app/(officer)/realign-review.tsx');
const fundRoute = read('app/api/mobile/orgs/[org]/realign-review/route.ts');
const moduleCatalog = read('mobile/src/lib/module-access.ts');
const forbiddenFundWrites = [
  'prisma.fundTransfer.create(', 'prisma.fundTransfer.update(',
  'prisma.fundTransfer.upsert(', 'prisma.fundTransfer.delete(',
];
if (!fundReview.includes("api.getRealignmentReview(session,undefined,scope)") ||
    !fundReview.includes("api.getRealignmentReview(session,cursor,scope)") ||
    !fundRoute.includes("requireMobileOfficer(req,slug,'tab-transfer')") ||
    !fundRoute.includes("q.get('scope')") ||
    !fundRoute.includes("scopeRaw!=='active'&&scopeRaw!=='all'") ||
    forbiddenFundWrites.some(pattern => fundRoute.includes(pattern))) {
  blockers.push('All-period fund history must remain paginated, tenant/tab-authorized and GET-only');
}
if (!moduleCatalog.includes("'arrears-reconciliation'") ||
    !moduleCatalog.includes("'cashier-safekeeping'") ||
    !moduleCatalog.includes("availability: 'web-only'")) {
  blockers.push('Arrears reconciliation and cashier custody must be visible as secure-web-only workflows');
}
if (!existsSync(resolve(root, 'tests/mobile-fund-transfer-history.test.mjs'))) {
  blockers.push('v1.6.0 mobile fund-history security contract test is missing');
}

if (bundle.expo?.version !== '1.6.0' ||
    bundle.expo?.android?.package !== 'com.rupertbulquerin.clear' ||
    !Number.isSafeInteger(bundle.expo?.android?.versionCode) ||
    bundle.expo.android.versionCode <= 15) {
  blockers.push('Android package identity/versionCode has not been staged for v1.6.0');
}
const readonlyUat = phase === 'readonly-uat';
const profileUat = eas.build?.[readonlyUat ? 'live-readonly-internal' : 'v16-uat'];
const prodAab = eas.build?.production;
const prodUrl = 'https://clearsys.vercel.app/api/mobile';
const expectedUatReleaseKind = readonlyUat ? 'live-readonly-internal' : 'v16-production-uat';
const uatWriteFlagsAreSafe = readonlyUat
  ? profileUat?.env?.EXPO_PUBLIC_CLEAR_TENANT_OPERATIONS !== 'true' &&
    profileUat?.env?.EXPO_PUBLIC_CLEAR_STUDENT_ROSTER_WRITES !== 'true'
  : profileUat?.env?.EXPO_PUBLIC_CLEAR_TENANT_OPERATIONS === 'false' &&
    profileUat?.env?.EXPO_PUBLIC_CLEAR_STUDENT_ROSTER_WRITES === 'true';
if (profileUat?.distribution !== 'internal' || profileUat.android?.buildType !== 'apk' ||
    profileUat.environment !== 'production' || profileUat.autoIncrement !== true ||
    profileUat.env?.EXPO_PUBLIC_API_URL !== prodUrl ||
    profileUat.env?.EXPO_PUBLIC_CLEAR_RELEASE_KIND !== expectedUatReleaseKind ||
    !uatWriteFlagsAreSafe) {
  blockers.push(readonlyUat
    ? 'Read-only device UAT must use the pinned Production APK profile with native roster and tenant writes disabled'
    : phase === 'play-internal'
      ? 'Play Internal AAB must retain the v1.6 server-authorized roster-write UAT contract and pinned Production API'
      : 'Write-enabled roster UAT must target the pinned Production APK profile with independently server-granted student roster editing');
}
if (eas.cli?.appVersionSource !== 'remote' ||
    prodAab?.environment !== 'production' ||
    prodAab?.autoIncrement !== true ||
    (prodAab?.distribution !== undefined && prodAab.distribution !== 'store') ||
    prodAab?.android?.buildType !== 'app-bundle' ||
    prodAab.env?.EXPO_PUBLIC_API_URL !== prodUrl ||
    prodAab.env?.EXPO_PUBLIC_CLEAR_RELEASE_KIND !== 'v16-production' ||
    prodAab.env?.EXPO_PUBLIC_CLEAR_TENANT_OPERATIONS !== 'false' ||
    prodAab.env?.EXPO_PUBLIC_CLEAR_STUDENT_ROSTER_WRITES !== 'true') {
  blockers.push('Play AAB must use the remote-versioned v1.6 Production/store profile, server-authorized roster editing and read-only finance policy');
}
const productionSubmit = eas.submit?.production?.android;
if (productionSubmit?.releaseStatus !== 'draft' || productionSubmit?.track === 'production') {
  blockers.push('The generic production submit profile must remain draft and must not target the public Production track');
}
const playWorkflow = read('mobile/.eas/workflows/clear-v16-play-internal-aab.yml');
const circleConfig = read('.circleci/config.yml');
if (!circleConfig.includes('known_play_version_floor=17') ||
    !circleConfig.includes('minimum_version_code=$(( remote_version_code > known_play_version_floor ? remote_version_code + 1 : known_play_version_floor + 1 ))')) {
  blockers.push('CircleCI must preserve the current developer-confirmed live Play versionCode 17 as a floor and require a strictly newer EAS build version');
}
const approvedUploadFingerprint = 'C7169C0929348A3771A961315FEC28867C8A2DB4F1258DC1DB2CF8B23F41C1A5';
const configuredUploadFingerprint = read('mobile/android-upload-certificate.sha256').replace(/[^a-f0-9]/gi, '').toUpperCase();
if (configuredUploadFingerprint !== approvedUploadFingerprint) {
  blockers.push('The static Play Upload key certificate fingerprint does not match the previously approved EAS upload key');
}
if (!playWorkflow.includes('RELEASE_CLEAR_V16_PLAY_INTERNAL') ||
    !playWorkflow.includes('profile: production') ||
    !playWorkflow.includes('type: build') ||
    !playWorkflow.includes('type: submit') ||
    !playWorkflow.includes('profile: play-internal') ||
    !playWorkflow.includes('before_submit') ||
    !playWorkflow.includes('verify-android-play-aab.mjs') ||
    !playWorkflow.includes('verify-android-upload-certificate.mjs') ||
    !playWorkflow.includes('inputs.minimum_version_code') ||
    !playWorkflow.includes('minimum_code < 18') ||
    !playWorkflow.includes('inputs.expected_git_sha')) {
  blockers.push('Google Play workflow must build, verify exact AAB metadata and upload-key signature, then submit only to the Internal track');
}

const playInternalSubmit = eas.submit?.['play-internal']?.android;
if (playInternalSubmit?.track !== 'internal' || playInternalSubmit?.releaseStatus !== 'completed') {
  blockers.push('Google Play Internal Testing submission must target only the internal track and complete the internal tester release');
}

if (phase === 'production') {
  if (process.env.CLEAR_ANDROID_V16_UAT_APPROVED !== 'true') blockers.push('Signed Android v1.6.0 device UAT has not been approved');
  if (process.env.CLEAR_ANDROID_V16_PLAY_VERSIONCODE_CONFIRMED !== 'true') blockers.push('Google Play versionCode and upload signing are not verified');
  if (process.env.CLEAR_ANDROID_V16_ROSTER_UAT_APPROVED !== 'true') blockers.push('Native roster write UAT against authorized isolated data is not approved');
}
if (blockers.length) {
  console.error(`Android v1.6.0 ${phase} NOT RELEASE-READY:`);
  blockers.forEach((reason, index) => console.error(`  ${index + 1}. ${reason}`));
  process.exitCode = 1;
} else if (phase === 'play-internal') {
  console.log('Android v1.6.0 Play Internal static safety gate PASSED. This authorizes an AAB build for internal-track QA only; it does not submit to Google Play or authorize Production rollout.');
} else {
  console.log(`Android v1.6.0 ${phase} static safety gate PASSED. A signed APK, device UAT and separately authorized roster writes are still required.`);
}
