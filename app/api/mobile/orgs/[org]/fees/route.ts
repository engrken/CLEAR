// GET /api/mobile/orgs/:org/fees: fee items for the active term (public), grouped
// the way Ken's Collections form offers them (see listMobileFeeItems).

import { handler, preflight } from '@/lib/mobile/http';
import { ApiFailure } from '@/lib/mobile/http';
import { withPublicMobileOrganizationContextTransaction } from '@/lib/tenant-context';
import { listMobileFeeItems } from '@/lib/mobile/fee-items';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (_req, { params }: Ctx) => {
  const { org } = await params;
  const result = await withPublicMobileOrganizationContextTransaction(
    org,
    (organization, tx) => listMobileFeeItems(organization, tx)
  );
  if (!result) throw new ApiFailure(404, 'not_found', 'This department is not registered in CLEAR.');
  return result;
});

export const OPTIONS = preflight;
