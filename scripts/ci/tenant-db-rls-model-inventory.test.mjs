
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

function readPrismaModels(schema) {
  const models = [...schema.matchAll(/^model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)^\}/gm)]
    .map(([, name, body]) => ({
      name,
      hasDirectOrganizationId: /^\s*organizationId\s+[A-Za-z_][A-Za-z0-9_]*\??(?:\s|$)/m.test(body),
      hasOrganizationRelation: /^\s*Organization\s+Organization\s+@relation\(/m.test(body),
      hasCompositeTenantUserRelation: /^\s*TenantUser\s+TenantUser\s+@relation\(fields: \[organizationId, tenantUserId\]/m.test(body)
    }));
  assert.ok(models.length > 0, "Prisma schema must contain model declarations.");
  assert.equal(new Set(models.map(model => model.name)).size, models.length, "Prisma model names must be unique.");
  return models;
}

function parseDocumentedModelNames(block, label) {
  const names = [...block.matchAll(/`([A-Z][A-Za-z0-9_]*)`/g)].map(([, name]) => name);
  assert.ok(names.length > 0, label + " must contain an explicit model list.");
  assert.equal(new Set(names).size, names.length, label + " must not list a model more than once.");
  return names.sort();
}

test("RLS matrix classification and special tenant relations match the Prisma schema", () => {
  const schema = read("prisma/schema.prisma");
  const matrix = read("docs/tenant-rls-policy-matrix-2026-12-31.md");
  const models = readPrismaModels(schema);
  const direct = models.filter(model => model.hasDirectOrganizationId).map(model => model.name).sort();
  const nonDirect = models.filter(model => !model.hasDirectOrganizationId).map(model => model.name).sort();

  const directSection = matrix.split("## 2. Direct organization-keyed models (28)")[1]?.split("\n## 3.")[0];
  const purposeSection = matrix.split("## 3. Purpose-bound, root and platform-control models (11)")[1]?.split("\n## 4.")[0];
  assert.ok(directSection && purposeSection, "Both authoritative RLS model sections must exist.");
  const parseRows = section => section.split("\n").filter(line => line.startsWith("| `")).map(line => line.split("`")[1]).sort();
  const documentedDirect = parseRows(directSection);
  const documentedNonDirect = parseRows(purposeSection);

  assert.equal(models.length, 39, "A schema model addition/removal requires an RLS classification review.");
  assert.equal(direct.length, 28);
  assert.equal(nonDirect.length, 11);
  assert.deepEqual(documentedDirect, direct, "Direct-tenant model rows must match Prisma.");
  assert.deepEqual(documentedNonDirect, nonDirect, "Purpose-bound model rows must match Prisma.");

  const byName = new Map(models.map(model => [model.name, model]));
  for (const name of ["MobileWebHandoff", "OfficerPagePresence", "PaymentRequest"]) {
    assert.equal(byName.get(name)?.hasOrganizationRelation, false, name + " must remain explicitly relationless.");
    const row = directSection.split("\n").find(line => line.startsWith("| `" + name + "` |"));
    assert.match(row || "", /No ordinary Organization relation exists/);
  }
  assert.equal(byName.get("MobileSession")?.hasOrganizationRelation, true);
  assert.equal(byName.get("MobileSession")?.hasCompositeTenantUserRelation, true);
  const mobileSessionRow = directSection.split("\n").find(line => line.startsWith("| `MobileSession` |"));
  assert.match(mobileSessionRow || "", /Has an Organization relation and a composite TenantUser relation/);
});

test("table-level RLS policy matrix covers every Prisma model exactly once", () => {
  const schema = read("prisma/schema.prisma");
  const matrix = read("docs/tenant-rls-policy-matrix-2026-12-31.md");
  const models = readPrismaModels(schema);
  const directSection = matrix.match(/## 2\. Direct organization-keyed models \(28\)([\s\S]*?)(?=\n## 3\.)/);
  const purposeSection = matrix.match(/## 3\. Purpose-bound, root and platform-control models \(11\)([\s\S]*?)(?=\n## 4\.)/);
  assert.ok(directSection && purposeSection,
    "Both model-classification matrix sections must remain explicit.");
  const parseRows = section => [...section.matchAll(/^\| `([A-Z][A-Za-z0-9_]*)` \|([^\n]*)/gm)]
    .map(([, name, remainder]) => ({ name, remainder }));
  const directRows = parseRows(directSection[1]);
  const purposeRows = parseRows(purposeSection[1]);
  const rows = [...directRows, ...purposeRows];
  assert.equal(directRows.length, 28, "Every direct organizationId model must have one row.");
  assert.equal(purposeRows.length, 11, "Every purpose-bound/root model must have one row.");
  assert.equal(rows.length, models.length, "Every Prisma model must have one RLS matrix row.");
  assert.equal(new Set(rows.map(row => row.name)).size, rows.length, "RLS matrix model rows must be unique.");
  assert.deepEqual(rows.map(row => row.name).sort(), models.map(model => model.name).sort(),
    "RLS matrix must not omit or invent a Prisma model.");
  const matrixByName = new Map(rows.map(row => [row.name, row.remainder]));
  for (const model of models.filter(candidate => candidate.hasDirectOrganizationId)) {
    assert.match(matrixByName.get(model.name), /organizationId/,
      model.name + " must state its direct organizationId tenant selector.");
  }
});

test("Prisma schema has no implicit many-to-many join relations without an RLS review", () => {
  const schema = read("prisma/schema.prisma");
  const modelBlocks = [...schema.matchAll(/^model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)^\}/gm)];
  const modelBodies = new Map(modelBlocks.map(([, name, body]) => [name, body]));
  const relationArrays = [];

  for (const [modelName, body] of modelBodies) {
    for (const line of body.split("\n")) {
      const match = line.trim().match(/^(\w+)\s+(\w+)\[\](?:\s+@relation\((.*)\))?$/);
      if (!match || !modelBodies.has(match[2])) continue;
      const [, field, targetName, annotation] = match;
      const reverseFields = modelBodies.get(targetName).split("\n")
        .map(candidate => candidate.trim())
        .filter(candidate => new RegExp("^\\w+\\s+" + modelName + "(?:\\?|\\[\\])?(?:\\s|$)").test(candidate));
      const reverseArrays = reverseFields.filter(candidate =>
        new RegExp("^\\w+\\s+" + modelName + "\\[\\]").test(candidate));
      relationArrays.push({ modelName, field, targetName, annotation: annotation || null, reverseFields, reverseArrays });
    }
  }

  assert.equal(relationArrays.length, 34,
    "A new or removed Prisma relation-array field requires a database ownership/RLS review.");
  const implicitManyToMany = relationArrays.filter(relation => relation.reverseArrays.length > 0);
  assert.deepEqual(implicitManyToMany, [],
    "Implicit many-to-many relations create hidden join tables; add their physical join-table policy before changing this assertion.");
  for (const relation of relationArrays) {
    assert.ok(relation.reverseFields.length > 0,
      relation.modelName + "." + relation.field + " must have an explicit opposite model field.");
    assert.match(relation.reverseFields[0], /@relation\(/,
      relation.modelName + "." + relation.field + " must remain backed by an explicit relation declaration.");
  }
});

test("tenant-owned Prisma relations preserve composite organization ownership keys", () => {
  const schema = read("prisma/schema.prisma");
  const modelBlocks = [...schema.matchAll(/^model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)^\}/gm)];
  const models = new Map(modelBlocks.map(([, name, body]) => [name, body]));
  const directTenantKey = body =>
    /^\s*organizationId\s+[A-Za-z_][A-Za-z0-9_]*\??(?:\s|$)/m.test(body);
  const tenantRelations = [];

  for (const [modelName, body] of models) {
    if (!directTenantKey(body)) continue;
    for (const line of body.split("\n").map(value => value.trim())) {
      const relation = line.match(/^\w+\s+(\w+)\??\s+@relation\(fields:\s*\[([^\]]+)\],\s*references:\s*\[([^\]]+)\]/);
      if (!relation) continue;
      const [, targetName, rawFields, rawReferences] = relation;
      const targetBody = models.get(targetName);
      if (!targetBody || targetName === "Organization" || !directTenantKey(targetBody)) continue;
      const fields = rawFields.split(",").map(value => value.trim());
      const references = rawReferences.split(",").map(value => value.trim());
      assert.ok(fields.includes("organizationId"),
        modelName + " -> " + targetName + " must carry organizationId in its local FK.");
      assert.ok(references.includes("organizationId"),
        modelName + " -> " + targetName + " must reference the parent's organizationId.");
      const uniqueSelector = "@@unique([" + references.join(", ") + "])";
      assert.ok(targetBody.split("\n").some(value => value.trim() === uniqueSelector),
        targetName + " must expose the exact composite unique key " + uniqueSelector + ".");
      tenantRelations.push({ modelName, targetName, fields, references });
    }
  }

  assert.equal(tenantRelations.length, 8,
    "Any addition/removal of a tenant-owned relation requires an explicit composite-FK review.");
});

