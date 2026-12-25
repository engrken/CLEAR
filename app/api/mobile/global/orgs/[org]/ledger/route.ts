// Cross-tenant read-only financial activity uses the same web-derived ledger.
import { handler, preflight } from '@/lib/mobile/http';
import { requireGlobalMobileTenant } from '@/lib/mobile/global-tenant';
import { listLedger } from '@/lib/mobile/data';
import { withGlobalAdminOrganizationContextTransaction } from '@/lib/tenant-context';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  const { org, identity } = await requireGlobalMobileTenant(req, slug);
  return withGlobalAdminOrganizationContextTransaction(
    { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion },
    org.id,
    tx => listLedger(org, { limit: 100 }, tx)
  );
});
export const OPTIONS = preflight;
