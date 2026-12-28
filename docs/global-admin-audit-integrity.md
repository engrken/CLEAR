# CLEAR Global Admin audit-log integrity

**Status:** source/migration proposal; not applied to Production.

## Controls

- Global administrator invitation, renewal, activation, sign-in, disable, enable and revoke events are written to `GlobalAdminAudit`.
- The additive database migration installs row-level triggers that reject UPDATE and DELETE, plus a statement-level trigger that rejects TRUNCATE.
- Normal application code remains insert-only. The security-audit page continues to use paginated read access.
- A disposable-PostgreSQL CI regression creates one synthetic audit row and verifies that UPDATE, DELETE and TRUNCATE fail while the row remains unchanged.

## Limits

This is an append-only database guard against ordinary application mutation paths and accidental maintenance operations. It is not a cryptographic hash chain, immutable external archive, or defense against a database owner/superuser who can disable triggers, alter the table, or rewrite storage. Production-grade resistance to a privileged database compromise still requires a separately owned audit table/schema, a runtime role that does not own the table and lacks UPDATE/DELETE/TRUNCATE/ALTER privileges, and independent protected backups or an external immutable archive.

Do not modify existing audit rows during deployment. The migration creates only a trigger function and triggers; it does not rewrite existing rows or add extensions. No Production database, Vercel environment, or deployment has been changed.


## 2026-12-28 hardening follow-up

The row/statement triggers are confirmed by disposable PostgreSQL CI to reject UPDATE, DELETE and TRUNCATE. Their threat boundary remains limited: a database owner/superuser can alter the function, disable/drop the trigger, rewrite the table or storage.

Before Production use, separately verify that the application runtime role does not own `GlobalAdminAudit`, cannot ALTER/DROP the table or trigger, and lacks UPDATE/DELETE/TRUNCATE privileges. Keep a separate migration owner for DDL. Then add independent protected audit export/retention (a separately controlled external immutable archive or security account) with alerting on archive delivery failures and periodic reconciliation. The current source/migration does not yet provide a cryptographic hash chain or independent immutable archive.

Do not apply further Production grants or change roles until the actual Vercel Production database identity has been verified through an authorized read-only inspection and the migration path has been rehearsed on disposable PostgreSQL.


## Integrated control and limitation review (2026-12-28)

The append-only row/statement triggers passed again on the combined #228 validation head. Synthetic tests reject UPDATE, DELETE and TRUNCATE. This protects against ordinary application-role operations only; a table/schema owner or superuser may still alter privileges/functions/triggers or the table itself.

Before Production use, verify from an authorized read-only posture that the actual Vercel runtime database role does not own GlobalAdminAudit, cannot ALTER/DROP it, and has no UPDATE/DELETE/TRUNCATE privileges. Use a separate migration owner for DDL. Then design an independent immutable archive/retention destination under a separate security account with delivery-failure alerts and periodic reconciliation. The current implementation is not a cryptographic hash chain and does not provide an external immutable archive.

No Production role/grant or archive configuration was changed.


## 2026-12-28 — bootstrap revocation marker integrity

The new GlobalAdminBootstrapRevocation table has BEFORE UPDATE/DELETE and BEFORE TRUNCATE triggers. The disposable PostgreSQL test creates a synthetic active database-backed GlobalSuperAdmin actor, inserts a marker, and verifies all three mutation paths are rejected while the row remains unchanged. The actor foreign key uses ON DELETE RESTRICT.

The marker is not a substitute for GlobalAdminAudit: both the permanent state and the reason-bearing audit event are inserted in one verified Global Admin transaction. A database owner/superuser can still disable/drop the triggers or rewrite the data. Runtime/migration-role separation and independent external archive remain necessary for stronger resistance.
