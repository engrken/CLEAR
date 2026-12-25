import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hasTabAccess } from "@/lib/roles";
import { isSuperAdminEmail } from "@/lib/super-admin";
import {
  TENANT_CONTEXT_SETTING_NAMES,
  withTransactionLocalTenantContext
} from "@/lib/tenant-context-core";

export type FinancialTenantAuthority =
  | { kind: "tenant-user"; tenantUserId: string; requiredTab?: string }
  | { kind: "global-admin"; globalAdminId: string; email: string; sessionVersion: number }
  | { kind: "public" };

export type FinancialTenantContext = {
  organizationId: string;
  authority: FinancialTenantAuthority;
};

/**
 * Build a transaction authority only from a server-side permission guard or
 * the already authenticated mobile officer guard. Never pass request fields.
 */
/** Build a membership-only authority for self-service tenant actions that do not require a module tab. */
export function financialTenantContextForMember(
  organizationId: string,
  member: { id?: string | null },
): FinancialTenantContext {
  const tenantUserId = String(member.id || "").trim();
  if (!tenantUserId) throw new Error("An authenticated organization member is required.");
  return {
    organizationId,
    authority: { kind: "tenant-user", tenantUserId },
  };
}

export function financialTenantContextForOfficer(
  organizationId: string,
  officer: {
    id?: string | null;
    email?: string | null;
    isSuper?: boolean;
    globalAdminId?: string | null;
    globalAdminVersion?: number | null;
  },
  requiredTab: string
): FinancialTenantContext {
  if (officer.isSuper) {
    return {
      organizationId,
      authority: {
        kind: "global-admin",
        globalAdminId: String(officer.globalAdminId || ""),
        email: String(officer.email || ""),
        sessionVersion: Number(officer.globalAdminVersion ?? 0)
      }
    };
  }
  if (!officer.id) throw new Error("A verified tenant officer is required for this financial operation.");
  return {
    organizationId,
    authority: { kind: "tenant-user", tenantUserId: officer.id, requiredTab }
  };
}

async function revalidateFinancialAuthority(
  tx: Prisma.TransactionClient,
  context: FinancialTenantContext
): Promise<void> {
  const organization = await tx.organization.findUnique({
    where: { id: context.organizationId },
    select: { id: true, status: true }
  });
  if (!organization) throw new Error("Financial tenant was not found.");

  const authority = context.authority;
  if (authority.kind === "public") {
    if (String(organization.status || "").toLowerCase() !== "active") {
      throw new Error("This department is not currently accepting financial submissions.");
    }
    return;
  }

  if (authority.kind === "tenant-user") {
    if (String(organization.status || "").toLowerCase() !== "active") {
      throw new Error("This department is currently inactive.");
    }
    const officer = await tx.tenantUser.findFirst({
      where: {
        id: authority.tenantUserId,
        organizationId: context.organizationId,
        status: "Active"
      },
      select: { id: true, role: true, allowedTabs: true }
    });
    if (!officer || (authority.requiredTab && !hasTabAccess(officer.role, officer.allowedTabs, authority.requiredTab))) {
      throw new Error("Tenant officer permission changed; sign in again before retrying this tenant operation.");
    }
    return;
  }

  const email = authority.email.trim().toLowerCase();
  if (!email || !authority.globalAdminId ||
      !Number.isSafeInteger(authority.sessionVersion)) {
    throw new Error("Global administrator session is invalid.");
  }
  if (authority.globalAdminId === "bootstrap") {
    if (authority.sessionVersion !== 1 || !isSuperAdminEmail(email)) {
      throw new Error("Global administrator session is invalid.");
    }
    return;
  }

  const admin = await tx.globalSuperAdmin.findUnique({
    where: { id: authority.globalAdminId },
    select: { email: true, status: true, sessionVersion: true }
  });
  if (!admin || admin.email.trim().toLowerCase() !== email ||
      admin.status !== "Active" || admin.sessionVersion !== authority.sessionVersion) {
    throw new Error("Global administrator session is invalid or has been revoked.");
  }
}

/**
 * Every Serializable retry starts a fresh transaction, installs and verifies
 * app.current_organization_id as its first SQL operation, and revalidates the
 * authority inside that same transaction before any financial query.
 *
 * Callbacks must contain database work only: do not send emails, write blobs,
 * or call external APIs inside a retried transaction. Enqueue notifications
 * transactionally and dispatch them after commit.
 */
