import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POSTURE_SQL, collectTenantPosture, summarizeTenantPosture } from "./tenant-db-posture-core.mjs";

const script = readFileSync(new URL("../audit-tenant-database.mjs", import.meta.url), "utf8");

test("catalog inventory consists only of single SELECT statements", () => {
  for (const [name, sql] of Object.entries(POSTURE_SQL)) {
    assert.match(sql.trimStart(), /^SELECT\b/i, name);
    assert.equal((sql.match(/;/g) ?? []).length, 0, name);
  }
});

test("audit CLI requires explicit read-only confirmation and begins a read-only transaction", () => {
  assert.match(script, /--confirm-read-only/);
  assert.match(script, /SET TRANSACTION READ ONLY/);
  assert.doesNotMatch(script, /prisma\.migrate|prisma db push|CREATE POLICY|ALTER TABLE|\bGRANT\b|\bREVOKE\b/i);
});

test("summary identifies direct organization keys without assuming relation-owned tables are global", () => {
  const summary = summarizeTenantPosture({ tables: [
    { table_name: "Student", has_school_id: false, has_organization_id: true, rls_enabled: false, rls_forced: false, policy_count: 0 },
    { table_name: "GlobalAdminAudit", has_school_id: false, has_organization_id: false, rls_enabled: false, rls_forced: false, policy_count: 0 },
    { table_name: "MobileWebHandoff", has_school_id: false, has_organization_id: true, rls_enabled: false, rls_forced: false, policy_count: 0 }
  ] });
  assert.equal(summary.publicTableCount, 3);
  assert.equal(summary.directTenantKeyTableCount, 2);
  assert.deepEqual(summary.directTenantKeyTablesMissingRls, ["Student", "MobileWebHandoff"]);
  assert.deepEqual(summary.directTenantKeyTablesMissingPolicies, ["Student", "MobileWebHandoff"]);
});

test("RLS gap summary excludes views and materialized views from table-policy counts", () => {
  const summary = summarizeTenantPosture({ tables: [
    { table_name: "Student", relation_kind: "r", has_organization_id: true, rls_enabled: false, policy_count: 0 },
    { table_name: "TenantView", relation_kind: "v", has_organization_id: true, rls_enabled: false, policy_count: 0 },
    { table_name: "TenantMaterialized", relation_kind: "m", has_organization_id: true, rls_enabled: false, policy_count: 0 }
  ] });
  assert.equal(summary.directTenantKeyRelationCount, 3);
  assert.equal(summary.directTenantKeyTableCount, 1);
  assert.deepEqual(summary.directTenantKeyTablesMissingRls, ["Student"]);
  assert.deepEqual(summary.directTenantKeyTablesMissingPolicies, ["Student"]);
  assert.equal(summary.publicViewCount, 1);
  assert.equal(summary.publicMaterializedViewCount, 1);
});

test("collector refuses to inspect a transaction that is not read-only", async () => {
  await assert.rejects(
    collectTenantPosture({ $queryRawUnsafe: async () => [{ transaction_read_only: "off" }] }),
    /active read-only PostgreSQL transaction/
  );
});

test("collector uses fixed catalog queries after verifying read-only state", async () => {
  const calls = [];
  const fixtures = {
    identity: [{ database_name: "test", runtime_role: "runtime_test", login_role: "runtime_test", active_schema: "public", transaction_read_only: "on" }],
    runtimeRole: [{ rolname: "runtime_test", is_superuser: false, bypasses_rls: false }],
    memberships: [],
    effectiveMemberships: [{ effective_role: "inherited_runtime", is_member: true, privileges_inherited: true }],
    tables: [
      { table_name: "Student", relation_kind: "r", has_school_id: false, has_organization_id: true, rls_enabled: false, rls_forced: false, policy_count: 0 },
      { table_name: "TenantSummary", relation_kind: "v", has_school_id: false, has_organization_id: false, rls_enabled: false, rls_forced: false, policy_count: 0 },
      { table_name: "TenantRollup", relation_kind: "m", has_school_id: false, has_organization_id: false, rls_enabled: false, rls_forced: false, policy_count: 0 }
    ],
    policies: [], grants: [], sequences: [], schemas: [], databasePrivileges: [], routines: [], defaultPrivileges: []
  };
  const report = await collectTenantPosture({ async $queryRawUnsafe(sql) {
    const match = Object.entries(POSTURE_SQL).find(([, value]) => value === sql);
    assert.ok(match, "collector must use a fixed catalog query");
    calls.push(match[0]);
    return fixtures[match[0]];
  }});
  assert.deepEqual(calls, [
    "identity", "runtimeRole", "memberships", "effectiveMemberships", "tables",
    "policies", "grants", "sequences", "schemas", "databasePrivileges",
    "routines", "defaultPrivileges"
  ]);
  assert.equal(report.summary.directTenantKeyTableCount, 1);
  assert.equal(report.summary.publicTableCount, 1);
  assert.equal(report.summary.publicViewCount, 1);
  assert.equal(report.summary.publicMaterializedViewCount, 1);
  assert.equal(report.summary.effectiveRoleMembershipCount, 1);
});


test("collection credit preview revalidates tab permission inside the financial transaction", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(
    new URL("../../app/department/[department]/(protected)/collections/actions.ts", import.meta.url),
    "utf8",
  );
  const start = source.indexOf("export async function getStudentPaymentCredits(");
  const end = source.indexOf("export async function recordPayment(", start);
  assert.ok(start >= 0 && end > start, "credit preview action is present");
  const action = source.slice(start, end);
  assert.match(action, /requireTabAccess\("tab-payment", slug\)/);
  assert.match(action, /withFinancialTransaction\(async tx =>/);
  assert.match(action, /financialTenantContextForOfficer\(organizationId, officer, "tab-payment"\)/);
  assert.match(action, /tx\.student\.findFirst/);
  assert.match(action, /tx\.collection\.findMany/);
  assert.doesNotMatch(action, /withOrganizationContextTransaction|prisma\./);
});


