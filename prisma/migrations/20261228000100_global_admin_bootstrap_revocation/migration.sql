-- Durable, one-way revocation for the environment-configured bootstrap administrator.
-- Only an active database-backed GlobalSuperAdmin may insert this marker.
-- The marker is checked by OTP eligibility, web session verification and every
-- transaction-bound Global Admin principal validation.
CREATE TABLE "GlobalAdminBootstrapRevocation" (
    "email" TEXT NOT NULL,
    "revokedById" TEXT NOT NULL,
    "revokedByEmail" TEXT NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GlobalAdminBootstrapRevocation_pkey" PRIMARY KEY ("email"),
    CONSTRAINT "GlobalAdminBootstrapRevocation_email_normalized_check"
        CHECK ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254 AND position('@' IN "email") > 1),
    CONSTRAINT "GlobalAdminBootstrapRevocation_reason_check"
        CHECK (char_length(btrim("reason")) BETWEEN 10 AND 500),
    CONSTRAINT "GlobalAdminBootstrapRevocation_actor_fk"
        FOREIGN KEY ("revokedById")
        REFERENCES "GlobalSuperAdmin"("id")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "GlobalAdminBootstrapRevocation_revokedAt_idx"
    ON "GlobalAdminBootstrapRevocation"("revokedAt");

CREATE OR REPLACE FUNCTION "clear_reject_global_admin_bootstrap_revocation_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'GlobalAdminBootstrapRevocation is append-only; % is not permitted', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "GlobalAdminBootstrapRevocation_reject_update_delete"
BEFORE UPDATE OR DELETE ON "GlobalAdminBootstrapRevocation"
FOR EACH ROW
EXECUTE FUNCTION "clear_reject_global_admin_bootstrap_revocation_mutation"();

CREATE TRIGGER "GlobalAdminBootstrapRevocation_reject_truncate"
BEFORE TRUNCATE ON "GlobalAdminBootstrapRevocation"
FOR EACH STATEMENT
EXECUTE FUNCTION "clear_reject_global_admin_bootstrap_revocation_mutation"();
