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
