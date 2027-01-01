import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

function assertDisposableCiDatabase() {
  assert.equal(process.env.CI, "true", "This integration test is CI-only.");
  const raw = process.env.DATABASE_URL;
  assert.ok(raw, "DATABASE_URL is required.");
  const url = new URL(raw);
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(url.hostname),
    "Refusing to run outside a local disposable PostgreSQL service.");
  assert.equal(url.pathname.replace(/^\//, "").split("?")[0], "clear_ci",
    "Refusing to run outside the disposable clear_ci database.");
}

function isAppendOnlyError(error) {
  return /GlobalAdminAudit is append-only/i.test(String(error?.message ?? error));
}

test("GlobalAdminAudit rejects UPDATE, DELETE and TRUNCATE at the database boundary", {
  skip: process.env.CI !== "true",
}, async () => {
  assertDisposableCiDatabase();
  const prisma = new PrismaClient();
  const email = "audit-test-" + randomUUID() + "@example.invalid";
  try {
    const created = await prisma.globalAdminAudit.create({
      data: {
        actorEmail: email,
        targetEmail: email,
        action: "CI_APPEND_ONLY_FIXTURE",
        details: "Disposable synthetic fixture.",
      },
      select: { id: true, action: true, details: true },
    });

    await assert.rejects(
      prisma.globalAdminAudit.update({
        where: { id: created.id },
        data: { details: "tampered" },
      }),
      isAppendOnlyError,
    );
    await assert.rejects(
      prisma.globalAdminAudit.delete({ where: { id: created.id } }),
      isAppendOnlyError,
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('TRUNCATE TABLE "GlobalAdminAudit"'),
      isAppendOnlyError,
    );

    const unchanged = await prisma.globalAdminAudit.findUnique({
      where: { id: created.id },
      select: { action: true, details: true },
    });
    assert.deepEqual(unchanged, {
      action: "CI_APPEND_ONLY_FIXTURE",
      details: "Disposable synthetic fixture.",
    });
  } finally {
    // The fixture is intentionally retained in this disposable CI database:
    // the policy under test correctly forbids its deletion.
    await prisma.$disconnect();
  }
});

function isBootstrapRevocationAppendOnlyError(error) {
  return /GlobalAdminBootstrapRevocation is append-only/i.test(String(error?.message ?? error));
}

test("GlobalAdminBootstrapRevocation rejects UPDATE, DELETE and TRUNCATE at the database boundary", {
  skip: process.env.CI !== "true",
}, async () => {
  assertDisposableCiDatabase();
  const prisma = new PrismaClient();
  const actorEmail = "bootstrap-revocation-actor-" + randomUUID() + "@example.invalid";
  const bootstrapEmail = "bootstrap-revocation-target-" + randomUUID() + "@example.invalid";
  try {
    const actor = await prisma.globalSuperAdmin.create({
      data: {
        email: actorEmail,
        fullName: "Disposable CI revocation actor",
        status: "Active",
        invitedBy: actorEmail,
        invitationExpiresAt: new Date(Date.now() + 60_000),
        activatedAt: new Date(),
      },
      select: { id: true },
    });
    const marker = await prisma.globalAdminBootstrapRevocation.create({
      data: {
        email: bootstrapEmail,
        revokedById: actor.id,
        revokedByEmail: actorEmail,
        reason: "Disposable PostgreSQL append-only test fixture.",
      },
      select: { email: true, reason: true },
    });

    await assert.rejects(
      prisma.globalAdminBootstrapRevocation.update({
        where: { email: bootstrapEmail },
        data: { reason: "tampered" },
      }),
      isBootstrapRevocationAppendOnlyError,
    );
    await assert.rejects(
      prisma.globalAdminBootstrapRevocation.delete({ where: { email: bootstrapEmail } }),
      isBootstrapRevocationAppendOnlyError,
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('TRUNCATE TABLE "GlobalAdminBootstrapRevocation"'),
      isBootstrapRevocationAppendOnlyError,
    );

    const unchanged = await prisma.globalAdminBootstrapRevocation.findUnique({
      where: { email: bootstrapEmail },
      select: { email: true, reason: true },
    });
    assert.deepEqual(unchanged, marker);
  } finally {
    // Keep the append-only fixture rows in this disposable CI database.
    await prisma.$disconnect();
  }
});

