import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('mobile handoff URL only accepts first-party HTTPS ticket endpoint', () => {
  const client = source('mobile/src/lib/web-handoff.ts');
  assert.match(client, /https:\/\/clearsys\.vercel\.app/);
  assert.match(client, /url\.origin !== WEB_ORIGIN/);
  assert.match(client, /url\.pathname !== '\/auth\/mobile-handoff'/);
  assert.match(client, /url\.searchParams\.size !== 1/);
  assert.match(client, /\[A-Za-z0-9_-\]\{43\}/);
});

test('both issuance endpoints authenticate before minting tickets and require rollout flag', () => {
  const officer = source('app/api/mobile/orgs/[org]/auth/web-handoff/route.ts');
  const global = source('app/api/mobile/global/auth/web-handoff/route.ts');
  assert.match(officer, /requiredTabForOfficerHandoffPath\(webPath\)/);
  assert.match(officer, /requireMobileOfficer\(req, slug, requiredTab\)/);
  assert.ok(global.includes('requireGlobalMobileAdmin(req)'));
  for (const route of [officer, global]) {
    assert.ok(route.includes('isWebHandoffEnabled()'));
    assert.ok(route.includes('issueWebHandoff('));
  }
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  assert.ok(issuer.includes('MOBILE_WEB_HANDOFF_ENABLED'));
  assert.ok(issuer.includes('MOBILE_WEB_HANDOFF_SECRET'));
});

test('browser handoff requests are POST-only and separate by principal', () => {
  const api = source('mobile/src/api/http.ts');
  assert.match(api, /requestOfficerWebHandoff: \(s\) => request/);
  assert.match(api, /requestGlobalWebHandoff: \(session\) => request/);
  assert.match(api, /auth\/web-handoff.*method: 'POST'/);
});

import { createWebHandoffTicket, hashWebHandoffTicket, matchesWebHandoffTicket, canRedeemWebHandoff, HANDOFF_TTL_MS } from '../lib/mobile/web-handoff-ticket.mjs';

const signingKey = 'test-only-not-production-signing-key-0000000000000000';

test('handoff secrets are random, keyed, and expire after sixty seconds', () => {
  const a = createWebHandoffTicket(signingKey, 1000);
  const b = createWebHandoffTicket(signingKey, 1000);
  assert.notEqual(a.ticket, b.ticket);
  assert.equal(a.ticket.length, 43);
  assert.equal(a.ticketHash.length, 64);
  assert.notEqual(a.ticketHash, a.ticket);
  assert.equal(a.ticketHash, hashWebHandoffTicket(a.ticket, signingKey));
  assert.equal(matchesWebHandoffTicket(a.ticket, a.ticketHash, signingKey), true);
  assert.equal(matchesWebHandoffTicket(b.ticket, a.ticketHash, signingKey), false);
  assert.equal(matchesWebHandoffTicket(a.ticket, a.ticketHash, 'different-key-000000000000000000000000000'), false);
  assert.equal(a.expiresAt.getTime(), 1000 + HANDOFF_TTL_MS);
});

test('handoff redemption denies expired, consumed, revoked and malformed records', () => {
  const record = { expiresAt: new Date(61000), consumedAt: null, revokedAt: null };
  assert.equal(canRedeemWebHandoff(record, 60999), true);
  assert.equal(canRedeemWebHandoff(record, 61000), false);
  assert.equal(canRedeemWebHandoff({ ...record, consumedAt: new Date() }, 1000), false);
  assert.equal(canRedeemWebHandoff({ ...record, revokedAt: new Date() }, 1000), false);
  assert.equal(canRedeemWebHandoff({ ...record, expiresAt: 'invalid' }, 1000), false);
});

test('malformed or short signing keys cannot mint valid tickets', () => {
  assert.throws(() => createWebHandoffTicket('short'));
  assert.throws(() => hashWebHandoffTicket('bad', signingKey));
  assert.equal(matchesWebHandoffTicket('bad', '0'.repeat(64), signingKey), false);
});

