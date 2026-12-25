\set ON_ERROR_STOP on

-- Disposable PostgreSQL only. This fixture mirrors the CLEAR model columns
-- and the organization-scoped TenantUser composite foreign key. The exact
-- committed migration is applied below, then all checks use a separate
-- non-owner, non-superuser, NOBYPASSRLS runtime role.

DROP TABLE IF EXISTS public."OfficerPagePresence" CASCADE;
DROP TABLE IF EXISTS public."TenantUser" CASCADE;
DROP TABLE IF EXISTS public."Organization" CASCADE;
DROP ROLE IF EXISTS clear_rls_presence_runtime;

CREATE ROLE clear_rls_presence_runtime
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE TABLE public."Organization" (
  "id" TEXT PRIMARY KEY,
  "subdomain" TEXT NOT NULL UNIQUE
);

CREATE TABLE public."TenantUser" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES public."Organization"("id") ON DELETE CASCADE,
  "fullName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Active',
  CONSTRAINT "TenantUser_organizationId_id_key" UNIQUE ("organizationId", "id")
);

CREATE TABLE public."OfficerPagePresence" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "tenantUserId" TEXT NOT NULL,
  "pageKey" TEXT NOT NULL,
  "lastSeen" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfficerPagePresence_organizationId_tenantUserId_fkey"
    FOREIGN KEY ("organizationId", "tenantUserId")
    REFERENCES public."TenantUser"("organizationId", "id") ON DELETE CASCADE
);

CREATE INDEX "OfficerPagePresence_organizationId_pageKey_lastSeen_idx"
  ON public."OfficerPagePresence"("organizationId", "pageKey", "lastSeen");
CREATE INDEX "OfficerPagePresence_organizationId_tenantUserId_idx"
  ON public."OfficerPagePresence"("organizationId", "tenantUserId");
CREATE INDEX "OfficerPagePresence_tenantUserId_lastSeen_idx"
  ON public."OfficerPagePresence"("tenantUserId", "lastSeen");

INSERT INTO public."Organization" ("id", "subdomain") VALUES
  ('tenant-a', 'tenant-a'),
  ('tenant-b', 'tenant-b');

INSERT INTO public."TenantUser" ("id", "organizationId", "fullName", "status") VALUES
  ('user-a', 'tenant-a', 'Tenant A Officer', 'Active'),
  ('user-b', 'tenant-b', 'Tenant B Officer', 'Active');

INSERT INTO public."OfficerPagePresence" ("id", "organizationId", "tenantUserId", "pageKey") VALUES
  ('00000000-0000-4000-8000-000000000001', 'tenant-a', 'user-a', 'students'),
  ('00000000-0000-4000-8000-000000000002', 'tenant-b', 'user-b', 'students');

\ir ../../prisma/migrations/20261226000100_officer_page_presence_rls/migration.sql

GRANT USAGE ON SCHEMA public TO clear_rls_presence_runtime;
GRANT SELECT ON public."TenantUser" TO clear_rls_presence_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public."OfficerPagePresence" TO clear_rls_presence_runtime;

DO $pilot$
DECLARE
  row_security_enabled BOOLEAN;
  row_security_forced BOOLEAN;
  runtime_is_superuser BOOLEAN;
  runtime_can_bypass BOOLEAN;
  runtime_owns_table BOOLEAN;
BEGIN
  SELECT c.relrowsecurity, c.relforcerowsecurity
  INTO row_security_enabled, row_security_forced
  FROM pg_class c
  WHERE c.oid = 'public."OfficerPagePresence"'::regclass;

  IF NOT row_security_enabled OR NOT row_security_forced THEN
    RAISE EXCEPTION 'OfficerPagePresence must have ENABLE and FORCE ROW LEVEL SECURITY';
  END IF;

  SELECT r.rolsuper, r.rolbypassrls,
    pg_get_userbyid(c.relowner) = r.rolname
  INTO runtime_is_superuser, runtime_can_bypass, runtime_owns_table
  FROM pg_roles r
  CROSS JOIN pg_class c
  WHERE r.rolname = 'clear_rls_presence_runtime'
    AND c.oid = 'public."OfficerPagePresence"'::regclass;

  IF runtime_is_superuser OR runtime_can_bypass OR runtime_owns_table THEN
    RAISE EXCEPTION 'Pilot runtime must be non-superuser, NOBYPASSRLS and not table owner';
  END IF;
END
$pilot$;

