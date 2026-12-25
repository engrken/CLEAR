-- First application-table RLS pilot for CLEAR.
-- The owning/migration role applies this migration. The Vercel runtime role
-- must be non-superuser and NOBYPASSRLS for the policy to provide isolation.
BEGIN;

ALTER TABLE public."OfficerPagePresence" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "OfficerPagePresence_organization_scope"
ON public."OfficerPagePresence"
USING (
  "organizationId" =
  NULLIF(current_setting('app.current_organization_id', true), '')
)
WITH CHECK (
  "organizationId" =
  NULLIF(current_setting('app.current_organization_id', true), '')
);

ALTER TABLE public."OfficerPagePresence" FORCE ROW LEVEL SECURITY;

COMMIT;
