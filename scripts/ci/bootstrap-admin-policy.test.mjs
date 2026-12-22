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