export async function withFinancialTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options: {
    maxAttempts?: number;
    timeoutMs?: number;
    tenantContext: FinancialTenantContext;
  },
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const timeout = options.timeoutMs ?? 20_000;
  const tenantContext = options.tenantContext;
  if (!tenantContext || !tenantContext.organizationId?.trim()) {
    throw new Error("A verified organization context is required for financial transactions.");
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    throw new Error("Invalid transaction retry limit.");
  }
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 60_000) {
    throw new Error("Invalid transaction timeout.");
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await prisma.$transaction(async tx =>
        withTransactionLocalTenantContext<Prisma.TransactionClient, T>(
          async callback => callback(tx),
          tenantContext.organizationId,
          TENANT_CONTEXT_SETTING_NAMES.organization,
          async contextualTx => {
            await revalidateFinancialAuthority(contextualTx, tenantContext);
            return work(contextualTx);
          }
        ),
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout,
        }
      );
    } catch (error: unknown) {
      if ((error as { code?: string })?.code !== "P2034" || attempt === maxAttempts) {
        throw error;
      }
    }
  }
  throw new Error("Financial transaction retry limit reached.");
}


/**
 * Context-bearing transaction for tenant-scoped database work that already
 * has its own transaction semantics. Unlike withFinancialTransaction(), this
 * helper does not impose Serializable isolation or retry; callers preserve
 * their existing isolation/locking policy and keep external side effects
 * outside the callback.
 */
export function withFinancialContextTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  tenantContext: FinancialTenantContext,
  options: {
    timeoutMs?: number;
    maxWaitMs?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  } = {},
): Promise<T> {
  if (!tenantContext || !tenantContext.organizationId?.trim()) {
    throw new Error("A verified organization context is required for this transaction.");
  }
  const timeout = options.timeoutMs ?? 30_000;
  const maxWait = options.maxWaitMs ?? 10_000;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 90_000) {
    throw new Error("Invalid transaction timeout.");
  }
  if (!Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error("Invalid transaction max-wait.");
  }
  return prisma.$transaction(async tx =>
    withTransactionLocalTenantContext<Prisma.TransactionClient, T>(
      async callback => callback(tx),
      tenantContext.organizationId,
      TENANT_CONTEXT_SETTING_NAMES.organization,
      async contextualTx => {
        await revalidateFinancialAuthority(contextualTx, tenantContext);
        return work(contextualTx);
      }
    ),
    {
      timeout,
      maxWait,
      ...(options.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
    }
  );
}

/**
 * Read-only counterpart to withFinancialContextTransaction. It installs and
 * verifies the same organization context and revalidates the current authority,
 * but PostgreSQL rejects every write for the lifetime of this RepeatableRead
 * transaction. Use for dashboards, assistant snapshots and other read-only
 * multi-query projections.
 */
export function withFinancialReadOnlyContextTransaction<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  tenantContext: FinancialTenantContext,
  options: { timeoutMs?: number; maxWaitMs?: number } = {},
): Promise<T> {
  if (!tenantContext || !tenantContext.organizationId?.trim()) {
    throw new Error("A verified organization context is required for this read-only transaction.");
  }
  const timeout = options.timeoutMs ?? 20_000;
  const maxWait = options.maxWaitMs ?? 5_000;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 60_000) {
    throw new Error("Invalid read-only transaction timeout.");
  }
  if (!Number.isInteger(maxWait) || maxWait < 1_000 || maxWait > 30_000) {
    throw new Error("Invalid read-only transaction max-wait.");
  }

  return prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return withTransactionLocalTenantContext<Prisma.TransactionClient, T>(
      async callback => callback(tx),
      tenantContext.organizationId,
      TENANT_CONTEXT_SETTING_NAMES.organization,
      async contextualTx => {
        await revalidateFinancialAuthority(contextualTx, tenantContext);
        return work(contextualTx);
      }
    );
  }, {
    timeout,
    maxWait,
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}


/** Validate peso amounts without allowing sub-cent rounding or unsafe integers. */
export function positiveMoneyCents(value: unknown, label = "Amount"): number {
  if (typeof value !== "number" && typeof value !== "string") {
    throw new Error(`${label} must be numeric.`);
  }
  if (typeof value === "string" && !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.trim())) {
    throw new Error(`${label} must have at most two decimal places.`);
  }
  const amount = Number(value);
  const cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(cents) ||
      Math.abs(amount * 100 - cents) > 0.000001) {
    throw new Error(`${label} must be a positive, valid two-decimal amount.`);
  }
  return cents;
}
