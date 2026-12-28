// Cross-tenant activity is read in the same verified Global Mobile tenant transaction.
import { handler, preflight } from '@/lib/mobile/http';
import { withGlobalMobileTenantContext } from '@/lib/mobile/global-tenant';
import { listLedger } from '@/lib/mobile/data';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  return withGlobalMobileTenantContext(req, slug, (org, transaction) =>
    listLedger(org, { limit: 100 }, transaction)
  );
});
export const OPTIONS = preflight;
