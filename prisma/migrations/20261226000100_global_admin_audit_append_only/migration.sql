-- Keep privileged global-admin audit events append-only at the database boundary.
-- This protects against ordinary application UPDATE/DELETE/TRUNCATE paths. A database
-- owner/superuser can still disable triggers; runtime/migration role separation remains
-- necessary for stronger resistance to a fully privileged database compromise.

CREATE OR REPLACE FUNCTION "clear_reject_global_admin_audit_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'GlobalAdminAudit is append-only; % is not permitted', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "GlobalAdminAudit_reject_update_delete"
BEFORE UPDATE OR DELETE ON "GlobalAdminAudit"
FOR EACH ROW
EXECUTE FUNCTION "clear_reject_global_admin_audit_mutation"();

CREATE TRIGGER "GlobalAdminAudit_reject_truncate"
BEFORE TRUNCATE ON "GlobalAdminAudit"
FOR EACH STATEMENT
EXECUTE FUNCTION "clear_reject_global_admin_audit_mutation"();
