// Global superadmins can inspect any tenant roster; mutations are not exposed.
import { handler, preflight } from '@/lib/mobile/http';
import { requireGlobalMobileTenant } from '@/lib/mobile/global-tenant';
import { listStudents } from '@/lib/mobile/data';
import { withGlobalAdminOrganizationContextTransaction } from '@/lib/tenant-context';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  const { org, identity } = await requireGlobalMobileTenant(req, slug);
  const principal = { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion };
  return withGlobalAdminOrganizationContextTransaction(
    principal,
    org.id,
    tx => listStudents(org, new URL(req.url).searchParams.get('q'), false, false, tx)
  );
});
export const OPTIONS = preflight;
