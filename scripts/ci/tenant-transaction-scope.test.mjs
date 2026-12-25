import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = relative =>
  readFileSync(new URL(relative, import.meta.url), "utf8");

test("tenant transaction helper establishes local context as its first SQL statement", () => {
  const helper = read("../../lib/tenant-transaction.ts");
  assert.match(helper, /prisma\.\$transaction\(async \(tx\) => \{/);
  assert.match(helper, /await tx\.\$queryRaw\([\s\S]*?set_config\('app\.current_organization_id', \$\{id\}, true\)/);
  assert.match(helper, /return work\(tx\)/);
  assert.match(helper, /const id = typeof organizationId === "string" \? organizationId\.trim\(\) : ""/);
});

test("every OfficerPagePresence database operation uses the transaction-bound client", () => {
  const service = read("../../lib/collaboration-service.ts");
  assert.doesNotMatch(service, /prisma\.officerPagePresence\./);
  assert.match(service, /withTenantTransaction\(input\.organizationId/);
  assert.match(service, /withTenantTransaction\(organizationId, tx =>/);
  assert.match(service, /tx\.officerPagePresence\.updateMany/);
  assert.match(service, /tx\.officerPagePresence\.create/);
  assert.match(service, /tx\.officerPagePresence\.deleteMany/);
  assert.match(service, /tx\.officerPagePresence\.findMany/);
});

test("web and mobile presence routes derive tenant identity from server authentication", () => {
  const web = read("../../app/api/department/[department]/presence/route.ts");
  const mobile = read("../../app/api/mobile/orgs/[org]/presence/route.ts");
  assert.ok(web.indexOf("requireTabAccess") < web.indexOf("updatePagePresence("));
  assert.ok(web.includes("organizationId: actor.organizationId"));
  assert.ok(mobile.indexOf("requireMobileOfficer") < mobile.indexOf("updatePagePresence("));
  assert.ok(mobile.includes("organizationId: org.id"));
  assert.ok(!web.includes("organizationId: body."));
  assert.ok(!mobile.includes("organizationId: body."));
});

test("OfficerPagePresence policy fails closed without tenant context and is forced", () => {
  const migration = read("../../prisma/migrations/20261226000100_officer_page_presence_rls/migration.sql");
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /NULLIF\(current_setting\('app\.current_organization_id', true\), ''\)/);
  assert.match(migration, /WITH CHECK/);
});
