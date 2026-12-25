import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Runs one tenant unit of work with PostgreSQL transaction-local context.
 *
 * The organization ID must come from server-side authentication/membership
 * validation (or a separately verified Global Admin tenant selection), never
 * from a client-supplied organization claim. Pass this callback's tx client to
 * every query in the unit of work; do not open nested transactions or fall
 * back to the global Prisma singleton.
 */
export async function withTenantTransaction<T>(
  organizationId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const id = typeof organizationId === "string" ? organizationId.trim() : "";
  if (!id || id.length > 128 || /[\u0000-\u001f\u007f]/.test(id)) {
    throw new Error("A validated organization ID is required for tenant database work.");
  }

  return prisma.$transaction(async (tx) => {
    // This must remain the first statement in this transaction. The true
    // argument makes the setting local to this transaction on pooled clients.
    await tx.$queryRaw(
      Prisma.sql`SELECT set_config('app.current_organization_id', ${id}, true)`,
    );
    return work(tx);
  });
}
