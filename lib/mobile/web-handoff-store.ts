import 'server-only';
import { prisma } from '@/lib/prisma';
import { hashWebHandoffTicket } from '@/lib/mobile/web-handoff-ticket.mjs';

export type WebHandoffBootstrapRecord = {
  id: string;
  ticketHash: string;
  principalType: string;
  principalId: string;
  organizationId: string | null;
  mobileSessionId: string;
  destination: string;
  expiresAt: Date;
};

/**
 * Credential bootstrap only. The ticket hash selects the candidate handoff
 * row and its branch identifiers; it does not consume the ticket or authorize
 * either principal. The matching row, its source session and its principal
 * must be re-read and revalidated in their separate tenant/global transaction.
 */
export async function findWebHandoffTicketBootstrap(
  ticket: string,
  signingKey: string
): Promise<WebHandoffBootstrapRecord | null> {
  const ticketHash = hashWebHandoffTicket(ticket, signingKey);
  return prisma.mobileWebHandoff.findUnique({
    where: { ticketHash },
    select: {
      id: true,
      ticketHash: true,
      principalType: true,
      principalId: true,
      organizationId: true,
      mobileSessionId: true,
      destination: true,
      expiresAt: true
    }
  });
}

/**
 * A Global Super Admin transaction needs the signed-in identity's email and
 * session generation before it can validate the control-plane principal.
 * This root read is bootstrap-only and must be repeated inside the global
 * transaction before consuming any ticket.
 */
export async function findGlobalHandoffSessionBootstrap(sessionId: string) {
  return prisma.globalMobileSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      adminEmail: true,
      globalAdminId: true,
      globalAdminVersion: true,
      revokedAt: true,
      expiresAt: true
    }
  });
}
