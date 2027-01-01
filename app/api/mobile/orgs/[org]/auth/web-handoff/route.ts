import { ApiFailure, handler, preflight, readJson } from '@/lib/mobile/http';
import { requireMobileOfficer } from '@/lib/mobile/session';
import {
  issueWebHandoff,
  isWebHandoffEnabled,
  OFFICER_WEB_PATHS,
  requiredTabForOfficerHandoffPath,
  WEB_HANDOFF_REQUEST_BODY_LIMIT
} from '@/lib/mobile/web-handoff-issue';

type Ctx = { params: Promise<{ org: string }> };
export const POST = handler(async (req, { params }: Ctx) => {
  const { org: slug } = await params;
  if (!isWebHandoffEnabled()) {
    throw new ApiFailure(503, 'unavailable', 'Secure browser sign-in is not yet enabled.');
  }

  const body = await readJson<{ webPath?: string }>(req, WEB_HANDOFF_REQUEST_BODY_LIMIT);
  const webPath = body.webPath ?? '';
  if (typeof webPath !== 'string' || (webPath !== '' && !OFFICER_WEB_PATHS.has(webPath))) {
    throw new ApiFailure(400, 'invalid', 'Unrecognized secure web module.');
  }

  const requiredTab = requiredTabForOfficerHandoffPath(webPath);
  if (!requiredTab) throw new ApiFailure(400, 'invalid', 'Unrecognized secure web permission.');

  const context = await requireMobileOfficer(req, slug, requiredTab);
  const destination = '/department/' + context.org.subdomain + webPath;
  return issueWebHandoff({
    kind: 'OFFICER',
    context,
    requiredTab,
    destination
  });
});
export const OPTIONS = preflight;
