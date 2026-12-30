import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const cashierCore = () => read('lib/financial/authorized-payment.ts');


test('web cashier retains authorization before delegating to shared posting core', () => {
  const webAction = read('app/department/[department]/(protected)/collections/actions.ts');
  assert.match(webAction, /await requireTabAccess\("tab-payment", cleanDepartment\)/);
  assert.match(webAction, /return postAuthorizedPayment\(cleanDepartment, data, officer, \{/);
  assert.match(webAction, /id: String\(officer\.organizationId\)/);
  assert.match(webAction, /subdomain: cleanDepartment/);
  const mobileRoute = read('app/api/mobile/orgs/[org]/payments/route.ts');
  assert.match(mobileRoute, /requireMobileOfficer\(req, slug, 'tab-payment'\)/);
  assert.match(mobileRoute, /postAuthorizedPayment\(org\.subdomain[\s\S]*?officer, \{ id: org\.id, subdomain: org\.subdomain \}\)/);
});

test('both posting paths allocate receipts on the server', () => {
  for (const path of ['lib/financial/authorized-payment.ts', 'app/department/[department]/(protected)/remittances/actions.ts']) {
    const source = read(path);
    assert.ok(source.includes('await allocateOfficialReceiptNumber(tx, org.id)'), path);
  }
});

test('collection schema retains package-compatible receipt uniqueness', () => {
  const model = read('prisma/schema.prisma').split('model Collection {')[1].split('model CollectionSetup')[0];
  assert.ok(model.includes('@@unique([organizationId, orNumber, itemDescription])'));
  assert.ok(!model.includes('@@unique([organizationId, orNumber])'));
});

test('financial posting uses Serializable transactions and bounded retries', () => {
  const source = read('lib/financial-transaction.ts');
  assert.ok(source.includes('TransactionIsolationLevel.Serializable'));
  assert.ok(source.includes('P2034'));
  assert.ok(source.includes('maxAttempts'));
});

test('receipt allocator uses the database sequence and duplicate check', () => {
  const source = read('lib/receipt-number.ts');
  assert.ok(source.includes("nextval('clear_receipt_sequence'::regclass)"));
  assert.ok(source.includes('receiptNumberConflictWhere(organizationId, orNumber)'));
  assert.ok(source.includes('lockReceiptNumber(tx, organizationId, orNumber)'));
});

test('receipt form uses server-issued OR number', () => {
  const form = read('app/department/[department]/(protected)/collections/CollectionsForm.tsx');
  assert.ok(form.includes('orNumber: result.orNumber'));
  assert.ok(!form.includes('setOrNumber'));
});

test('online remittance approval is atomic and rejects a second reviewer', () => {
  const source = read('app/department/[department]/(protected)/remittances/actions.ts');
  assert.ok(source.includes('await withFinancialTransaction(async (tx) => {'));
  assert.ok(source.includes('await tx.onlineRemittance.updateMany('));
  assert.ok(source.includes('if (updated.count !== 1)'));
  assert.ok(source.includes('await tx.collection.create('));
});

test('collection posting keeps ledger and receipt writes in the same transaction', () => {
  const source = cashierCore();
  assert.ok(source.includes('withFinancialTransaction(async (tx) => {'));
  assert.ok(source.includes('await tx.collection.create('));
  assert.ok(source.includes('await enqueuePaymentReceipt(tx,'));
});

test('cashier payment requests are durable and safe to retry', () => {
  const action = cashierCore();
  const form = read('app/department/[department]/(protected)/collections/CollectionsForm.tsx');
  const schema = read('prisma/schema.prisma');
  assert.ok(schema.includes('model PaymentRequest {'));
  assert.ok(schema.includes('@@unique([organizationId, requestId])'));
  assert.ok(action.includes('await tx.paymentRequest.findUnique('));
  assert.ok(action.includes('priorRequest.payloadHash !== payloadHash'));
  assert.ok(action.includes('await tx.paymentRequest.create('));
  assert.ok(action.includes('if (!liveReceipt)'));
  assert.ok(form.includes('pendingPayment.current.requestId'));
  assert.ok(form.includes('crypto.randomUUID()'));
});
test('fee names cannot be ambiguous across categories in cashier history', () => {
  const action = cashierCore();
  assert.ok(action.includes('const categoriesByName = new Map<string, Set<string>>()'));
  assert.ok(action.includes('Reconcile the historical receipt before posting'));
});

test('cashier refuses forged fees without a unique configured assessment', () => {
  const action = cashierCore();
  assert.ok(action.includes('const matchingSetups = await tx.collectionSetup.findMany('));
  assert.ok(action.includes('matchingSetups.length !== 1'));
  assert.ok(action.includes('const rateCents = toCents(setup.amount)'));
  assert.ok(!action.includes('toCents(money(data.standardRate, "Standard rate"))'));
});

test('server payments validate real configured funds', () => {
  const cashier = cashierCore();
  const remittances = read('app/department/[department]/(protected)/remittances/actions.ts');
  assert.ok(cashier.includes('configuredFunds = await tx.fund.findMany('));
  assert.ok(remittances.includes('configuredFunds = await tx.fund.findMany('));
});

test('remittance category uses the actual fee setup for collectible posting', () => {
  const remittances = read('app/department/[department]/(protected)/remittances/actions.ts');
  assert.ok(remittances.includes('category: selection.category'));
  assert.ok(remittances.includes('selectConfiguredRemittanceFee(periodSetups.map('));
  assert.ok(remittances.includes('selectConfiguredRemittanceFee(configuredSetups.map('));
  assert.ok(!remittances.includes('previous + amountCents;'));
  assert.ok(remittances.includes('category: entries[0].category, itemDescription, amountCents'));
});

test('fund restoration only recreates receipt-backed orphan configurations without changing totals', () => {
  const setup = read('app/department/[department]/(protected)/setup/actions.ts');
  assert.ok(setup.includes('const historicReceiptCount = await tx.collection.count('));
  assert.ok(setup.includes('orphanRestorations.push(row.fundName)'));
  assert.ok(setup.includes('ledger.totalRemaining * 100'));
  assert.ok(setup.includes('row.amount !== 0'));
});

test('public proof input never offers arbitrary fee text', () => {
  const client = read('app/department/[department]/clearance/ClearanceClientView.tsx');
  assert.ok(client.includes('formData.append("category", selectedFee.category)'));
  assert.ok(!client.includes('<option value="Other">'));
  assert.ok(!client.includes('<option value="Penalty Arrears">'));
});

test('public payment throttle uses unambiguous timestamptz casts', () => {
  const remittances = read('app/department/[department]/(protected)/remittances/actions.ts');
  assert.ok(!remittances.includes("AT TIME ZONE 'UTC'"));
});

test('remittance retry verifies original live receipt', () => {
  const source = read('app/department/[department]/(protected)/remittances/actions.ts');
  assert.ok(source.includes('String(remit.status || "").toUpperCase() === "VERIFIED"'));
  assert.ok(source.includes('if (!prior) throw new Error('));
});


test('financial transactions install tenant context and revalidate authority on each attempt', () => {
  const source = read('lib/financial-transaction.ts');
  assert.ok(source.includes('TENANT_CONTEXT_SETTING_NAMES.organization'));
  assert.ok(source.includes('withTransactionLocalTenantContext'));
  assert.ok(source.includes('await revalidateFinancialAuthority(contextualTx, tenantContext)'));
  assert.ok(source.includes('TransactionIsolationLevel.Serializable'));
  assert.ok(source.includes('P2034'));
  assert.ok(source.includes('hasTabAccess(officer.role, officer.allowedTabs, authority.requiredTab)'));
  assert.ok(source.includes('lockOrganizationAuthorityRow'));
  assert.ok(source.includes('lockTenantUserAuthorityRow'));
  assert.ok(source.includes('lockGlobalSuperAdminAuthorityRow'));
  const globalAuthority = source.indexOf('if (authority.kind === "global-admin")');
  const globalAdminLock = source.indexOf('lockGlobalSuperAdminAuthorityRow', globalAuthority);
  const globalOrganizationLock = source.indexOf('lockOrganizationAuthorityRow', globalAuthority);
  assert.ok(globalAuthority >= 0 && globalAdminLock > globalAuthority && globalOrganizationLock > globalAdminLock,
    'Global Admin lock order must be GlobalSuperAdmin then Organization.');
  const ordinaryAuthority = source.indexOf('// Ordinary tenant and public authority');
  const tenantOrganizationLock = source.indexOf('lockOrganizationAuthorityRow', ordinaryAuthority);
  const tenantUserLock = source.indexOf('lockTenantUserAuthorityRow', ordinaryAuthority);
  assert.ok(ordinaryAuthority >= 0 && tenantOrganizationLock > ordinaryAuthority &&
    tenantUserLock > tenantOrganizationLock,
    'Tenant lock order must remain Organization then TenantUser.');
  const locks = read('lib/tenant-principal-lock.ts');
  assert.ok(locks.includes('FOR SHARE'));
});

test('financial posting, remittance decisions, public submissions, and voids supply explicit authority', () => {
  const payment = read('lib/financial/authorized-payment.ts');
  const remittances = read('app/department/[department]/(protected)/remittances/actions.ts');
  const voids = read('app/department/[department]/(protected)/void/actions.ts');
  assert.ok(payment.includes('financialTenantContextForOfficer(org.id, officer, "tab-payment")'));
  assert.ok(remittances.includes('financialTenantContextForOfficer(org.id, officer, "tab-remittances")'));
  assert.ok(remittances.includes('authority: { kind: "public" }'));
  assert.ok(voids.includes('financialTenantContextForOfficer(organization.id, officer, "tab-void")'));
});


test('public remittance submission revalidates scalar student ownership in the tenant write transaction', () => {
  const source = read('app/department/[department]/(protected)/remittances/actions.ts');
  const start = source.indexOf('export async function submitOnlineRemittance(');
  const end = source.indexOf('export async function submitOnlineRemittanceDirect(', start);
  assert.ok(start >= 0 && end > start, 'public submission function boundaries must be present');
  const submit = source.slice(start, end);
  const lookup = submit.indexOf('const student = await tx.student.findFirst(');
  const insert = submit.indexOf('await tx.onlineRemittance.create(');
  assert.ok(lookup >= 0 && insert > lookup, 'student lookup must precede the remittance insert in the same transaction');
  assert.ok(!submit.includes('prisma.student.findFirst('), 'student ownership must not be trusted from a pre-transaction root query');
  assert.match(submit, /where:\s*\{\s*organizationId: orgId,[\s\S]*?studentId:\s*\{ equals: targetStudentId, mode: 'insensitive' \}/);
  assert.ok(submit.includes('studentId: student.studentId'));
  assert.ok(submit.includes('studentName: student.fullName'));
  assert.ok(submit.includes('registered student ${student.studentId}'));
});

test('mobile cashier preflight and final posting each revalidate live tab-payment authority', () => {
  const mobileRoute = read('app/api/mobile/orgs/[org]/payments/route.ts');
  assert.ok(mobileRoute.includes("requireMobileOfficer(req, slug, 'tab-payment')"));
  const preflightStart = mobileRoute.indexOf('const preflight = await withFinancialTransaction(async tx =>');
  const preflightEnd = mobileRoute.indexOf('const { student, setup, accountingDate, standardRate } = preflight;', preflightStart);
  assert.ok(preflightStart >= 0 && preflightEnd > preflightStart, 'mobile fee/student preflight is transaction-bound');
  const preflight = mobileRoute.slice(preflightStart, preflightEnd);
  assert.ok(preflight.includes('tx.student.findFirst('));
  assert.ok(preflight.includes('tx.collectionSetup.findFirst('));
  assert.ok(preflight.includes('tx.paymentRequest.findUnique('));
  assert.ok(preflight.includes("financialTenantContextForOfficer(org.id, officer, 'tab-payment')"));
  assert.doesNotMatch(preflight, /\bprisma\s*\./, 'preflight must not escape to root Prisma');

  const core = cashierCore();
  const postingStart = core.indexOf('const postOnce = async () => withFinancialTransaction(async (tx) =>');
  const postingEnd = core.indexOf('}, { tenantContext: financialTenantContextForOfficer(org.id, officer, "tab-payment") });', postingStart);
  assert.ok(postingStart >= 0 && postingEnd > postingStart, 'shared final posting transaction is present');
  const posting = core.slice(postingStart, postingEnd);
  assert.ok(posting.includes('tx.student.findFirst('));
  assert.ok(posting.includes('tx.collectionSetup.findMany('));
  assert.ok(posting.includes('tx.collection.create('));
  assert.ok(posting.includes('tx.paymentRequest.create('));
  assert.ok(posting.includes('lockReceiptNumber(tx, org.id, "REQ-" + requestId.toUpperCase())'));
  assert.ok(posting.includes('assertOpenCollectionPeriod(tx, org.id, ay, term)'));
  assert.doesNotMatch(posting, /\bprisma\s*\./, 'final posting must not escape to root Prisma');
  assert.ok(postingEnd > postingStart, 'final transaction is bound to the live officer and tab');
});

test('receipt resend and retry serialize with voids and revalidate inside the same transaction', () => {
  const history = read('app/department/[department]/(protected)/collections/history/actions.ts');
  const voids = read('app/department/[department]/(protected)/void/actions.ts');
  assert.ok(history.includes('import { lockReceiptNumber } from "@/lib/receipt-number"'));
  const resendStart = history.indexOf('export async function resendCollectionsReceipt(');
  const retryStart = history.indexOf('export async function retryFailedCollectionsReceipt(', resendStart);
  assert.ok(resendStart >= 0 && retryStart > resendStart);
  const resend = history.slice(resendStart, retryStart);
  const resendLock = resend.indexOf('await lockReceiptNumber(tx, organizationId, baseOr)');
  const resendRead = resend.indexOf('await getReceiptLines(organizationId, baseOr, tx)');
  const resendEnqueue = resend.indexOf('await enqueueAccountingNotice(tx,');
  assert.ok(resendLock >= 0 && resendRead > resendLock && resendEnqueue > resendRead,
    'resend must lock, reload/validate the receipt and enqueue using one transaction client');
  assert.ok(resend.includes('receiptStatus(rows) !== "Valid"'));
  assert.ok(resend.includes('await tx.student.findFirst('));
  assert.doesNotMatch(resend, /\bprisma\s*\./);

  const retry = history.slice(retryStart);
  const retryLock = retry.indexOf('await lockReceiptNumber(tx, organizationId, baseOr)');
  const retryRead = retry.indexOf('await getReceiptLines(organizationId, baseOr, tx)');
  const retryCandidates = retry.indexOf('await tx.digitalReceiptDelivery.findMany(');
  const retryReset = retry.indexOf('await tx.digitalReceiptDelivery.updateMany(');
  assert.ok(retryLock >= 0 && retryRead > retryLock && retryCandidates > retryRead && retryReset > retryCandidates,
    'retry must lock and validate the receipt before resetting delivery rows in the same transaction');
  assert.ok(retry.includes('receiptStatus(rows) !== "Valid"'));
  assert.ok(retry.includes('const retryAt = new Date()'));
  assert.ok(retry.includes('{ status: "Sending", nextAttemptAt: { lte: retryAt } }'),
    'an active SMTP lease must not be reset by a manual retry');
  assert.ok(retry.includes('nextAttemptAt: item.nextAttemptAt'),
    'delivery update must fence the exact lease observed by the transaction');
  assert.doesNotMatch(retry, /\bprisma\s*\./);

  const voidBranch = voids.slice(voids.indexOf('if (category === "collections")'));
  const voidLock = voidBranch.indexOf('await lockReceiptNumber(tx, organization.id, lockKey)');
  const voidRead = voidBranch.indexOf('const first = await tx.collection.findFirst(');
  assert.ok(voidLock >= 0 && voidRead > voidLock,
    'void must acquire the shared receipt lock before reading and mutating receipt state');
});

test('official receipt dispatch shares the receipt lock and void blocks active SMTP claims', () => {
  const dispatcher = read('lib/digital-receipts.ts');
  const voids = read('app/department/[department]/(protected)/void/actions.ts');
  assert.ok(dispatcher.includes('import { lockReceiptNumber } from "@/lib/receipt-number"'));
  const dueType = dispatcher.slice(dispatcher.indexOf('type DueReceiptCandidate ='), dispatcher.indexOf('type ReceiptClaim ='));
  assert.ok(dueType.includes('documentType: string'));
  assert.ok(dueType.includes('referenceNo: string'));
  const claimStart = dispatcher.indexOf('const claim = await withOrganizationContextTransaction(');
  const claimEnd = dispatcher.indexOf('if (claim.kind === "lost")', claimStart);
  assert.ok(claimStart >= 0 && claimEnd > claimStart);
  const claim = dispatcher.slice(claimStart, claimEnd);
  const lock = claim.indexOf('await lockReceiptNumber(tx, candidate.organizationId, current.referenceNo)');
  const reread = claim.indexOf('const latest = await tx.digitalReceiptDelivery.findFirst(');
  const pendingReceiptCheck = claim.indexOf('const receiptLines = await tx.collection.findMany(');
  const smtpReturn = claim.indexOf('kind: "send"');
  assert.ok(lock >= 0 && reread > lock && pendingReceiptCheck > reread && smtpReturn > pendingReceiptCheck,
    'dispatcher must lock/reload receipt state before claiming SMTP delivery');
  const voidBranch = voids.slice(voids.indexOf('if (category === "collections")'));
  const inFlight = voidBranch.indexOf('const inFlightReceiptEmail = await tx.digitalReceiptDelivery.findFirst(');
  const voidUpdate = voidBranch.indexOf('const updated = await tx.collection.updateMany(');
  assert.ok(inFlight >= 0 && voidUpdate > inFlight,
    'void must reject an active SMTP claim before changing receipt allocations');
  assert.ok(voidBranch.slice(inFlight, voidUpdate).includes('status: "Sending"'));
});

test('receipt delivery provider I/O stays post-commit and void lock order is deterministic', () => {
  const history = read('app/department/[department]/(protected)/collections/history/actions.ts');
  const voids = read('app/department/[department]/(protected)/void/actions.ts');
  const dispatcher = read('lib/digital-receipts.ts');

  const resendStart = history.indexOf('export async function resendCollectionsReceipt(');
  const retryStart = history.indexOf('export async function retryFailedCollectionsReceipt(', resendStart);
  const retryEnd = history.length;
  const resend = history.slice(resendStart, retryStart);
  const retry = history.slice(retryStart, retryEnd);
  const resendCommitBoundary = resend.indexOf('}, tenantContext);');
  const resendDispatch = resend.indexOf('scheduleDigitalReceiptDispatch(organizationId, eventKey)');
  assert.ok(resendCommitBoundary >= 0 && resendDispatch > resendCommitBoundary,
    'receipt resend provider dispatch must follow its committed outbox transaction');

  const retryCommitBoundary = retry.indexOf('}, tenantContext);');
  const retryDispatch = retry.indexOf('scheduleDigitalReceiptDispatch(organizationId, eventKey)');
  assert.ok(retryCommitBoundary >= 0 && retryDispatch > retryCommitBoundary,
    'manual retry provider dispatch must follow its committed state reset');

  const voidBranch = voids.slice(voids.indexOf('if (category === "collections")'));
  assert.ok(voidBranch.includes('[...new Set([baseCandidate, referenceId])].sort()'),
    'base and suffix advisory locks must be acquired in deterministic order');

  const claimStart = dispatcher.indexOf('const claim = await withOrganizationContextTransaction(');
  const claimEnd = dispatcher.indexOf('if (claim.kind === "lost")', claimStart);
  const smtp = dispatcher.indexOf('await sendEmail({', claimEnd);
  assert.ok(claimStart >= 0 && claimEnd > claimStart && smtp > claimEnd,
    'dispatcher SMTP must occur after the short claim transaction commits');
  assert.doesNotMatch(dispatcher.slice(claimStart, claimEnd), /sendEmail\(/,
    'no SMTP provider call may occur inside the transaction callback');
});


test('manual encrypted backup export fails closed if its tenant audit write fails', () => {
  const route = read('app/api/backup/route.ts');
  const transactionStart = route.indexOf('const backupData = await withFinancialContextTransaction(async tx => {');
  const auditStart = route.indexOf('await tx.systemLog.create({', transactionStart);
  const transactionEnd = route.indexOf('}, financialTenantContextForOfficer(orgId, access, \'tab-overview\')', transactionStart);
  assert.ok(transactionStart >= 0 && auditStart > transactionStart && transactionEnd > auditStart,
    'the backup audit event must be written inside the authorized tenant snapshot transaction');
  const auditWrite = route.slice(auditStart, transactionEnd);
  assert.ok(auditWrite.includes("action: 'EXPORT_DATABASE_BACKUP'"));
  assert.ok(auditWrite.includes('user: cleanEmail'));
  assert.doesNotMatch(auditWrite, /\.catch\s*\(/,
    'backup export must not suppress an audit persistence failure');
  assert.ok(route.includes('const encrypted = encryptClearBackup(backupPayload, orgId)'),
    'the snapshot is encrypted before it is returned to the caller');
  assert.ok(route.indexOf('const encrypted = encryptClearBackup') > transactionEnd,
    'the response payload must not be prepared until the audited snapshot transaction commits');
});
