import 'server-only';
import { consumeWebHandoffTicket } from '@/lib/mobile/web-handoff-store';
import { isWebHandoffEnabled } from '@/lib/mobile/web-handoff-issue';

/**
 * The storage/context layer consumes the exact ticket and revalidates the
 * officer or Global Super Admin source session in the matching transaction.
 * The returned identity is a post-commit snapshot for NextAuth sign-in only.
 */
export async function redeemWebHandoff(ticket: string) {
  if (!isWebHandoffEnabled()) return null;
  const secret = process.env.MOBILE_WEB_HANDOFF_SECRET;
  if (!secret || secret.length < 32) return null;
  return consumeWebHandoffTicket(ticket, secret);
}
