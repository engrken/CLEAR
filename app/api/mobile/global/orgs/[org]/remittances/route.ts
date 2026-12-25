// Read-only pending proofs; global administrator cannot verify, invalidate or post receipts.
import { handler, preflight } from '@/lib/mobile/http';
import { requireGlobalMobileTenant } from '@/lib/mobile/global-tenant';
import { withGlobalAdminOrganizationContextTransaction } from '@/lib/tenant-context';
import { remittanceEntry } from '@/lib/mobile/data';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const { org: slug } = await params;
  const { org, identity } = await requireGlobalMobileTenant(req, slug);
  const proofs = await withGlobalAdminOrganizationContextTransaction(
    { id: identity.id, email: identity.email, sessionVersion: identity.sessionVersion },
    org.id,
    tx => tx.onlineRemittance.findMany({
    where: {
      organizationId: org.id,
      academicYear: org.activeAy,
      term: org.activeTerm,
      status: 'Pending Verification',
    },
    orderBy: { timestamp: 'desc' },
    take: 100,
  })
  );
  return proofs.map(remittanceEntry);
});
export const OPTIONS = preflight;
