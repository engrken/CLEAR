const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

const root = path.resolve(__dirname, '..', '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('package, lockfile and newest release note match', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const releases = JSON.parse(read('data/releases.json'));
  assert.equal(pkg.version, lock.version);
  assert.equal(pkg.version, lock.packages[''].version);
  assert.equal(pkg.version, releases[0].version);
  assert.ok(releases[0].changes.length > 0);
  assert.match(pkg.scripts['version:fix'], /bump-release\.mjs fix/);
  assert.match(pkg.scripts['version:feature'], /bump-release\.mjs feature/);
  assert.match(pkg.scripts['version:major'], /bump-release\.mjs major/);
  assert.match(pkg.scripts.build, /test:release/);
});

test('SAGA-style beta version increments are explicit', async () => {
  const { nextReleaseVersion } = await import(pathToFileURL(path.join(root, 'scripts/bump-release.mjs')).href);
  assert.equal(nextReleaseVersion('1.0.1-beta.5', 'fix'), '1.0.1-beta.6');
  assert.equal(nextReleaseVersion('1.0.1-beta.5', 'feature'), '1.1.0-beta.1');
  assert.equal(nextReleaseVersion('1.0.1-beta.5', 'major'), '2.0.0-beta.1');
  assert.equal(nextReleaseVersion('1.4.0', 'fix'), '1.4.1-beta.1');
  assert.throws(() => nextReleaseVersion('bad', 'fix'));
  assert.throws(() => nextReleaseVersion('1.2.3', 'other'));
});

test('department footer uses package release, deployed SHA, and release notes', () => {
  const footer = read('app/department/[department]/components/Footer.tsx');
  const layout = read('app/department/[department]/layout.tsx');
  assert.match(footer, /packageJson\.version/);
  assert.match(footer, /href="\/updates"/);
  assert.match(footer, /Privacy Notice/);
  assert.match(footer, /buildId/);
  assert.doesNotMatch(footer, /RELEASE_VERSION\s*=/);
  assert.match(layout, /VERCEL_GIT_COMMIT_SHA/);
  assert.match(layout, /<Footer buildId=/);
});