test('database redemption uses a minimal credential bootstrap and consumes inside the correct principal transaction', () => {
  const store = source('lib/mobile/web-handoff-store.ts');
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  assert.match(store, /prisma\.mobileWebHandoff\.findUnique/);
  assert.match(store, /ticketHash/);
  assert.doesNotMatch(store, /consumedAt: new Date\(\)/);
  assert.match(redeem, /withOrganizationContextTransaction/);
  assert.match(redeem, /withMobileOfficerContextInTransaction/);
  assert.match(redeem, /withGlobalAdminContextTransaction/);
  assert.match(redeem, /consumedAt: null/);
  assert.match(redeem, /consumed\.count !== 1/);
  assert.match(redeem, /principalType: 'officer'/);
  assert.match(redeem, /principalType: 'global'/);
});

test('database schema constrains ticket lifetime and principal tenant separation', () => {
  const sql = source('prisma/migrations/20261101150000_mobile_web_handoff/migration.sql');
  assert.match(sql, /UNIQUE INDEX "MobileWebHandoff_ticketHash_key"/);
  assert.match(sql, /INTERVAL '60 seconds'/);
  assert.match(sql, /"principalType" = 'global' AND "organizationId" IS NULL/);
  assert.doesNotMatch(sql, /"ticket" TEXT/);
});

test('both native roles expose authenticated handoff with safe fallback', () => {
  const officer = source('mobile/src/app/(officer)/more.tsx');
  const global = source('mobile/src/app/global/index.tsx');
  const links = source('mobile/src/lib/links.ts');
  assert.ok(officer.includes('Switch to Web Portal'));
  assert.ok(officer.includes('api.requestOfficerWebHandoff(session)'));
  assert.ok(global.includes('Switch to Web Portal'));
  assert.ok(global.includes('api.requestGlobalWebHandoff(global)'));
  assert.ok(links.includes('return openDepartmentWebPortal(slug)'));
  assert.ok(links.includes('return openGlobalAdministrationPortal()'));
  assert.ok(officer.includes('Secure automatic sign-in is attempted'));
});

test('first-party browser handoff URL validator rejects hostile destinations at runtime', async () => {
  const { validateWebHandoffUrl } = await import('../mobile/src/lib/web-handoff.ts');
  const ticket = 'A'.repeat(43);
  const valid = `https://clearsys.vercel.app/auth/mobile-handoff?ticket=${ticket}`;
  assert.equal(validateWebHandoffUrl(valid), valid);
  for (const bad of [
    `http://clearsys.vercel.app/auth/mobile-handoff?ticket=${ticket}`,
    `https://clearsys.vercel.app.evil.example/auth/mobile-handoff?ticket=${ticket}`,
    `https://clearsys.vercel.app@evil.example/auth/mobile-handoff?ticket=${ticket}`,
    `https://clearsys.vercel.app/auth/mobile-handoff?ticket=${ticket}&redirect=https://evil.example`,
    `https://clearsys.vercel.app/auth/mobile-handoff?ticket=${ticket}#secret`,
    'https://clearsys.vercel.app/auth/mobile-handoff?ticket=short',
    `https://clearsys.vercel.app/auth/mobile-handoff?ticket=${'A'.repeat(44)}`,
    ` https://clearsys.vercel.app/auth/mobile-handoff?ticket=${ticket}`,
    `https://clearsys.vercel.app/auth/mobile-handoff?ticket=${ticket} `,
    `https://clearsys.vercel.app:443/auth/mobile-handoff?ticket=${ticket}`,
    `https://clearsys.vercel.app/department/example?ticket=${ticket}`,
  ]) assert.throws(() => validateWebHandoffUrl(bad), bad);
});

test('NextAuth and browser page exchange ticket without exposing mobile bearer tokens', () => {
  const auth = source('auth.ts');
  const page = source('app/auth/mobile-handoff/page.tsx');
  const redemption = source('lib/mobile/web-handoff-redeem.ts');
  assert.ok(auth.includes("id: 'mobile-handoff'"));
  assert.ok(auth.includes('redeemWebHandoff(ticket)'));
  assert.ok(page.includes("signIn('mobile-handoff'"));
  assert.ok(page.includes('history.replaceState'));
  assert.ok(redemption.includes('findWebHandoffTicketBootstrap'));
  assert.ok(redemption.includes('withGlobalAdminContextTransaction'));
  assert.ok(redemption.includes('maintenanceForTenant'));
});

