# CLEAR Global Admin audit archival and role-separation design

**Date:** 2026-12-29  
**Status:** Design checkpoint only. No Production database, migration, role, backup target, external archive, secret, or deployment was changed.

## 1. Current control and threat boundary

The existing additive migration installs:
- row-level triggers rejecting UPDATE and DELETE on `GlobalAdminAudit`;
- a statement-level trigger rejecting TRUNCATE;
- ordinary application behavior that inserts audit events and reads them through a principal-scoped, paginated path.

These controls protect against accidental or ordinary application-level mutation. They do not protect against a table/schema owner or superuser who can alter/drop the table, function or trigger, change ownership, or restore an older database image. A trigger-protected table is not an independent immutable archive.

## 2. Required database privilege split

Use distinct identities with no inherited membership between them:

| Principal | Required capability | Explicitly deny |
|---|---|---|
| Migration owner | DDL during a controlled migration window | Application login, routine runtime use |
| CLEAR application runtime | Authenticated INSERT; narrowly scoped SELECT needed by audit UI | UPDATE, DELETE, TRUNCATE, ALTER, DROP, trigger control, ownership, grant option, superuser/BYPASSRLS |
| Audit reader | Principal-scoped SELECT only | INSERT/UPDATE/DELETE, DDL, ownership, grant option |
| Backup/archive operator | Export/backup and verification under separate operational credentials | Application login and interactive tenant mutation |

The exact Production principal, table owner, grants, memberships and RLS bypass attributes must be established by a read-only catalog inspection before rollout. Do not infer them from Vercel environment variable names. Rehearse every grant/revoke against disposable PostgreSQL first. Do not apply role changes to Production as part of this source-only cycle.

## 3. Independent archive contract

A future archive must be outside the database's administrative failure domain. A second table/schema in the same database, a second bucket under the same broadly privileged credential, or a GitHub repository writable by the application is not independent protection.

The archive pipeline should:
1. Read audit rows in stable primary-key order using a dedicated read-only export principal.
2. Serialize a canonical, versioned record format with explicit encoding and UTC timestamps.
3. Include the previous record hash and calculate a cryptographic digest over the canonical event payload plus previous hash. Record the algorithm and format version.
4. Export bounded batches with an inclusive start/exclusive end cursor and a durable checkpoint. Re-running a batch must be idempotent.
5. Store batch manifests containing first/last event IDs, count, content digest, export timestamp and exporter identity.
6. Deliver to an independently administered destination with retention/immutability controls, separate credentials and no delete permission for the application runtime.
7. Verify the stored bytes and manifest after delivery. Alert on failed export, missing sequence ranges, hash mismatch, archive age beyond the objective, or unexpected destination permission changes.
8. Reconcile archive checkpoints against the database without updating or deleting source audit rows.

A hash chain detects alteration only when a trusted chain head/checkpoint is stored outside the source database. If an attacker can rewrite the database and all local checkpoints, an internally consistent rewritten chain can be fabricated.

## 4. Failure and recovery behavior

- Audit writes remain in the same transaction as the privileged action they describe; the action must fail closed if its required audit insert fails.
- Archive delivery is asynchronous and must not hold the privileged transaction open during network I/O.
- Export lag must be observable. Define a maximum archive recovery-point objective and alert before it is exceeded.
- Retry delivery using deterministic batch IDs and content digests. Never mark a batch archived before destination verification.
- Preserve the source audit rows during archive outages; do not purge source rows to compensate for a failed export.
- Recovery must restore both the application database and archive checkpoint, then reconcile event IDs, counts and digests before reopening privileged actions.
- Any suspected archive compromise requires preserving the last known-good external checkpoint and investigating destination audit logs separately.

## 5. Cost and provider constraints

No new paid service is assumed or authorized by this design. Before implementation, select an existing independently administered backup/archive destination that satisfies retention, access separation, export/restore and cost requirements. If no such destination exists, document that independent archival remains unavailable rather than claiming the database triggers provide equivalent protection.

Do not use ordinary CI artifacts, a developer-controlled Git branch, or a bucket writable by the application credential as a substitute for a protected archive. Do not store secrets or decrypted database URLs in manifests or logs.

## 6. Rollout acceptance gates

- Production catalog evidence identifies the actual table owner, runtime principal, role memberships, superuser/BYPASSRLS status and effective privileges.
- Disposable PostgreSQL proves the runtime cannot UPDATE, DELETE, TRUNCATE, ALTER, DROP, disable triggers or grant privileges, while required audited actions can INSERT.
- Audit reader can read only authorized records and cannot mutate or export outside its assigned scope.
- Archive destination ownership and credentials are independent of the application and database migration owners.
- Export is idempotent, bounded, checkpointed, verified and alerting; corruption and delivery failure are tested.
- Restore drill verifies a known event range against external manifests and hashes.
- Retention and privacy requirements are approved by the data owner before any expiry or purge policy is configured.

Until all gates pass, describe the existing CLEAR audit protection as database append-only enforcement against ordinary runtime mutations, not immutable or independently archived audit evidence.