const backupCronSource = readFileSync(
  new URL("../../app/api/cron/backup/route.ts", import.meta.url),
  "utf8",
);
const receiptCronSource = readFileSync(
  new URL("../../app/api/cron/digital-receipts/route.ts", import.meta.url),
  "utf8",
);
const manualBackupSource = readFileSync(
  new URL("../../app/api/backup/route.ts", import.meta.url),
  "utf8",
);
const manualRestoreSource = readFileSync(
  new URL("../../app/api/restore/route.ts", import.meta.url),
  "utf8",
);

test("scheduled backup authenticates its worker trigger and keeps tenant rows in organization context", () => {
  assert.match(backupCronSource, /timingSafeEqual/);
  assert.match(backupCronSource, /const secret = process\.env\.CRON_SECRET/);
  assert.match(backupCronSource, /provided\.length !== expected\.length/);
  assert.match(backupCronSource, /export const runtime = ['"]nodejs['"]/);
  assert.match(backupCronSource, /export const dynamic = ['"]force-dynamic['"]/);
  assert.match(backupCronSource, /withOrganizationContextTransaction\(orgId, async tx/);
  const tenantCallback = backupCronSource.slice(
    backupCronSource.indexOf("withOrganizationContextTransaction(orgId, async tx"),
    backupCronSource.indexOf("if (!snapshot) continue"),
  );
  assert.doesNotMatch(tenantCallback, /\bprisma\s*\./);
  assert.match(tenantCallback, /tx\.student\.findMany/);
  assert.match(tenantCallback, /tx\.onlineRemittance\.findMany/);
  assert.match(tenantCallback, /tx\.tenantUser\.findMany/);
});

test("digital receipt cron uses a constant-time trigger check and the purpose-limited dispatcher", () => {
  assert.match(receiptCronSource, /timingSafeEqual/);
  assert.match(receiptCronSource, /dispatchDigitalReceipts\(\{ limit: 30 \}\)/);
  assert.match(receiptCronSource, /export const runtime = "nodejs"/);
});

test("manual backup and restore use revalidated financial tenant contexts", () => {
  assert.match(manualBackupSource, /requireOrgAdmin/);
  assert.match(manualBackupSource, /withFinancialContextTransaction/);
  assert.match(manualBackupSource, /financialTenantContextForOfficer\(orgId, access, 'tab-overview'\)/);
  assert.match(manualRestoreSource, /isSameOriginRequest\(req\)/);
  assert.match(manualRestoreSource, /readRequestBodyBytesLimited\(req, MAX_REQUEST_BYTES\)/);
  assert.match(manualRestoreSource, /decryptClearBackup\(await file\.text\(\), orgId\)/);
  assert.match(manualRestoreSource, /withFinancialContextTransaction/);
  const restoreCallback = manualRestoreSource.slice(
    manualRestoreSource.indexOf("await withFinancialContextTransaction(async tx"),
    manualRestoreSource.indexOf("financialTenantContextForOfficer(orgId, access"),
  );
  assert.doesNotMatch(restoreCallback, /\bprisma\s*\./);
  assert.match(restoreCallback, /delegate\.upsert/);
});


test("read-only posture inventory covers effective roles, views, routines, schemas, database and default privileges", () => {
  assert.match(POSTURE_SQL.effectiveMemberships, /pg_has_role\(current_user, candidate_role\.oid, 'MEMBER'\)/);
  assert.match(POSTURE_SQL.tables, /relation\.relkind IN \('r', 'p', 'v', 'm'\)/);
  assert.match(POSTURE_SQL.tables, /relation\.reloptions AS relation_options/);
  assert.match(POSTURE_SQL.routines, /routine\.prosecdef AS security_definer/);
  assert.match(POSTURE_SQL.routines, /has_function_privilege/);
  assert.match(POSTURE_SQL.schemas, /has_schema_privilege/);
  assert.match(POSTURE_SQL.databasePrivileges, /has_database_privilege/);
  assert.match(POSTURE_SQL.defaultPrivileges, /pg_default_acl/);
  assert.match(POSTURE_SQL.defaultPrivileges, /aclexplode/);
});


test("posture summary separates relation types and highlights privileged grants", () => {
  const summary = summarizeTenantPosture({
    tables: [
      { table_name: "Student", relation_kind: "r", has_organization_id: true, rls_enabled: false, policy_count: 0 },
      { table_name: "TenantView", relation_kind: "v", has_organization_id: false },
      { table_name: "TenantMaterialized", relation_kind: "m", has_organization_id: false }
    ],
    effectiveMemberships: [{ effective_role: "runtime_writer" }],
    schemas: [{ schema_name: "public", can_create: true }],
    databasePrivileges: [{ can_create: true, can_create_temp: true }],
    routines: [{ routine_name: "unsafe_helper", security_definer: true }],
    defaultPrivileges: [{ object_type: "r", privilege_type: "INSERT" }]
  });
  assert.equal(summary.publicTableCount, 1);
  assert.equal(summary.publicViewCount, 1);
  assert.equal(summary.publicMaterializedViewCount, 1);
  assert.equal(summary.effectiveRoleMembershipCount, 1);
  assert.equal(summary.schemaCreatePrivilegeCount, 1);
  assert.equal(summary.databaseCreatePrivilege, true);
  assert.equal(summary.databaseTempPrivilege, true);
  assert.equal(summary.securityDefinerRoutineCount, 1);
  assert.equal(summary.defaultPrivilegeCount, 1);
});
