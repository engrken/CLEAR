// Read-only pending proofs; Global Mobile cannot verify, invalidate or post receipts.
import { handler, preflight } from '@/lib/mobile/http';
import { withGlobalMobileTenantContext } from '@/lib/mobile/global-tenant';
import { remittanceEntry } from '@/lib/mobile/data';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  return withGlobalMobileTenantContext(req, slug, async (org, transaction) => {
    const proofs = await transaction.onlineRemittance.findMany({
      where: {
        organizationId: org.id,
        academicYear: org.activeAy,
        term: org.activeTerm,
        status: 'Pending Verification',
      },
      orderBy: { timestamp: 'desc' },
      take: 100,
    });
    return proofs.map(remittanceEntry);
  });
});
export const OPTIONS = preflight;
