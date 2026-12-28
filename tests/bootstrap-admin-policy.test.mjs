import test from "node:test";
import assert from "node:assert/strict";
import {
  isBootstrapAdminEnabled,
  matchesConfiguredBootstrapEmail,
} from "../lib/bootstrap-admin-policy.ts";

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

test("bootstrap revocation is durable and serialized with OTP, sessions and privileged transactions", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../" + relative, import.meta.url), "utf8");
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
  assert.match(core, /FROM "GlobalAdminBootstrapRevocation" WHERE "email" = \$1 FOR KEY SHARE/);
  assert.match(identity, /lockAndCheckBootstrapAdminRevocation\(tx, clean\)/);
  assert.match(identity, /lockAndCheckBootstrapAdminRevocation\(tx, email\)/);
  assert.match(identity, /globalAdminBootstrapRevocation\.findMany/);
  assert.match(context, /lockAndCheckBootstrapAdminRevocation\(tx, email\)/);
});

test("only a separate database-backed administrator can revoke bootstrap access with atomic audit", async () => {
  const { readFileSync } = await import("node:fs");
  const source = relative => readFileSync(new URL("../" + relative, import.meta.url), "utf8");
  const action = source("app/dashboard/provisions/super-admin-actions.ts");
  const manager = source("app/dashboard/provisions/GlobalAdminManager.tsx");
  const panel = source("app/dashboard/provisions/BootstrapAdminRevocationPanel.tsx");
  const page = source("app/dashboard/provisions/administrators/page.tsx");

  assert.match(action, /revokeBootstrapAdminAction/);
  assert.match(action, /principal\.id === 'bootstrap'/);
  assert.match(action, /confirmation !== bootstrapEmail/);
  assert.match(action, /confirmationPhrase !== 'REVOKE BOOTSTRAP ADMIN'/);
  assert.match(action, /reason\.length < 10 \|\| reason\.length > 500/);
  const actionStart = action.indexOf("revokeBootstrapAdminAction");
  const transactionStart = action.indexOf("withGlobalAdminContextTransaction(principal, async tx =>", actionStart);
  const markerWrite = action.indexOf("tx.globalAdminBootstrapRevocation.create", transactionStart);
  const auditWrite = action.indexOf("tx.globalAdminAudit.create", transactionStart);
  const transactionEnd = action.indexOf("\n    });", transactionStart);
  assert.ok(transactionStart >= 0 && markerWrite > transactionStart && auditWrite > markerWrite && transactionEnd > auditWrite);
  assert.match(action, /tx\.globalSuperAdmin\.count\(\{ where: \{ status: 'Active' \} \}\)/);
  assert.doesNotMatch(action, /BOOTSTRAP_SUPER_ADMIN_ENABLED\s*=/);
  assert.match(manager, /BootstrapAdminRevocationPanel/);
  assert.match(panel, /REVOKE BOOTSTRAP ADMIN/);
  assert.match(panel, /name="confirmation"/);
  assert.match(page, /globalAdminBootstrapRevocation\.findUnique/);
});

test("bootstrap revocation RLS is exact-email read-only except for the verified actor insert", async () => {
  const { readFileSync } = await import("node:fs");
  const integration = readFileSync(new URL("../scripts/ci/tenant-context-postgres.integration.test.mjs", import.meta.url), "utf8");
  assert.match(integration, /global_bootstrap_revocation_probe/);
  assert.match(integration, /global_bootstrap_revocation_probe_read/);
  assert.match(integration, /global_bootstrap_revocation_probe_insert/);
  assert.match(integration, /Bootstrap revocation lookup through the OTP context must be exact-email only/);
  assert.match(integration, /Only the authenticated Global Admin context may be recorded as the revocation actor/);
  assert.match(integration, /Bootstrap revocation records must remain invisible without an exact OTP or identity-registry context/);
});

