-- Behaviour check for tenant-organization-policies.sql. Disposable local database only.
-- Seeds one synthetic row per protected table for two organizations, then acts as a
-- restricted role (not owner, not superuser, NOBYPASSRLS).
\set ON_ERROR_STOP 1
BEGIN;
DO $$
DECLARE t text; c record; org text; cols text; vals text; v text;
BEGIN
  SET LOCAL session_replication_role = replica; -- skip parent rows for synthetic seeds
  FOR t IN SELECT tablename FROM pg_policies WHERE policyname = 'tenant_isolation' LOOP
    FOREACH org IN ARRAY ARRAY['rls-org-a','rls-org-b'] LOOP
      cols := '"organizationId"'; vals := quote_literal(org);
      FOR c IN SELECT column_name, data_type, udt_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = t AND column_name <> 'organizationId'
          AND is_nullable = 'NO' AND column_default IS NULL
      LOOP
        v := CASE
          WHEN c.data_type IN ('text','character varying') THEN quote_literal(org || '-' || c.column_name)
          WHEN c.data_type IN ('integer','bigint','numeric','double precision') THEN '1'
          WHEN c.data_type = 'boolean' THEN 'false'
          WHEN c.data_type LIKE 'timestamp%' OR c.data_type = 'date' THEN 'now()'
          WHEN c.data_type IN ('json','jsonb') THEN quote_literal('{}')
          WHEN c.data_type = 'ARRAY' THEN quote_literal('{}')
          WHEN c.data_type = 'USER-DEFINED' THEN quote_literal((SELECT e.enumlabel FROM pg_enum e
            JOIN pg_type y ON y.oid = e.enumtypid WHERE y.typname = c.udt_name ORDER BY e.enumsortorder LIMIT 1))
        END;
        cols := cols || ', ' || quote_ident(c.column_name); vals := vals || ', ' || v;
      END LOOP;
      EXECUTE format('INSERT INTO %I (%s) VALUES (%s)', t, cols, vals);
    END LOOP;
  END LOOP;
END $$;

CREATE ROLE clear_rls_probe NOSUPERUSER NOBYPASSRLS NOLOGIN;
GRANT USAGE ON SCHEMA public TO clear_rls_probe;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO clear_rls_probe;
SET LOCAL ROLE clear_rls_probe;

DO $$
DECLARE t text; n bigint; total int := 0;
BEGIN
  FOR t IN SELECT tablename FROM pg_policies WHERE policyname = 'tenant_isolation' LOOP
    PERFORM set_config('app.current_organization_id', '', true);
    EXECUTE format('SELECT count(*) FROM %I', t) INTO n;
    ASSERT n = 0, t || ': rows visible without context';

    PERFORM set_config('app.current_organization_id', 'rls-org-a', true);
    EXECUTE format('SELECT count(*) FROM %I WHERE "organizationId" = %L', t, 'rls-org-a') INTO n;
    ASSERT n = 1, t || ': own row hidden';
    EXECUTE format('SELECT count(*) FROM %I WHERE "organizationId" = %L', t, 'rls-org-b') INTO n;
    ASSERT n = 0, t || ': other organization visible';
    EXECUTE format('UPDATE %I SET "organizationId" = "organizationId" WHERE "organizationId" = %L', t, 'rls-org-b');
    GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, t || ': other organization updatable';
    EXECUTE format('DELETE FROM %I WHERE "organizationId" = %L', t, 'rls-org-b');
    GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, t || ': other organization deletable';
    BEGIN
      EXECUTE format('UPDATE %I SET "organizationId" = %L WHERE "organizationId" = %L', t, 'rls-org-b', 'rls-org-a');
      RAISE EXCEPTION '%: row moved to another organization', t;
    EXCEPTION WHEN insufficient_privilege THEN NULL; -- the policy's WITH CHECK
    END;
    total := total + 1;
  END LOOP;
  ASSERT total = 27, 'expected 27 protected tables, found ' || total;
  RAISE NOTICE 'verified % tables', total;
END $$;
ROLLBACK;