test("tenant composite foreign-key schema is represented by the checked-in SQL migration", () => {
  const migration = read("prisma/migrations/20261223000100_tenant_composite_foreign_keys/migration.sql");
  const preflight = migration.indexOf("DO $$");
  const firstDdl = migration.indexOf('ALTER TABLE "Enrollment" DROP CONSTRAINT');
  assert.ok(preflight >= 0 && firstDdl > preflight,
    "Cross-organization mismatch preflight must run before replacing foreign keys.");
  const constraints = [
    ['Enrollment', 'Enrollment_studentId_fkey', 'Enrollment_organizationId_studentId_fkey',
      '("organizationId", "studentId") REFERENCES "Student"("organizationId", id)'],
    ['Collection', 'Collection_studentId_fkey', 'Collection_organizationId_studentId_fkey',
      '("organizationId", "studentId") REFERENCES "Student"("organizationId", id)'],
    ['ExpenseItem', 'ExpenseItem_auditId_fkey', 'ExpenseItem_organizationId_auditId_fkey',
      '("organizationId", "auditId") REFERENCES "Audit"("organizationId", "auditId")'],
    ['MobileSession', 'MobileSession_tenantUserId_fkey', 'MobileSession_organizationId_tenantUserId_fkey',
      '("organizationId", "tenantUserId") REFERENCES "TenantUser"("organizationId", id)'],
    ['OfficerPagePresence', 'OfficerPagePresence_tenantUserId_fkey', 'OfficerPagePresence_organizationId_tenantUserId_fkey',
      '("organizationId", "tenantUserId") REFERENCES "TenantUser"("organizationId", id)'],
    ['ArrearPaymentLink', 'ArrearPaymentLink_receiptId_fkey', 'ArrearPaymentLink_organizationId_receiptId_fkey',
      '("organizationId", "receiptId") REFERENCES "Collection"("organizationId", id)'],
    ['PenaltySettlementEvent', 'PenaltySettlementEvent_penaltyRecordId_fkey', 'PenaltySettlementEvent_organizationId_penaltyRecordId_fkey',
      '("organizationId", "penaltyRecordId") REFERENCES "Penalty"("organizationId", id)'],
    ['PenaltySettlementEvent', 'PenaltySettlementEvent_receiptId_fkey', 'PenaltySettlementEvent_organizationId_receiptId_fkey',
      '("organizationId", "receiptId") REFERENCES "Collection"("organizationId", id)']
  ];
  for (const [table, previous, replacement, foreignKey] of constraints) {
    assert.ok(migration.includes('ALTER TABLE "' + table + '" DROP CONSTRAINT "' + previous + '"'),
      table + " must explicitly remove the previous single-column FK " + previous + ".");
    assert.ok(migration.includes('ALTER TABLE "' + table + '" ADD CONSTRAINT "' + replacement + '" FOREIGN KEY ' + foreignKey),
      table + " must install composite tenant FK " + replacement + ".");
  }
  assert.match(migration, /IF EXISTS \(SELECT 1 FROM "Enrollment" e JOIN "Student" s[\s\S]*Enrollment student/);
  assert.match(migration, /IF EXISTS \(SELECT 1 FROM "ExpenseItem" e JOIN "Audit" a[\s\S]*ExpenseItem audit/);
  assert.match(migration, /COMMIT;\s*$/);
});