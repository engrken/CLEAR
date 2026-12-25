// GET /api/mobile/orgs/:org: one department's public profile and active term,
// plus periodClosed when that term was closed (carried forward) on the web.

import { handler, preflight } from '@/lib/mobile/http';
import { ApiFailure } from '@/lib/mobile/http';
import { isPeriodClosed } from '@/lib/mobile/data';
import { withPublicMobileOrganizationContextTransaction } from '@/lib/tenant-context';
import { toOrganization } from '@/lib/mobile/serialize';

type Ctx = { params: Promise<{ org: string }> };

export const GET = handler(async (_req, { params }: Ctx) => {
  const { org } = await params;
  const result = await withPublicMobileOrganizationContextTransaction(org, async (found, tx) => ({
    ...toOrganization(found),
    periodClosed: await isPeriodClosed(found.id, found.activeAy, found.activeTerm, tx),
  }));
  if (!result) throw new ApiFailure(404, 'not_found', 'This department is not registered in CLEAR.');
  return result;
});

export const OPTIONS = preflight;
