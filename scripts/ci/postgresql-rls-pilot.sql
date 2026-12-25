\set ON_ERROR_STOP on

-- Disposable PostgreSQL pilot only. This script creates synthetic objects and
-- never connects to Neon or modifies application tables.
DROP TABLE IF EXISTS public.clear_rls_pilot;
DROP ROLE IF EXISTS clear_rls_pilot_runtime;

CREATE ROLE clear_rls_pilot_runtime
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE TABLE public.clear_rls_pilot (
  id BIGSERIAL PRIMARY KEY,
  organization_id TEXT NOT NULL,
  label TEXT NOT NULL
);

INSERT INTO public.clear_rls_pilot (organization_id, label) VALUES
  ('tenant-a', 'A seed row'),
  ('tenant-b', 'B seed row');

ALTER TABLE public.clear_rls_pilot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clear_rls_pilot FORCE ROW LEVEL SECURITY;

CREATE POLICY clear_rls_pilot_tenant_scope
ON public.clear_rls_pilot
USING (
  organization_id = NULLIF(current_setting('app.current_organization_id', true), '')
)
WITH CHECK (
  organization_id = NULLIF(current_setting('app.current_organization_id', true), '')
);

GRANT USAGE ON SCHEMA public TO clear_rls_pilot_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clear_rls_pilot TO clear_rls_pilot_runtime;
GRANT USAGE, SELECT ON SEQUENCE public.clear_rls_pilot_id_seq TO clear_rls_pilot_runtime;

-- Tenant A can read and mutate only its own rows.
BEGIN;
SET LOCAL ROLE clear_rls_pilot_runtime;
SELECT set_config('app.current_organization_id', 'tenant-a', true);
DO $pilot$
DECLARE
  visible_rows BIGINT;
  changed_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public.clear_rls_pilot;
  IF visible_rows <> 1 THEN
    RAISE EXCEPTION 'Tenant A expected one visible seed row, got %', visible_rows;
  END IF;

  UPDATE public.clear_rls_pilot SET label = 'A updated B' WHERE organization_id = 'tenant-b';
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 0 THEN
    RAISE EXCEPTION 'Tenant A modified a Tenant B row';
  END IF;

  DELETE FROM public.clear_rls_pilot WHERE organization_id = 'tenant-b';
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 0 THEN
    RAISE EXCEPTION 'Tenant A deleted a Tenant B row';
  END IF;

  INSERT INTO public.clear_rls_pilot (organization_id, label)
  VALUES ('tenant-a', 'A inserted row');

  BEGIN
    INSERT INTO public.clear_rls_pilot (organization_id, label)
    VALUES ('tenant-b', 'forged cross-tenant row');
    RAISE EXCEPTION 'Tenant A unexpectedly inserted a Tenant B row';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$pilot$;
COMMIT;

-- Tenant B sees its own row, not Tenant A's rows.
BEGIN;
SET LOCAL ROLE clear_rls_pilot_runtime;
SELECT set_config('app.current_organization_id', 'tenant-b', true);
DO $pilot$
DECLARE
  visible_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public.clear_rls_pilot;
  IF visible_rows <> 1 THEN
    RAISE EXCEPTION 'Tenant B expected one visible seed row, got %', visible_rows;
  END IF;
  IF EXISTS (SELECT 1 FROM public.clear_rls_pilot WHERE label = 'A inserted row') THEN
    RAISE EXCEPTION 'Tenant B saw Tenant A data';
  END IF;
END
$pilot$;
COMMIT;

-- Missing context fails closed for reads and writes.
BEGIN;
SET LOCAL ROLE clear_rls_pilot_runtime;
SELECT set_config('app.current_organization_id', '', true);
DO $pilot$
DECLARE
  visible_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public.clear_rls_pilot;
  IF visible_rows <> 0 THEN
    RAISE EXCEPTION 'Missing tenant context unexpectedly exposed % rows', visible_rows;
  END IF;

  BEGIN
    INSERT INTO public.clear_rls_pilot (organization_id, label)
    VALUES ('tenant-a', 'missing context must reject');
    RAISE EXCEPTION 'Missing tenant context unexpectedly allowed an insert';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$pilot$;
COMMIT;

-- A new transaction on the same connection must not inherit tenant A's local
-- setting after commit (pooled-connection reuse simulation).
BEGIN;
SET LOCAL ROLE clear_rls_pilot_runtime;
DO $pilot$
DECLARE
  tenant_context TEXT;
  visible_rows BIGINT;
BEGIN
  tenant_context := current_setting('app.current_organization_id', true);
  IF tenant_context = 'tenant-a' OR tenant_context = 'tenant-b' THEN
    RAISE EXCEPTION 'Tenant context leaked into a subsequent transaction';
  END IF;

  SELECT COUNT(*) INTO visible_rows FROM public.clear_rls_pilot;
  IF visible_rows <> 0 THEN
    RAISE EXCEPTION 'A reused connection without tenant context exposed % rows', visible_rows;
  END IF;
END
$pilot$;
ROLLBACK;

-- Ensure the restricted role is actually non-superuser and cannot bypass RLS.
DO $pilot$
DECLARE
  role_super BOOLEAN;
  role_bypass BOOLEAN;
BEGIN
  SELECT rolsuper, rolbypassrls INTO role_super, role_bypass
  FROM pg_roles WHERE rolname = 'clear_rls_pilot_runtime';
  IF role_super OR role_bypass THEN
    RAISE EXCEPTION 'Pilot runtime role must be NOBYPASSRLS and non-superuser';
  END IF;
END
$pilot$;

SELECT 'CLEAR synthetic RLS pilot passed' AS result;
