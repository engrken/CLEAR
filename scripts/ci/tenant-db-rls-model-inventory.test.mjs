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

test("Production RLS design classifies every current Prisma model exactly once", () => {
  const schema = read("prisma/schema.prisma");
  const design = read("docs/production-rls-and-runtime-role-rollout-2026-12-28.md");
  const models = readPrismaModels(schema);
  const direct = models.filter(model => model.hasDirectOrganizationId).map(model => model.name).sort();
  const nonDirect = models.filter(model => !model.hasDirectOrganizationId).map(model => model.name).sort();

  const directSection = design.match(/source scan found 28 with a direct `organizationId` field:\s*\n\n`([^`]+)`/);
  assert.ok(directSection, "RLS design must retain the explicit direct-tenant-key model list.");
  const documentedDirect = parseDocumentedModelNames(directSection[1], "Direct organizationId model list");

  const nonDirectSection = design.match(/The other 11 models[\s\S]*?(?=\n\nThree organization-keyed)/);
  assert.ok(nonDirectSection, "RLS design must retain the explicit purpose-bound/global model list.");
  const documentedNonDirect = parseDocumentedModelNames(nonDirectSection[0], "Non-direct organizationId model list");

  assert.equal(models.length, 39, "A schema model addition/removal requires an RLS classification review.");
  assert.equal(direct.length, 28, "Direct organizationId model count must match the reviewed inventory.");
  assert.equal(nonDirect.length, 11, "All remaining models must receive a purpose-bound classification.");
  assert.deepEqual(documentedDirect, direct, "The documented direct-tenant list must exactly match Prisma schema fields.");
  assert.deepEqual(documentedNonDirect, nonDirect, "Every non-direct model must be explicitly classified in the RLS design.");
  assert.deepEqual([...documentedDirect, ...documentedNonDirect].sort(), models.map(model => model.name).sort(),
    "No Prisma model may be omitted from or multiply assigned in the RLS classification.");
});

test("RLS design distinguishes relationless organization-keyed models from MobileSession relations", () => {
  const schema = read("prisma/schema.prisma");
  const design = read("docs/production-rls-and-runtime-role-rollout-2026-12-28.md");
  const models = readPrismaModels(schema);
  const direct = new Set(models.filter(model => model.hasDirectOrganizationId).map(model => model.name));
  const byName = new Map(models.map(model => [model.name, model]));
  const relationless = design.match(/Three organization-keyed models[^:]*:\s*`([^`]+)`/);
  assert.ok(relationless, "The three relationless organization-keyed models must stay explicitly identified.");
  const names = parseDocumentedModelNames(relationless[1], "Relationless organization-keyed model list");
  assert.deepEqual(names, ["MobileWebHandoff", "OfficerPagePresence", "PaymentRequest"].sort());
  for (const name of names) {
    assert.ok(direct.has(name), name + " must retain its direct organizationId field.");
    assert.equal(byName.get(name)?.hasOrganizationRelation, false, name + " must remain explicitly relationless.");
  }
  assert.equal(byName.get("MobileSession")?.hasOrganizationRelation, true,
    "MobileSession has a direct Organization relation and must not be mislabeled relationless.");
  assert.equal(byName.get("MobileSession")?.hasCompositeTenantUserRelation, true,
    "MobileSession must retain its composite organization/TenantUser ownership relation.");
});

test("table-level RLS policy matrix covers every Prisma model exactly once", () => {
  const schema = read("prisma/schema.prisma");
  const matrix = read("docs/tenant-rls-policy-matrix-2026-12-31.md");
  const models = readPrismaModels(schema);
  const rows = [...matrix.matchAll(/^\| `([A-Z][A-Za-z0-9_]*)` \|([^\n]*)/gm)]
    .map(([, name, remainder]) => ({ name, remainder }));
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
