# CLEAR development log

## 2026-12-29 — Global Admin audit archive and role-separation design

- Reconfirmed that the existing append-only trigger migration protects against ordinary UPDATE/DELETE/TRUNCATE paths, not a privileged table/schema owner or superuser.
- Added `docs/global-admin-audit-archive-design-2026-12-29.md` specifying separate migration/runtime/audit-reader/archive identities, least-privilege grants, canonical hash-chained export batches, external checkpoints, delivery verification, alerting, and restore reconciliation.
- No archive provider or independent destination was assumed. A second table/schema or application-writable bucket is not an independent archive; if no existing $0 destination meets the requirements, the control remains explicitly unavailable.
- No Production database inspection, role/grant change, migration, secret access, workflow, test, build, merge or deployment was performed.

## 2026-12-29 — Public remittance transaction review

- Confirmed that public online-remittance student resolution is performed with `tx.student.findFirst` inside the same organization-context financial transaction as duplicate-reference checks, proof creation and audit logging.
- Removed the unused root-Prisma `resolveStudentDbId` helper to prevent accidental use outside the scoped transaction.
- Added a source-contract test for this boundary and documented the review in the authorization inventory. Tests were intentionally not run yet.
- No Production database, Neon migration, workflow, build, secret, or deployment action was performed.


## 2026-12-29 — Server Action authorization and Global Admin continuity

- Reviewed cashier remittance, collection-credit preview, and student roster Server Actions. Their reviewed database writes use financial/organization transaction wrappers and callback transaction clients; the full 26-action inventory remains open.
- Added `lockGlobalAdminRoster`, a transaction-scoped Postgres advisory lock shared by bootstrap revocation and Global Admin status changes.
- `updateGlobalAdminStatus` now refuses to disable/revoke the last active database-backed Global Super Admin while holding the roster lock. This closes the concurrent two-admin-status write-skew path as well as the single-last-admin case.
- Added a source-contract regression to `scripts/ci/bootstrap-admin-policy.test.mjs`, already included by `test:security`. Tests have not been run.
- Updated the authorization inventory. No Production database, migration, grant, Vercel environment, workflow, build or deployment action was performed.


## 2026-12-29 — Collection preview authority revalidation

- Changed `getStudentPaymentCredits` to use `withFinancialTransaction` and an officer-derived `tab-payment` authority instead of organization-only context.
- The student and collection receipt preview queries now run only after the financial transaction helper locks/revalidates the organization and current tenant/global officer permissions.
- Added a source-contract regression to the existing `scripts/ci/tenant-database-audit.test.mjs` suite (included in `test:security`). No tests were run.
- Updated the API/Server Action authorization inventory. No database, migration, workflow, build, or deployment action was performed.
