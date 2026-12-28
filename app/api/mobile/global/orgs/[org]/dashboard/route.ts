// Global Mobile dashboard read; admin/session and organization context stay transaction-bound.
import { handler, preflight } from '@/lib/mobile/http';
import { withGlobalMobileTenantContext } from '@/lib/mobile/global-tenant';
import { dashboardSummary } from '@/lib/mobile/data';
import { toOrganization } from '@/lib/mobile/serialize';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  return withGlobalMobileTenantContext(req, slug, async (org, transaction) => {
    const dashboard = await dashboardSummary(org, transaction);
    return {
      organization: { ...toOrganization(org), status: org.status },
      dashboard,
    };
  });
});
export const OPTIONS = preflight;
