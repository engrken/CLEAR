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
  assert.match(source, /if \(isConfiguredBootstrapAdminEmail\(clean\)\)\s*\{\s*if \(!isSuperAdminEmail\(clean\)\) return null/);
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
    assert.match(handoff, /tx\\.globalMobileSession\\.(?:findFirst|findUnique)/);
    assert.match(handoff, /globalAdminVersion/);
    assert.match(handoff, /consumed\\.count !== 1/);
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

  assert.match(identity, /if \(isConfiguredBootstrapAdminEmail\(clean\)\)\s*\{\s*if \(!isSuperAdminEmail\(clean\)\) return null/);
  assert.match(identity, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(identity, /return \(await findReservedGlobalAdminEmails\(\[clean\]\)\)\.has\(clean\)/);
  assert.match(permissions, /isReservedGlobalAdminEmail\(email\)\) && !isSuper/);
  assert.match(adminActions, /isConfiguredBootstrapAdminEmail\(email\)/);
});

test("reserved global administrator emails include the configured bootstrap identity and database-backed registry entries", async () => {
  const { readFileSync } = await import("node:fs");
  const identity = readFileSync(new URL("../../lib/super-admin.ts", import.meta.url), "utf8");
  assert.match(identity, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(identity, /for \(const row of rows\) reserved\.add\(normalizeGlobalAdminEmail\(row\.email\)\)/);
  assert.match(identity, /return \(await findReservedGlobalAdminEmails\(\[clean\]\)\)\.has\(clean\)/);
});
