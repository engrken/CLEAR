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
  assert.match(source, /isConfiguredBootstrapAdminEmail\(email\)\s*&&\s*isBootstrapAdminEnabled/);
  assert.match(source, /if \(isConfiguredBootstrapAdminEmail\(clean\)\)\s*\{\s*if \(!isSuperAdminEmail\(clean\)\) return null/);
  assert.match(source, /if \(isConfiguredBootstrapAdminEmail\(email\)\)\s*\{\s*if \(!isSuperAdminEmail\(email\)\) return null/);
  assert.match(source, /const reserved = new Set\(emails\.filter\(isConfiguredBootstrapAdminEmail\)\)/);
  assert.match(source, /for \(const row of rows\) reserved\.add\(normalizeGlobalAdminEmail\(row\.email\)\)/);
  assert.match(source, /return \(await findReservedGlobalAdminEmails\(\[clean\]\)\)\.has\(clean\)/);
});
