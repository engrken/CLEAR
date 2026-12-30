import test from "node:test";
import assert from "node:assert/strict";
import {
  isBootstrapAdminEnabled,
  matchesConfiguredBootstrapEmail,
} from "../../lib/bootstrap-admin-policy.ts";

test("bootstrap email matching is normalized and exact", () => {
  assert.equal(matchesConfiguredBootstrapEmail(" OWNER@EXAMPLE.EDU ", "owner@example.edu"), true);
  assert.equal(matchesConfiguredBootstrapEmail("owner+other@example.edu", "owner@example.edu"), false);
  assert.equal(matchesConfiguredBootstrapEmail("attacker@example.edu", "owner@example.edu"), false);
  assert.equal(matchesConfiguredBootstrapEmail("owner@example.edu", ""), false);
});

test("bootstrap admin remains enabled by default for backwards compatibility", () => {
  assert.equal(isBootstrapAdminEnabled(undefined), true);
  assert.equal(isBootstrapAdminEnabled("true"), true);
  assert.equal(isBootstrapAdminEnabled(""), true);
});

test("bootstrap admin kill-switch is case-insensitive and explicit", () => {
  assert.equal(isBootstrapAdminEnabled("false"), false);
  assert.equal(isBootstrapAdminEnabled(" FALSE "), false);
});


