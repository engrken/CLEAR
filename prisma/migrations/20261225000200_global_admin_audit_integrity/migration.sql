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

CREATE FUNCTION "assign_global_admin_audit_chain"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $audit$
DECLARE
  latest_sequence BIGINT;
  latest_hash TEXT;
  next_sequence BIGINT;
  calculated_hash TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(202612250001::bigint);

  SELECT "sequenceNumber", "entryHash"
  INTO latest_sequence, latest_hash
  FROM "GlobalAdminAudit"
  ORDER BY "sequenceNumber" DESC
  LIMIT 1;

  IF NOT FOUND THEN
    latest_sequence := 0;
    latest_hash := NULL;
  END IF;

  next_sequence := latest_sequence + 1;
  IF NEW."createdAt" IS NULL THEN
    NEW."createdAt" := CURRENT_TIMESTAMP;
  END IF;
  calculated_hash := "_clear_global_admin_audit_hash"(
    NEW."id", next_sequence, latest_hash, NEW."actorEmail",
    NEW."targetEmail", NEW."action", NEW."details", NEW."createdAt"
  );

  -- Older application instances omit these new columns during a rolling deploy.
  -- Fill omitted values, but reject conflicting values from the new app.
  IF NEW."sequenceNumber" IS NOT NULL AND NEW."sequenceNumber" <> next_sequence THEN
    RAISE EXCEPTION 'GlobalAdminAudit sequence conflict';
  END IF;
  IF NEW."previousHash" IS NOT NULL AND NEW."previousHash" IS DISTINCT FROM latest_hash THEN
    RAISE EXCEPTION 'GlobalAdminAudit previous hash conflict';
  END IF;
  IF NEW."entryHash" IS NOT NULL AND NEW."entryHash" <> calculated_hash THEN
    RAISE EXCEPTION 'GlobalAdminAudit entry hash conflict';
  END IF;

  NEW."sequenceNumber" := next_sequence;
  NEW."previousHash" := latest_hash;
  NEW."entryHash" := calculated_hash;
  RETURN NEW;
END;
$audit$;

CREATE TRIGGER "GlobalAdminAudit_assign_chain"
  BEFORE INSERT ON "GlobalAdminAudit"
  FOR EACH ROW EXECUTE FUNCTION "assign_global_admin_audit_chain"();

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