test('new ticket issuance revokes prior tickets atomically under the matching principal context', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  assert.match(issuer, /withMobileOfficerContextTransaction/);
  assert.match(issuer, /withGlobalAdminContextTransaction/);
  assert.match(issuer, /tx\.mobileWebHandoff\.updateMany/);
  assert.match(issuer, /mobileSessionId: context\.session\.id/);
  assert.match(issuer, /mobileSessionId: input\.sessionId/);
  assert.match(issuer, /consumedAt: null,\s*revokedAt: null/);
  assert.match(issuer, /pg_advisory_xact_lock\(hashtextextended/);
});

test('handoff browser response denies referrer leakage and indexing', () => {
  const config = source('next.config.ts');
  assert.ok(config.includes("source: '/auth/mobile-handoff'"));
  assert.ok(config.includes("{ key: 'Referrer-Policy', value: 'no-referrer' }"));
  assert.ok(config.includes("{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }"));
});


test('module-specific browser handoffs stay tenant-scoped and server allowlisted', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  const officer = source('app/api/mobile/orgs/[org]/auth/web-handoff/route.ts');
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  const web = source('app/auth/mobile-handoff/page.tsx');
  const auth = source('auth.ts');
  const mobile = source('mobile/src/lib/links.ts');
  assert.match(issuer, /isAllowedOfficerHandoffDestination/);
  assert.match(officer, /OFFICER_WEB_PATHS.has\(webPath\)/);
  assert.match(officer, /readJson/);
  assert.match(redeem, /isAllowedOfficerHandoffDestination\(bootstrap.destination, organization.subdomain\)/);
  assert.match(auth, /token.handoffDestination/);
  assert.match(web, /ALLOWED_WEB_MODULE_PATHS.has\(path.slice\(base.length\)\)/);
  assert.match(mobile, /requestOfficerModuleWebHandoff/);
  assert.match(mobile, /openVerifiedWebHandoff\(url\)/);
  assert.match(mobile, /openWebPage\(fallback\)/);
});


test('global administration and maintenance web shortcuts use independently scoped one-time tickets', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  const route = source('app/api/mobile/global/auth/web-handoff/route.ts');
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  const client = source('mobile/src/lib/links.ts');
  const page = source('app/auth/mobile-handoff/page.tsx');
  assert.match(issuer, /GLOBAL_WEB_PATHS\.has\(input.destination\)/);
  assert.match(route, /GLOBAL_WEB_PATHS\.has\(destination\)/);
  assert.match(redeem, /GLOBAL_WEB_PATHS\.has\(bootstrap.destination\)/);
  assert.match(client, /requestGlobalModuleWebHandoff\(session, destination\)/);
  assert.match(client, /openGlobalModule\('\/dashboard\/provisions\/maintenance'\)/);
  assert.match(page, /GLOBAL_WEB_PATHS\.has\(user.handoffDestination\)/);
});
test('officer browser handoff is bound to the actual page tab permission', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  const route = source('app/api/mobile/orgs/[org]/auth/web-handoff/route.ts');
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  assert.match(issuer, /OFFICER_PATH_TABS/);
  assert.match(issuer, /requiredTabForOfficerHandoffPath/);
  assert.match(issuer, /requiredTab !== requiredTabForOfficerHandoffPath/);
  assert.match(route, /requireMobileOfficer\(req, slug, requiredTab\)/);
  assert.match(redeem, /requiredTabForOfficerHandoffPath\(webPath\)/);
  assert.match(redeem, /withMobileOfficerContextInTransaction\(tx, context, requiredTab/);
  for (const mapping of [
    "'/summary': 'tab-report'", "'/students': 'tab-students'",
    "'/clearance': 'tab-clearance'", "'/collections': 'tab-payment'",
    "'/remittances': 'tab-remittances'", "'/penalties': 'tab-penalties'",
    "'/advances': 'tab-advances'", "'/liquidations': 'tab-audit'",
    "'/collectibles': 'tab-collectibles'", "'/reports': 'tab-reports'",
    "'/void': 'tab-void'", "'/realign': 'tab-transfer'",
    "'/users': 'tab-users'", "'/setup': 'tab-setup'",
    "'/arrears-reconciliation': 'tab-reports'", "'/cashier-remittance': 'tab-payment'"
  ]) assert.ok(issuer.includes(mapping), mapping);
});