test("bootstrap administrator is explicitly revocable but remains reserved", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../lib/super-admin.ts", import.meta.url), "utf8");

  assert.match(source, /return matchesConfiguredBootstrapEmail\(email, process\.env\.SUPER_ADMIN_EMAIL\)/);
  assert.match(source, /return isConfiguredBootstrapAdminEmail\(email\) &&\s*isBootstrapAdminEnabled/);
  assert.match(source, /if \(isConfiguredBootstrapAdminEmail\(clean\)\)\s*\{\s*if \(!isSuperAdminEmail\(clean\) \|\| await lockAndCheckBootstrapAdminRevocation\(tx, clean\)\) return null/);
  assert.match(source, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(source, /return \(await findReservedGlobalAdminEmails\(\[clean\]\)\)\.has\(clean\)/);
});

test("bootstrap kill switch invalidates already-issued web, entity-portal, and mobile sessions", async () => {
  const { readFileSync } = await import("node:fs");
  const source = (relative) => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");

  const identity = source("lib/super-admin.ts");
  const permissions = source("lib/permissions.ts");
  const entitySession = source("lib/entity-session.ts");
  const mobileSession = source("lib/mobile/global-session.ts");
  const tenantContext = source("lib/tenant-context.ts");
  const handoff = source("lib/mobile/web-handoff-redeem.ts");
  const departmentLayout = source("app/department/[department]/layout.tsx");

  assert.match(identity, /if \(isConfiguredBootstrapAdminEmail\(email\)\)\s*\{\s*if \(!isSuperAdminEmail\(email\)\) return null/);
  assert.match(identity, /if \(!isSuperAdminEmail\(email\)\) return null/);
  assert.match(identity, /row\.sessionVersion !== user\.globalAdminVersion/);

  assert.match(permissions, /verifyGlobalAdminSession/);
  assert.match(entitySession, /if \(claims\.isSuperAdmin\)\s*\{[\s\S]*?verifyGlobalAdminSession/);
  assert.match(mobileSession, /withGlobalAdminContextTransaction/);
  assert.match(mobileSession, /principalFromSession\(bootstrap\)/);
  assert.match(mobileSession, /tx\.globalMobileSession\.findUnique/);
  assert.match(mobileSession, /record\.globalAdminVersion !== bootstrap\.globalAdminVersion/);
  assert.match(mobileSession, /admin\.sessionVersion !== record\.globalAdminVersion/);
  assert.match(tenantContext, /if \(id === ['"]bootstrap['"]\)[\s\S]*?(?:isSuperAdminEmail\(email\)|isBootstrapAdminEnabled)/);
  if (handoff.includes('withGlobalAdminContextTransaction')) {
    // The child handoff implementation revalidates the source global session
    // and ticket inside the locked global principal transaction.
    assert.match(handoff, /findGlobalHandoffSessionBootstrap/);
    assert.match(handoff, /tx\.globalMobileSession\.(?:findFirst|findUnique)/);
    assert.match(handoff, /globalAdminVersion/);
    assert.match(handoff, /consumed\.count !== 1/);
  } else {
    // The parent implementation delegates identity validation to the canonical
    // web session verifier before any global handoff operation.
    assert.match(handoff, /verifyGlobalAdminSession/);
  }
  assert.match(departmentLayout, /verifyGlobalAdminSession/);
});

test("disabled bootstrap identity remains reserved and cannot fall back to tenant or invitation paths", async () => {
  const { readFileSync } = await import("node:fs");
  const source = (relative) => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");

  const identity = source("lib/super-admin.ts");
  const permissions = source("lib/permissions.ts");
  const adminActions = source("app/dashboard/provisions/super-admin-actions.ts");

  assert.match(identity, /if \(isConfiguredBootstrapAdminEmail\(clean\)\)\s*\{\s*if \(!isSuperAdminEmail\(clean\) \|\| await lockAndCheckBootstrapAdminRevocation\(tx, clean\)\) return null/);
  assert.match(identity, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(identity, /return \(await findReservedGlobalAdminEmails\(\[clean\]\)\)\.has\(clean\)/);
  assert.match(permissions, /isReservedGlobalAdminEmail\(email\)\) && !isSuper/);
  assert.match(adminActions, /isConfiguredBootstrapAdminEmail\(email\)/);
});

test("reserved global administrator emails include the configured bootstrap identity and database-backed registry entries", async () => {
  const { readFileSync } = await import("node:fs");
  const identity = readFileSync(new URL("../../lib/super-admin.ts", import.meta.url), "utf8");
  assert.match(identity, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(identity, /for \(const row of globalAdmins\) reserved\.add\(normalizeGlobalAdminEmail\(row\.email\)\)/);
  assert.match(identity, /return \(await findReservedGlobalAdminEmails\(\[clean\]\)\)\.has\(clean\)/);
});

test("bootstrap revocation is durable, permanent, and serialized with authentication", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");
  const schema = source("prisma/schema.prisma");
  const migration = source("prisma/migrations/20261228000100_global_admin_bootstrap_revocation/migration.sql");
  const core = source("lib/tenant-context-core.ts");
  const identity = source("lib/super-admin.ts");
  const context = source("lib/tenant-context.ts");

  assert.match(schema, /model GlobalAdminBootstrapRevocation\s*\{[\s\S]*?email\s+String\s+@id/);
  assert.match(schema, /revokedBy\s+GlobalSuperAdmin\s+@relation\("BootstrapRevocationActor"/);
  assert.match(migration, /PRIMARY KEY \("email"\)/);
  assert.match(migration, /REFERENCES "GlobalSuperAdmin"\("id"\)/);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.match(core, /pg_advisory_xact_lock\(hashtextextended\(\$1, 0\)\)/);
  assert.match(core, /clear:bootstrap-admin-revocation:/);
  assert.match(core, /FROM "GlobalAdminBootstrapRevocation" WHERE "email" = \$1['"]/);
  assert.match(identity, /lockAndCheckBootstrapAdminRevocation\(tx, clean\)/);
  assert.match(identity, /lockAndCheckBootstrapAdminRevocation\(tx, email\)/);
  assert.match(identity, /globalAdminBootstrapRevocation\.findMany/);
  assert.match(context, /lockAndCheckBootstrapAdminRevocation\(tx, email\)/);
});

test("only a separate database-backed Global Admin can revoke bootstrap access with an atomic audit", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");
  const action = source("app/dashboard/provisions/super-admin-actions.ts");
  const manager = source("app/dashboard/provisions/GlobalAdminManager.tsx");
  const panel = source("app/dashboard/provisions/BootstrapAdminRevocationPanel.tsx");
  const page = source("app/dashboard/provisions/administrators/page.tsx");

  assert.match(action, /revokeBootstrapAdminAction/);
  assert.match(action, /principal\.id === 'bootstrap'/);
  assert.match(action, /confirmation !== bootstrapEmail/);
  assert.match(action, /confirmationPhrase !== 'REVOKE BOOTSTRAP ADMIN'/);
  assert.match(action, /reason\.length < 10 \|\| reason\.length > 500/);
  const transactionStart = action.indexOf("withGlobalAdminContextTransaction(principal, async tx =>", action.indexOf("revokeBootstrapAdminAction"));
  const markerWrite = action.indexOf("tx.globalAdminBootstrapRevocation.create", transactionStart);
  const auditWrite = action.indexOf("tx.globalAdminAudit.create", transactionStart);
  const transactionEnd = action.indexOf("\n    });", transactionStart);
  assert.ok(transactionStart >= 0 && markerWrite > transactionStart && auditWrite > markerWrite && transactionEnd > auditWrite,
    "The durable marker and audit entry must commit in the same verified Global Admin transaction.");
  assert.match(action, /tx\.globalSuperAdmin\.count\(\{ where: \{ status: 'Active' \} \}\)/);
  assert.doesNotMatch(action, /BOOTSTRAP_SUPER_ADMIN_ENABLED\s*=/,
    "The revocation action must not mutate the deployment environment switch.");
  assert.match(manager, /BootstrapAdminRevocationPanel/);
  assert.match(panel, /REVOKE BOOTSTRAP ADMIN/);
  assert.match(panel, /name="confirmation"/);
  assert.match(page, /globalAdminBootstrapRevocation\.findUnique/);
});

test("bootstrap revocation status remains reserved and invalidates existing web sessions", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");
  const identity = source("lib/super-admin.ts");
  const context = source("lib/tenant-context.ts");
  const actions = source("app/dashboard/provisions/super-admin-actions.ts");
  const page = source("app/dashboard/provisions/administrators/page.tsx");

  assert.match(identity, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(identity, /for \(const row of bootstrapRevocations\) reserved\.add/);
  assert.match(identity, /if \(revoked\) return null/);
  assert.match(context, /lockAndCheckBootstrapAdminRevocation\(tx, email\)/);
  assert.match(actions, /action: 'REVOKE_BOOTSTRAP_ADMIN'/);
  assert.match(page, /bootstrapRevocation/);
});


test("Global Admin roster updates serialize and cannot remove the last active database-backed administrator", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");
  const core = source("lib/tenant-context-core.ts");
  const actions = source("app/dashboard/provisions/super-admin-actions.ts");

  assert.match(core, /export async function lockGlobalAdminRoster/);
  assert.match(core, /pg_advisory_xact_lock\(hashtextextended\(\$1, 0\)\)/);
  assert.match(core, /clear:global-admin-roster/);
  assert.match(actions, /lockAndCheckBootstrapAdminRevocation, lockGlobalAdminRoster/);

  const bootstrapStart = actions.indexOf("export async function revokeBootstrapAdminAction");
  const bootstrapRosterLock = actions.indexOf("await lockGlobalAdminRoster(tx)", bootstrapStart);
  const bootstrapCount = actions.indexOf("tx.globalSuperAdmin.count({ where: { status: 'Active' } })", bootstrapStart);
  assert.ok(bootstrapStart >= 0 && bootstrapRosterLock > bootstrapStart && bootstrapCount > bootstrapRosterLock,
    "Bootstrap revocation must hold the roster lock before checking active database-backed administrators.");

  const statusStart = actions.indexOf("export async function updateGlobalAdminStatus");
  const statusRosterLock = actions.indexOf("await lockGlobalAdminRoster(tx)", statusStart);
  const targetRead = actions.indexOf("tx.globalSuperAdmin.findUnique({ where: { id } })", statusStart);
  const lastActiveGuard = actions.indexOf("target.status === 'Active' && command !== 'enable'", statusStart);
  const activeCount = actions.indexOf("tx.globalSuperAdmin.count({ where: { status: 'Active' } })", lastActiveGuard);
  assert.ok(statusStart >= 0 && statusRosterLock > statusStart && targetRead > statusRosterLock &&
    lastActiveGuard > targetRead && activeCount > lastActiveGuard,
    "Status changes must serialize, then refuse disabling or revoking the last active database-backed administrator.");
});


test("encrypted backup organization discovery uses a fixed worker-scoped transaction after cron authentication", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../../" + relative, import.meta.url), "utf8");
  const route = source("app/api/cron/backup/route.ts");
  const context = source("lib/tenant-context.ts");
  const core = source("lib/tenant-context-core.ts");

  const cronAuth = route.indexOf("timingSafeEqual(provided, expected)");
  const encryptionKeyCheck = route.indexOf("if (key.length !== 32)");
  const enumeration = route.indexOf("listOrganizationsForBackupWorker()");
  assert.ok(cronAuth >= 0 && encryptionKeyCheck > cronAuth && enumeration > encryptionKeyCheck,
    "Organization enumeration must happen only after the CRON_SECRET and encryption-key checks.");
  assert.doesNotMatch(route, /prisma\./,
    "The backup route must not escape the dedicated organization-enumeration transaction.");
  assert.match(route, /withOrganizationContextTransaction\(orgId/);

  assert.match(core, /backupWorker: ["']app\.current_backup_worker["']/);
  assert.match(context, /export function listOrganizationsForBackupWorker\(\)/);
  assert.match(context, /'encrypted-backup-cron-v1'/);
  assert.match(context, /TENANT_CONTEXT_SETTING_NAMES\.backupWorker/);
  assert.match(context, /transaction\.organization\.findMany\(\{\s*select: \{ id: true, subdomain: true \}/);
});
