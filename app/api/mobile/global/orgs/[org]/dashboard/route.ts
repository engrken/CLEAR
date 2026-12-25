// The web's global-admin tenant bypass, narrowed to a read-only mobile summary.
import { handler, preflight } from '@/lib/mobile/http';
import { requireGlobalMobileTenant } from '@/lib/mobile/global-tenant';
import { dashboardSummary } from '@/lib/mobile/data';
import { toOrganization } from '@/lib/mobile/serialize';
import { withGlobalAdminOrganizationContextTransaction } from '@/lib/tenant-context';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  const { org, identity } = await requireGlobalMobileTenant(req, slug);
  const dashboard = await withGlobalAdminOrganizationContextTransaction(
    { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion },
    org.id,
    tx => dashboardSummary(org, tx)
  );
  return {
    organization: { ...toOrganization(org), status: org.status },
    dashboard,
  };
});
export const OPTIONS = preflight;