-- Tenant A: own rows visible; B rows cannot be read, mutated, or deleted.
BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
SELECT set_config('app.current_organization_id', 'tenant-a', true);
DO $pilot$
DECLARE visible_rows BIGINT; changed_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public."OfficerPagePresence";
  IF visible_rows <> 1 THEN RAISE EXCEPTION 'Tenant A expected one row, got %', visible_rows; END IF;

  UPDATE public."OfficerPagePresence" SET "pageKey" = 'forged' WHERE "organizationId" = 'tenant-b';
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 0 THEN RAISE EXCEPTION 'Tenant A updated Tenant B presence'; END IF;

  DELETE FROM public."OfficerPagePresence" WHERE "organizationId" = 'tenant-b';
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 0 THEN RAISE EXCEPTION 'Tenant A deleted Tenant B presence'; END IF;

  UPDATE public."OfficerPagePresence"
  SET "pageKey" = 'students-updated'
  WHERE "id" = '00000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  IF changed_rows <> 1 THEN RAISE EXCEPTION 'Tenant A could not update its own row'; END IF;

  BEGIN
    UPDATE public."OfficerPagePresence"
    SET "organizationId" = 'tenant-b'
    WHERE "id" = '00000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Tenant A unexpectedly moved its row to Tenant B';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public."OfficerPagePresence" ("id", "organizationId", "tenantUserId", "pageKey")
    VALUES ('00000000-0000-4000-8000-000000000006', 'tenant-a', 'user-b', 'foreign-user');
    RAISE EXCEPTION 'A presence row unexpectedly linked to a foreign-tenant user';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;

  INSERT INTO public."OfficerPagePresence" ("id", "organizationId", "tenantUserId", "pageKey")
  VALUES ('00000000-0000-4000-8000-000000000003', 'tenant-a', 'user-a', 'collections');

  BEGIN
    INSERT INTO public."OfficerPagePresence" ("id", "organizationId", "tenantUserId", "pageKey")
    VALUES ('00000000-0000-4000-8000-000000000004', 'tenant-b', 'user-b', 'forged');
    RAISE EXCEPTION 'Tenant A unexpectedly inserted a Tenant B row';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$pilot$;
COMMIT;

-- Tenant B must not see Tenant A rows created or updated above.
BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
SELECT set_config('app.current_organization_id', 'tenant-b', true);
DO $pilot$
DECLARE visible_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public."OfficerPagePresence";
  IF visible_rows <> 1 THEN RAISE EXCEPTION 'Tenant B expected one row, got %', visible_rows; END IF;
  IF EXISTS (
    SELECT 1 FROM public."OfficerPagePresence"
    WHERE "id" = '00000000-0000-4000-8000-000000000003'
  ) THEN RAISE EXCEPTION 'Tenant B saw Tenant A inserted row'; END IF;
END
$pilot$;
COMMIT;

-- Missing tenant context fails closed for reads and inserts.
BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
DO $pilot$
DECLARE visible_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public."OfficerPagePresence";
  IF visible_rows <> 0 THEN RAISE EXCEPTION 'Missing context exposed % rows', visible_rows; END IF;

  BEGIN
    INSERT INTO public."OfficerPagePresence" ("id", "organizationId", "tenantUserId", "pageKey")
    VALUES ('00000000-0000-4000-8000-000000000005', 'tenant-a', 'user-a', 'missing-context');
    RAISE EXCEPTION 'Missing context unexpectedly allowed an insert';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$pilot$;
COMMIT;

-- Context set in a transaction must not survive commit or rollback on the
-- same database connection, simulating pooled-connection reuse.
BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
SELECT set_config('app.current_organization_id', 'tenant-a', true);
DO $pilot$
BEGIN
  IF current_setting('app.current_organization_id', true) <> 'tenant-a' THEN
    RAISE EXCEPTION 'Tenant context was not established transaction-locally';
  END IF;
END
$pilot$;
COMMIT;

BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
DO $pilot$
DECLARE tenant_context TEXT; visible_rows BIGINT;
BEGIN
  tenant_context := current_setting('app.current_organization_id', true);
  IF COALESCE(tenant_context, '') <> '' THEN
    RAISE EXCEPTION 'Tenant context leaked after commit: %', tenant_context;
  END IF;
  SELECT COUNT(*) INTO visible_rows FROM public."OfficerPagePresence";
  IF visible_rows <> 0 THEN RAISE EXCEPTION 'Reused connection exposed % rows without context', visible_rows; END IF;
END
$pilot$;
COMMIT;

BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
SELECT set_config('app.current_organization_id', 'tenant-b', true);
ROLLBACK;

BEGIN;
SET LOCAL ROLE clear_rls_presence_runtime;
DO $pilot$
DECLARE tenant_context TEXT; visible_rows BIGINT;
BEGIN
  tenant_context := current_setting('app.current_organization_id', true);
  IF COALESCE(tenant_context, '') <> '' THEN
    RAISE EXCEPTION 'Tenant context leaked after rollback: %', tenant_context;
  END IF;
  SELECT COUNT(*) INTO visible_rows FROM public."OfficerPagePresence";
  IF visible_rows <> 0 THEN RAISE EXCEPTION 'Rollback reuse exposed % rows without context', visible_rows; END IF;
END
$pilot$;
COMMIT;

-- Control: a superuser can bypass RLS even when FORCE is enabled. This is why
-- the actual Production runtime role must be separately attested as NOBYPASSRLS.
DO $pilot$
DECLARE visible_rows BIGINT;
BEGIN
  SELECT COUNT(*) INTO visible_rows FROM public."OfficerPagePresence";
  IF visible_rows <> 3 THEN
    RAISE EXCEPTION 'Superuser control expected to see 3 rows despite FORCE RLS, got %', visible_rows;
  END IF;
END
$pilot$;

SELECT 'CLEAR OfficerPagePresence RLS application pilot passed' AS result;
