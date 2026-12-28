// Global Super Admin roster inspection remains read-only and transaction-bound.
import { handler, preflight } from '@/lib/mobile/http';
import { withGlobalMobileTenantContext } from '@/lib/mobile/global-tenant';
import { listStudents } from '@/lib/mobile/data';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  const query = new URL(req.url).searchParams.get('q');
  return withGlobalMobileTenantContext(req, slug, (org, transaction) =>
    listStudents(org, query, false, false, transaction)
  );
});
export const OPTIONS = preflight;