test('global handoff issue and redeem lock the source GlobalMobileSession inside global-admin context', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  assert.match(issuer, /FROM "GlobalMobileSession"/);
  assert.match(issuer, /FOR SHARE/);
  assert.match(redeem, /FROM "GlobalMobileSession"/);
  assert.match(redeem, /FOR SHARE/);
  assert.match(redeem, /globalAdminVersion: principal\.sessionVersion/);
  assert.match(redeem, /sessionBootstrap\.globalAdminId !== bootstrap\.principalId/);
  assert.match(redeem, /withGlobalAdminContextTransaction/);
});

test('handoff feature remains disabled outside the explicitly authorized Production main release', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  assert.match(issuer, /MOBILE_WEB_HANDOFF_ENABLED/);
  assert.match(issuer, /VERCEL_ENV === 'production'/);
  assert.match(issuer, /VERCEL_GIT_COMMIT_REF === 'main'/);
});


test('MobileWebHandoff requires explicit enablement on the Production main deployment only', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  assert.match(issuer, /process\.env\.MOBILE_WEB_HANDOFF_ENABLED === ['"]true['"]/);
  assert.match(issuer, /process\.env\.VERCEL_ENV === ['"]production['"]/);
  assert.match(issuer, /process\.env\.VERCEL_GIT_COMMIT_REF === ['"]main['"]/);
  assert.match(issuer, /if \(!isWebHandoffEnabled\(\)\) throw new Error\('Web handoff is disabled\.'\)/);
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  assert.match(redeem, /if \(!isWebHandoffEnabled\(\)\) return null/);
});

test('handoff issuance is serialized and rate-limited per source session with tenant/global audit', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  assert.match(issuer, /HANDOFF_ISSUE_WINDOW_MS = 60_000/);
  assert.match(issuer, /HANDOFF_ISSUE_WINDOW_LIMIT = 5/);
  assert.equal(issuer.split('tx.mobileWebHandoff.count(').length - 1, 2);
  assert.equal(issuer.split('pg_advisory_xact_lock').length - 1, 2);
  assert.match(issuer, /recentIssueCount >= HANDOFF_ISSUE_WINDOW_LIMIT/);
  assert.ok(issuer.includes('tx.systemLog.create'));
  assert.ok(issuer.includes('tx.globalAdminAudit.create'));
  assert.match(issuer, /MOBILE_WEB_HANDOFF_ISSUED/);
  assert.doesNotMatch(issuer, /details:.*MOBILE_WEB_HANDOFF_SECRET/);
});

test('successful handoff redemption records audit after one-row ticket consumption in the same transaction', () => {
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  const officerConsume = redeem.indexOf('const consumed = await scopedTx.mobileWebHandoff.updateMany');
  const officerAudit = redeem.indexOf('scopedTx.systemLog.create', officerConsume);
  const globalConsume = redeem.indexOf('const consumed = await tx.mobileWebHandoff.updateMany');
  const globalAudit = redeem.indexOf('tx.globalAdminAudit.create', globalConsume);
  assert.ok(officerConsume >= 0 && officerAudit > officerConsume);
  assert.ok(globalConsume >= 0 && globalAudit > globalConsume);
  assert.match(redeem, /MOBILE_WEB_HANDOFF_REDEEMED/);
  assert.ok(redeem.includes('consumed.count !== 1'));
});

test('handoff issue expiry timestamps are captured only after each source-session lock', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  assert.equal(issuer.split('const now = new Date();').length - 1, 2);
  const officerLock = issuer.indexOf("'web-handoff:officer:' + context.session.id");
  const officerNow = issuer.indexOf('const now = new Date();', officerLock);
  const officerExpiry = issuer.indexOf('expiresAt: { gt: now }', officerLock);
  const globalLock = issuer.indexOf("'web-handoff:global:' + input.sessionId");
  const globalNow = issuer.indexOf('const now = new Date();', globalLock);
  const globalExpiry = issuer.indexOf('expiresAt: { gt: now }', globalLock);
  assert.ok(officerLock >= 0 && officerNow > officerLock && officerExpiry > officerNow);
  assert.ok(globalLock > officerLock && globalNow > globalLock && globalExpiry > globalNow);
});

test('handoff root bootstrap reads expose only candidate identifiers and are revalidated before consume', () => {
  const store = source('lib/mobile/web-handoff-store.ts');
  const redeem = source('lib/mobile/web-handoff-redeem.ts');
  const ticketBootstrap = store.slice(
    store.indexOf('export async function findWebHandoffTicketBootstrap'),
    store.indexOf('export async function findGlobalHandoffSessionBootstrap')
  );
  const globalBootstrap = store.slice(store.indexOf('export async function findGlobalHandoffSessionBootstrap'));
  assert.ok(ticketBootstrap.includes('where: { ticketHash }'));
  assert.ok(ticketBootstrap.includes('select: {'));
  for (const field of ['id:', 'ticketHash:', 'principalType:', 'principalId:', 'organizationId:', 'mobileSessionId:', 'destination:', 'expiresAt:']) {
    assert.ok(ticketBootstrap.includes(field), 'ticket bootstrap must return ' + field);
  }
  assert.doesNotMatch(ticketBootstrap, /consumedAt:|revokedAt:|bearer|token:/i);
  assert.ok(globalBootstrap.includes('where: { id: sessionId }'));
  assert.ok(globalBootstrap.includes('select: {'));
  for (const field of ['id:', 'adminEmail:', 'globalAdminId:', 'globalAdminVersion:', 'revokedAt:', 'expiresAt:']) {
    assert.ok(globalBootstrap.includes(field), 'global session bootstrap must return ' + field);
  }
  assert.doesNotMatch(globalBootstrap, /secret|tokenHash|ticketHash/i);
  assert.match(redeem, /withOrganizationContextTransaction/);
  assert.match(redeem, /withGlobalAdminContextTransaction/);
  assert.match(redeem, /withMobileOfficerContextInTransaction/);
  assert.match(redeem, /consumedAt: null/);
});

test('officer and global handoff issuance share a strict 4 KiB request-body limit', () => {
  const policy = source('lib/mobile/web-handoff-issue.ts');
  const officer = source('app/api/mobile/orgs/[org]/auth/web-handoff/route.ts');
  const global = source('app/api/mobile/global/auth/web-handoff/route.ts');
  assert.match(policy, /WEB_HANDOFF_REQUEST_BODY_LIMIT = 4 \* 1024/);
  assert.match(officer, /readJson<\{ webPath\?: string \}>\(req, WEB_HANDOFF_REQUEST_BODY_LIMIT\)/);
  assert.match(global, /readJson<\{ destination\?: string \}>\(req, WEB_HANDOFF_REQUEST_BODY_LIMIT\)/);
});

test('disabled Global Admin handoff exits before authentication and body parsing', () => {
  const route = source('app/api/mobile/global/auth/web-handoff/route.ts');
  const gate = route.indexOf('if (!isWebHandoffEnabled())');
  const auth = route.indexOf('requireGlobalMobileAdmin(req)');
  const body = route.indexOf('readJson<');
  assert.ok(gate >= 0 && auth > gate && body > gate);
});


test('browser redemption allowlist stays in parity with server-issued officer module destinations', () => {
  const issuer = source('lib/mobile/web-handoff-issue.ts');
  const page = source('app/auth/mobile-handoff/page.tsx');
  const serverBlock = issuer.match(/export const OFFICER_WEB_PATHS = new Set\\(\\[([\\s\\S]*?)\\]\\);/);
  const browserBlock = page.match(/const ALLOWED_WEB_MODULE_PATHS = new Set\\(\\[([\\s\\S]*?)\\]\\);/);
  assert.ok(serverBlock, 'server officer module allowlist must be discoverable');
  assert.ok(browserBlock, 'browser officer module allowlist must be discoverable');
  const parsePaths = (block) => [...block[1].matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1]).sort();
  assert.deepEqual(parsePaths(browserBlock), parsePaths(serverBlock));
});
