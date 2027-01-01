
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../app/department/[department]/(protected)/remittances/actions.ts", import.meta.url),
  "utf8",
);

test("public remittance matches the student and creates the proof in one organization transaction", () => {
  const start = source.indexOf("export async function submitOnlineRemittance(");
  const end = source.indexOf("export async function submitOnlineRemittanceDirect(", start);
  assert.ok(start >= 0 && end > start, "public submission action is present");
  const action = source.slice(start, end);
  const transactionStart = action.indexOf("await withFinancialTransaction(");
  const studentLookup = action.indexOf("await tx.student.findFirst(", transactionStart);
  const remittanceCreate = action.indexOf("await tx.onlineRemittance.create(", transactionStart);
  assert.ok(transactionStart >= 0, "submission uses the financial transaction wrapper");
  assert.ok(studentLookup > transactionStart, "student roster match occurs after transaction starts");
  assert.ok(remittanceCreate > studentLookup, "pending proof is created after the roster match");
  assert.match(action, /tenantContext: \{ organizationId: orgId, authority: \{ kind: "public" \} \} \}/);
  assert.doesNotMatch(action, /prisma\.student\./);
  assert.doesNotMatch(action, /resolveStudentDbId/);
});

test("obsolete root-Prisma student resolver is not retained", () => {
  assert.doesNotMatch(source, /resolveStudentDbId/);
});