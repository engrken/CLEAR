-- Global administrator security events become sequentially hash-linked and append-only.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE "GlobalAdminAudit"
  ADD COLUMN "sequenceNumber" BIGINT,
  ADD COLUMN "previousHash" TEXT,
  ADD COLUMN "entryHash" TEXT;

CREATE FUNCTION "_clear_global_admin_audit_hash"(
  p_id TEXT,
  p_sequence BIGINT,
  p_previous_hash TEXT,
  p_actor_email TEXT,
  p_target_email TEXT,
  p_action TEXT,
  p_details TEXT,
  p_created_at TIMESTAMPTZ
) RETURNS TEXT
LANGUAGE SQL IMMUTABLE
AS $$
  SELECT encode(digest(convert_to(
    CASE WHEN p_id IS NULL THEN '-1:' ELSE octet_length(p_id)::text || ':' || p_id END ||
    CASE WHEN p_sequence IS NULL THEN '-1:' ELSE octet_length(p_sequence::text)::text || ':' || p_sequence::text END ||
    CASE WHEN p_previous_hash IS NULL THEN '-1:' ELSE octet_length(p_previous_hash)::text || ':' || p_previous_hash END ||
    CASE WHEN p_actor_email IS NULL THEN '-1:' ELSE octet_length(p_actor_email)::text || ':' || p_actor_email END ||
    CASE WHEN p_target_email IS NULL THEN '-1:' ELSE octet_length(p_target_email)::text || ':' || p_target_email END ||
    CASE WHEN p_action IS NULL THEN '-1:' ELSE octet_length(p_action)::text || ':' || p_action END ||
    CASE WHEN p_details IS NULL THEN '-1:' ELSE octet_length(p_details)::text || ':' || p_details END ||
    CASE WHEN p_created_at IS NULL THEN '-1:' ELSE
      octet_length(to_char(p_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text || ':' ||
      to_char(p_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    END
  , 'UTF8'), 'sha256'), 'hex');
$$;

WITH RECURSIVE ordered AS (
  SELECT "id", row_number() OVER (ORDER BY "createdAt" ASC, "id" ASC) AS position
  FROM "GlobalAdminAudit"
),
chain AS (
  SELECT
    a."id",
    o.position::BIGINT AS sequence_number,
    NULL::TEXT AS previous_hash,
    "_clear_global_admin_audit_hash"(
      a."id", o.position::BIGINT, NULL::TEXT, a."actorEmail", a."targetEmail",
      a."action", a."details", a."createdAt"
    ) AS entry_hash
  FROM ordered o
  JOIN "GlobalAdminAudit" a ON a."id" = o."id"
  WHERE o.position = 1

  UNION ALL

  SELECT
    a."id",
    o.position::BIGINT AS sequence_number,
    c.entry_hash AS previous_hash,
    "_clear_global_admin_audit_hash"(
      a."id", o.position::BIGINT, c.entry_hash, a."actorEmail", a."targetEmail",
      a."action", a."details", a."createdAt"
    ) AS entry_hash
  FROM chain c
  JOIN ordered o ON o.position = c.sequence_number + 1
  JOIN "GlobalAdminAudit" a ON a."id" = o."id"
)
UPDATE "GlobalAdminAudit" AS audit
SET
  "sequenceNumber" = chain.sequence_number,
  "previousHash" = chain.previous_hash,
  "entryHash" = chain.entry_hash
FROM chain
WHERE audit."id" = chain."id";

DROP FUNCTION "_clear_global_admin_audit_hash"(
  TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ
);

ALTER TABLE "GlobalAdminAudit"
  ALTER COLUMN "sequenceNumber" SET NOT NULL,
  ALTER COLUMN "entryHash" SET NOT NULL;

CREATE UNIQUE INDEX "GlobalAdminAudit_sequenceNumber_key"
  ON "GlobalAdminAudit"("sequenceNumber");
CREATE UNIQUE INDEX "GlobalAdminAudit_entryHash_key"
  ON "GlobalAdminAudit"("entryHash");

CREATE FUNCTION "reject_global_admin_audit_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'GlobalAdminAudit is append-only';
END;
$$;

CREATE TRIGGER "GlobalAdminAudit_reject_update_delete"
  BEFORE UPDATE OR DELETE ON "GlobalAdminAudit"
  FOR EACH ROW EXECUTE FUNCTION "reject_global_admin_audit_mutation"();

CREATE TRIGGER "GlobalAdminAudit_reject_truncate"
  BEFORE TRUNCATE ON "GlobalAdminAudit"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_global_admin_audit_mutation"();

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "GlobalAdminAudit" FROM PUBLIC;
