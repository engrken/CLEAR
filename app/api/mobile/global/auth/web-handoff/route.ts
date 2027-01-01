import { ApiFailure, handler, preflight, readJson } from '@/lib/mobile/http';
import { requireGlobalMobileAdmin } from '@/lib/mobile/global-session';
import { GLOBAL_WEB_PATHS, issueWebHandoff, isWebHandoffEnabled, WEB_HANDOFF_REQUEST_BODY_LIMIT } from '@/lib/mobile/web-handoff-issue';

export const POST = handler(async (req) => {
  if (!isWebHandoffEnabled()) {
    throw new ApiFailure(503, 'unavailable', 'Secure browser sign-in is not yet enabled.');
  }
  const { identity, session } = await requireGlobalMobileAdmin(req);

  const body = await readJson<{ destination?: string }>(req, WEB_HANDOFF_REQUEST_BODY_LIMIT);
  const destination = body.destination ?? '/dashboard/provisions';
  if (typeof destination !== 'string' || !GLOBAL_WEB_PATHS.has(destination)) {
    throw new ApiFailure(400, 'invalid', 'Unrecognized Global Administrator destination.');
  }

  return issueWebHandoff({
    kind: 'GLOBAL',
    principal: {
      id: identity.id,
      email: identity.email,
      sessionVersion: identity.sessionVersion
    },
    sessionId: session.id,
    destination
  });
});
export const OPTIONS = preflight;