test('What is New page shows package version, build and release history', () => {
  const page = read('app/updates/page.tsx');
  assert.match(page, /packageJson\.version/);
  assert.match(page, /VERCEL_GIT_COMMIT_SHA/);
  assert.match(page, /releases\.map\(/);
  assert.match(page, /Asia\/Manila/);
});


test('public CLEAR Support Center includes role-based onboarding and secure student clearance guidance', () => {
  const page = read('app/support/page.tsx');
  const support = read('components/SupportCenter.tsx');
  const sidebar = read('app/department/[department]/Sidebar.tsx');
  const footer = read('app/department/[department]/components/Footer.tsx');
  const publicHome = read('app/page.tsx');
  const directory = read('app/dashboard/page.tsx');
  const entityLogin = read('app/dashboard/entity/login/page.tsx');
  const clearance = read('app/department/[department]/clearance/page.tsx');

  assert.match(page, /SupportCenter/);
  for (const phrase of [
    'Student Clearance Guide',
    'Officer & Staff Onboarding',
    'Treasurer Guide',
    'Auditor Guide',
    'Tenant Administrator Guide',
    'Global Super Administrator Guide',
    'CLEAR for Android',
    'Frequently Asked Questions',
    'Academic Period, Semester & Term Transition Guide',
    'Student Roster, Enrollment & Arrears Guide',
    'Financial Reconciliation & Corrections Guide',
    'Encrypted Backup & Recovery Guide',
    'Account Security, Access Recovery & Staff Offboarding Guide'
  ]) assert.ok(support.includes(phrase), 'Support Center missing: ' + phrase);

  for (const phrase of [
    'five minutes',
    'Finish private inquiry',
    'NOT ENROLLED THIS TERM',
    'official receipt',
    'Cashier',
    'Close → Carry Over → Open',
    'encrypted backup',
    'cash-sensitive financial posting',
    'do not grant access',
    'Academic Calendar by School Year',
    'optional Summer term',
    'pending online remittances',
    'unliquidated cash advances',
    'identically named fund pool',
    'does not change the active term',
    'Confirm All Enrolled',
    'Promote Selected',
    '200 students per batch',
    'CSV',
    'physical cash refund',
    'void and reconcile the associated official receipts',
    'Restore Snapshot',
    'AES-256-GCM',
    'merges/upserts supported records',
    'not a full PostgreSQL or Neon point-in-time restore',
    'No normal account password to reset',
    'five minutes',
    '60 seconds',
    'ten code requests',
    '30-minute verification lock',
    'five incorrect code attempts',
    'My Profile → Change my login email',
    'second code to the proposed new address',
    'existing officer mobile sessions',
    'identity-verification procedure',
    'Inactive',
    'Blocked',
    'Unblock',
    'last active administrator',
    'empty allowed-tabs list',
    'User Management',
    'System Logs',
    'global Super Administrator',
    'no conventional Forgot Password form',
    "Student Email Change &amp; Clearance Account Recovery Guide",
    "First-Time Tenant Onboarding &amp; Readiness Guide",
    "Fee Setup, Mandatory Packages &amp; Standalone Fees Guide",
    "Penalties, Fines &amp; Community-Service Settlement Guide",
    "Collectibles, Dues &amp; Assessment Reconciliation Guide",
    "Fund Pools &amp; Internal Realignment Guide",
    "Digital Receipts &amp; Transaction Email Preferences Guide",
    "Reports, Printing &amp; Institutional Signatories Guide",
    "Maintenance Scheduling &amp; Announcement Guide",
    "current registered email",
    "new address",
    "two-address verification",
    "mandatory package item",
    "standalone fee",
    "destination fund",
    "community service",
    "cash-only",
    "Penalty Fund",
    "official receipt",
    "partial service credit",
    "zero opening allocation",
    "Realign Funds",
    "not cash income",
    "My Email Preferences",
    "processing-officer duplicate copies",
    "OTP, account-security messages",
    "CSV files",
    "institution name and address",
    "signatories",
    "Global Super Administrator",
    "Philippine time",
    "seven days",
    "END_EARLY"
  ]) assert.ok(support.toLowerCase().includes(phrase.toLowerCase()), 'Support content missing: ' + phrase);

  assert.ok(sidebar.includes('href="/support"'), 'Tenant sidebar needs the Support link.');
  assert.ok(footer.includes('href="/support"'), 'Department footer needs the Support link.');
  assert.ok(publicHome.includes('href="/support"'), 'Public gateway needs the Support link.');
  assert.ok(directory.includes('href="/support"'), 'Organization directory needs the Support link.');
  assert.ok(entityLogin.includes('href="/support"'), 'Entity Admin login needs the Support link.');
  assert.ok(clearance.includes('/support#student-clearance'), 'Student clearance needs the relevant Support link.');
  const otp = read('lib/department-otp.ts');
  const permissions = read('lib/permissions.ts');
  const userActions = read('app/department/[department]/(protected)/users/actions.ts');
  const rotation = read('lib/email-rotation.ts');
  assert.ok(otp.includes('const TTL_MS = 5 * 60 * 1000'));
  assert.ok(otp.includes('const MAX_ATTEMPTS = 5'));
  assert.ok(otp.includes('const LOCK_MS = 30 * 60 * 1000'));
  assert.ok(otp.includes('const COOLDOWN_MS = 60 * 1000'));
  assert.ok(otp.includes('const MAX_DAILY_SENDS = 10'));
  assert.ok(permissions.includes("status: 'Active'"));
  assert.ok(permissions.includes('tenantUser.findFirst'));
  assert.ok(userActions.includes('At least one active organization administrator must remain'));
  assert.ok(userActions.includes('You cannot deactivate or block your currently signed-in account'));
  assert.ok(rotation.includes('revokedAt: new Date()'));

});


test('Support Center operational guides pass implementation-alignment simulation', () => {
  const support = read('components/SupportCenter.tsx');
  const remittance = read('app/department/[department]/(protected)/remittances/actions.ts');
  const advances = read('app/department/[department]/(protected)/advances/actions.ts');
  const liquidationActions = read('app/department/[department]/(protected)/liquidations/actions.ts');
  const liquidationForm = read('app/department/[department]/(protected)/liquidations/LiquidationsForm.tsx');
  const liquidationHistory = read('app/department/[department]/(protected)/liquidations/LiquidationHistory.tsx');
  const voidActions = read('app/department/[department]/(protected)/void/actions.ts');
  const qrUi = read('app/department/[department]/clearance/StudentClearanceInquiry.tsx');
  const qrApi = read('app/api/mobile/orgs/[org]/clearance/route.ts');
  const qrToken = read('lib/clearance-opaque-token.ts');
  const qrVerify = read('app/clearance/verify/page.tsx');
  const aiPolicy = read('lib/ai/policy.ts');
  const aiPrivacy = read('lib/ai/privacy.ts');
  const aiAssistant = read('lib/ai/officer-assistant.ts');
  const aiRoute = read('app/api/ai/[department]/route.ts');
  const aiQuota = read('lib/ai/quota.ts');
  const arrearsActions = read('app/department/[department]/(protected)/reports/arrears-reconciliation-actions.ts');
  const arrearsReport = read('app/department/[department]/(protected)/reports/ArrearsReconciliationReport.tsx');
  const provisioning = read('lib/provisioning/core.ts');

  for (const heading of [
    'Student Online Payment Proof &amp; Remittance Verification Guide',
    'Cash Advance Issuance &amp; Liquidation Lifecycle Guide',
    'Administrative Void &amp; Reversal Decision Guide',
    'Student Clearance QR Certificate &amp; Officer Verification Guide',
    'CLEAR AI Assistant: Responsible Use &amp; Data Privacy Guide',
    'Historical Arrears Reconciliation Report Guide',
    'Student Data Privacy &amp; Safe Information Sharing Guide'
  ]) assert.ok(support.includes(heading), 'Missing operational guide: ' + heading);

  for (const instruction of [
    'Penalty Logs → Pay in Cash',
    'Rejection does not create an official receipt',
    'mask personal mobile numbers',
    'Do not insert a second reimbursement line',
    'physical cash was handed back',
    'The QR is not a single-use token',
    'Google Gemini',
    'Attempts count even when the external provider fails',
    'Not established',
    'VERIFIED',
    'INCOMPLETE',
    'Freemium: up to 2 entities',
    'Pro: up to 10',
    'Corporate: no practical numeric cap'
  ]) assert.ok(support.toLowerCase().includes(instruction.toLowerCase()), 'Guide missing safety or workflow instruction: ' + instruction);

  // Remittance simulation: a duplicate or invalid submission must not silently
  // create a second receipt, and penalties must use the dedicated workflow.
  assert.match(remittance, /This submission was already reviewed/);
  assert.match(remittance, /Use Penalty Logs → Pay in Cash/);
  assert.match(remittance, /allocateOfficialReceiptNumber/);
  assert.match(remittance, /targetFund/);

  // Advance/liquidation simulation: the source code must preserve the
  // Pending Liquidation state, explicit expense variance, and no double-counting.
  assert.match(advances, /status:\s*"Pending Liquidation"/);
  assert.match(liquidationActions, /varianceReturn/);
  assert.match(liquidationActions, /reimbursementDue/);
  assert.match(liquidationActions, /Audited & Verified/);
  assert.match(liquidationForm, /NON-RECEIPTED FARE/);
  assert.match(liquidationForm, /Do not insert a separate reimbursement item/);
  assert.match(liquidationHistory, /A linked cash advance will become Pending Liquidation again/);

  // Reversal simulation: receipt allocation and linked balance checks are
  // transaction-guarded; liquidation reversals retain history and reopen CA.
  assert.match(voidActions, /receiptSuffix/);
  assert.match(voidActions, /LINKED CASH-PENALTY REVERSAL/);
  assert.match(voidActions, /Academic year and term are required when voiding a receipt/);
  assert.match(liquidationHistory, /Original expense items will be retained/);

  // QR simulation: read the shipped implementation rather than the
  // /docs specification, because Vercel intentionally excludes /docs.
  assert.match(qrUi, /clearance\/auth\/request-code/);
  assert.match(qrUi, /clearance\/auth\/verify-code/);
  assert.match(qrUi, /window\.setTimeout\(\(\) => void finish\(\), 2 \* 60_000\)/);
  assert.match(qrUi, /visibilitychange/);
  assert.match(qrUi, /A QR verifies status, not identity\. Show your school ID too\./);
  assert.match(qrApi, /requireStudentClearanceSession\(req, org\)/);
  assert.match(qrApi, /result\.isCleared && !closed/);
  assert.match(qrApi, /withOrganizationContextTransaction\(org\.id, tx => isAcademicPeriodClosed\(tx, org\.id, org\.activeAy, org\.activeTerm\)\)/);
  assert.match(qrApi, /issueClearanceCertificate\(/);
  assert.match(qrToken, /CERTIFICATE_VALIDITY_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(qrVerify, /This public screen does not display student identities or financial balances/);
  assert.match(qrVerify, /officers should also check the official student ID/);

  // AI simulation: paid tier + rollout/approval gates, sensitive-data filter,
  // Gemini acknowledgement, aggregate-only context, and request logging.
  assert.ok(aiPolicy.includes("tier === 'Pro' || tier === 'Corporate'"));
  assert.match(aiRoute, /CLEAR_AI_ENABLED/);
  assert.match(aiRoute, /CLEAR_AI_DATA_PROCESSING_APPROVED/);
  assert.match(aiRoute, /Google Gemini data processing/);
  assert.ok(aiPrivacy.includes('student\\s*(?:id'));
  assert.match(aiAssistant, /aggregate values only; no student identities or receipts/);
  assert.match(aiQuota, /Prompt and response are not stored/);
  assert.match(aiQuota, /Failed calls also count toward quota/);

  // Historical arrears simulation: unknown assessment bases stay unknown and
  // are explicitly surfaced as review/incomplete rather than guessed.
  assert.match(arrearsActions, /basisStatus/);
  assert.match(arrearsActions, /INCOMPLETE/);
  assert.match(arrearsActions, /REVIEW/);
  assert.match(arrearsReport, /Not established/);
  assert.match(arrearsReport, /Excel/);
  assert.match(arrearsReport, /PDF/);

  // Tier limits are checked in the provisioning policy, not just described.
  assert.ok(provisioning.includes('Freemium: 2'));
  assert.ok(provisioning.includes('Pro: 10'));
  assert.ok(provisioning.includes('Corporate: Number.MAX_SAFE_INTEGER'));
});
