import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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


const readSource = relativePath =>
  readFileSync(new URL(relativePath, import.meta.url), "utf8");

test("disabling bootstrap blocks OTP eligibility and existing bootstrap sessions", () => {
  const source = readSource("../../lib/super-admin.ts");
  assert.ok(source.includes("isBootstrapAdminEnabled(process.env.BOOTSTRAP_SUPER_ADMIN_ENABLED)"));
  assert.ok(source.includes("if (!isSuperAdminEmail(clean)) return null;"));
  const verifierStart = source.indexOf("export async function verifyGlobalAdminSession");
  assert.notEqual(verifierStart, -1);
  assert.ok(source.slice(verifierStart).includes("if (!isSuperAdminEmail(email)) return null;"));
});

test("disabled bootstrap identity remains reserved and cannot obtain tenant OTPs", () => {
  const superAdmin = readSource("../../lib/super-admin.ts");
  const permissions = readSource("../../lib/permissions.ts");
  const departmentOtp = readSource("../../lib/department-otp.ts");
  const mobileOtp = readSource("../../lib/mobile/otp.ts");

  assert.ok(superAdmin.includes("if (isConfiguredBootstrapAdminEmail(clean)) return true;"));
  assert.ok(permissions.includes("if ((await isReservedGlobalAdminEmail(email)) && !isSuper)"));
  assert.ok(departmentOtp.includes("if (await isReservedGlobalAdminEmail(normalizedEmail)) {"));
  assert.ok(departmentOtp.includes("return issueSuperAdminOtp(normalizedEmail);"));
  assert.ok(departmentOtp.includes("if (await isReservedGlobalAdminEmail(norm(email))) return fail;"));
  assert.ok(mobileOtp.includes("if (await isReservedGlobalAdminEmail(email)) return reply;"));
  assert.ok(mobileOtp.includes("if (await isReservedGlobalAdminEmail(email)) throw new ApiFailure"));
});

test("bootstrap email cannot be invited or changed through Global Admin management", () => {
  const actions = readSource("../../app/dashboard/provisions/super-admin-actions.ts");
  assert.ok(actions.includes("email === actorEmail || isConfiguredBootstrapAdminEmail(email)"));
  assert.ok(actions.includes("target.email === actorEmail || isConfiguredBootstrapAdminEmail(target.email)"));
});

test("Global Administrator page shows the loaded deployment bootstrap status without changing it", () => {
  const manager = readSource("../../app/dashboard/provisions/GlobalAdminManager.tsx");
  assert.ok(manager.includes("isBootstrapAdminEnabled(process.env.BOOTSTRAP_SUPER_ADMIN_ENABLED)"));
  assert.ok(manager.includes("Enabled in this deployment"));
  assert.ok(manager.includes("Disabled in this deployment"));
  assert.ok(manager.includes("Not configured"));
  assert.ok(manager.includes("It does not change the"));
  assert.ok(manager.includes("setting or verify another deployment."));
});
