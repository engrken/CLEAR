# Database tenant integrity — Phase 1 (prepared)

Date: 2026-12-23

## Scope

This proposed source change adds composite unique keys and foreign keys to prevent tenant-bearing CLEAR rows from referencing a Student, Audit, TenantUser, Collection, or Penalty belonging to a different organization. It preserves the existing referential delete actions and existing single-tenant application model.

The migration checks eight existing relationship invariants before doing any DDL and aborts if a cross-organization row is found. It does not update, delete, or rewrite financial records. The pre-deployment read-only review returned zero mismatches for all eight relationships.

## Validation

The existing GitHub Actions clear-web job applies migrations to its disposable PostgreSQL clear_ci database and runs Prisma schema-drift validation; the existing migrate job also rehearses the full migration history. This change adds a guarded test to clear-web that checks all eight composite constraints and exercises representative cross-organization Enrollment and MobileSession inserts using synthetic identifiers, inside a transaction. No additional workflow was created.

## Explicitly not included

- No production Neon migration, snapshot, grant, role, credential, or RLS change. The repository's PR Neon-branch creation job is disabled on this branch so review CI uses disposable PostgreSQL only. An existing CI-created preview branch is noted separately for owner-authorized cleanup.
- No production data mutation and no change to financial calculations, posting rules, audit semantics, or user roles.
- No merge or deployment.
- RLS and least-privilege DB role reduction remain separate work until transaction-scoped tenant context, connection pooling, system/background jobs, and global-admin access patterns are designed and tested.

This document describes a proposed PR branch, not a released production change.
