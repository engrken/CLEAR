// /app/department/[department]/(protected)/setup/actions.ts



"use server";
import { moneyCentavos } from "@/lib/money-precision";
import { manilaDateInput } from '@/lib/clear-timezone';

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTabAccess } from "@/lib/permissions";
import { financialTenantContextForOfficer, withFinancialContextTransaction } from "@/lib/financial-transaction";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { put, del } from "@vercel/blob";
import { getPeriodLedger, toCents, fromCents, parseRolloverMetadata, matchesRolloverSource } from "../realign/ledger";
import { PENALTY_FUND_NAME } from "@/lib/penalty-fund";
import { inspectFundUsage } from "./fund-policy";
import { configurationForYear, isValidPeriod } from "@/lib/academic-periods";

// =========================================================================
// HELPERS
// =========================================================================

function money(val: unknown, fieldName: string): number {
  const parsed = Number(val);

  if (!Number.isFinite(parsed)) {
    throw new Error(`${fieldName} must be a valid number.`);
  }

  if (parsed < 0) {
    throw new Error(`${fieldName} cannot be negative.`);
  }

  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

function normalizeDepartment(department: string): string {
  let clean: string;

  try {
    clean = decodeURIComponent(String(department || ""));
  } catch {
    throw new Error("Invalid department identifier.");
  }

  clean = clean.trim().toLowerCase();

  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(clean)) {
    throw new Error("Invalid department identifier.");
  }

  return clean;
}

async function requireSetupOrganization(department: string) {
  const cleanDepartment = normalizeDepartment(department);

  const user = await requireTabAccess("tab-setup", cleanDepartment);

  const organization = await prisma.organization.findUnique({
    where: { subdomain: cleanDepartment },
    select: {
      id: true,
      subdomain: true,
    },
  });

  if (!organization) {
    throw new Error("Department organization not found.");
  }

  const actor = user as unknown as {
    fullName?: string | null;
    name?: string | null;
    email?: string | null;
  };

  return {
    cleanDepartment,
    organization,
    officerIdentity: user,
    officerName: String(
      actor.fullName ||
        actor.name ||
        actor.email ||
        "System Administrator"
    ).trim(),
  };
}

// =========================================================================
// INITIAL FUNDS
// =========================================================================

/**
 * Update opening fund accounts INDIVIDUALLY, preserving IDs and every existing
 * financial record. Referenced funds are immutable; unreferenced funds can be
 * renamed, removed, or corrected with an audit reason when the term is active.
 * New funds during an active term must open at zero and be funded via Realignment.
 */
export async function saveInitialFunds(
  department: string,
  ay: string,
  term: string,
  funds: { id?: string; fundName: string; amount: number }[],
  adjustmentReason = "",
  savedFundSnapshot: { id: string; fundName: string; amount: number }[] = [],
) {
  const { cleanDepartment, organization, officerName, officerIdentity } = await requireSetupOrganization(department);
  const academicYear = String(ay || "").trim();
  const academicTerm = String(term || "").trim();
  const calendarRecord = await withFinancialContextTransaction(tx => tx.academicPeriodConfig.findMany({
    where: { organizationId: organization.id },
    select: { academicYear: true, mode: true, includeSummer: true },
  }), financialTenantContextForOfficer(organization.id, officerIdentity, "tab-setup"));
  const calendarMap = Object.fromEntries(calendarRecord.map(row => [row.academicYear, {
    mode: row.mode as "Semester" | "Trimester" | "FullYear", includeSummer: row.includeSummer,
  }]));
  if (!isValidPeriod(academicYear, academicTerm, configurationForYear(academicYear, calendarMap))) {
    throw new Error("Choose an accounting period enabled in System Setup.");
  }
  if (!Array.isArray(funds) || funds.length > 100) {
    throw new Error("Provide up to 100 valid fund pools.");
  }
  const explanation = String(adjustmentReason || "").trim();
  if (explanation.length > 500) throw new Error("Adjustment reason must not exceed 500 characters.");
  const names = new Set<string>();
  const ids = new Set<string>();
  const prepared = funds.map(row => {
    const rawName = String(row?.fundName || "").trim();
    const fundName = rawName.toLowerCase() === PENALTY_FUND_NAME.toLowerCase()
      ? PENALTY_FUND_NAME : rawName;
    if (!fundName || fundName.length > 150 || /[\r\n]/.test(fundName)) {
      throw new Error("Each fund pool needs a valid name (1–150 characters).");
    }
    const nkey = fundName.toLowerCase();
    if (names.has(nkey)) throw new Error(`Duplicate fund name: ${fundName}`);
    names.add(nkey);
    const id = typeof row.id === "string" && row.id.trim() ? row.id.trim() : undefined;
    if (id && ids.has(id)) throw new Error(`Duplicate fund identity for ${fundName}.`);
    if (id) ids.add(id);
    const amount = money(row.amount, fundName);
    if (fundName === PENALTY_FUND_NAME && amount !== 0) {
      throw new Error("Penalty Fund must have a zero opening allocation; penalty receipts fund it.");
    }
    return { id, fundName, amount };
  });
  if (!names.has(PENALTY_FUND_NAME.toLowerCase())) {
    prepared.push({ id: undefined, fundName: PENALTY_FUND_NAME, amount: 0 });
  }
  if (!prepared.length) throw new Error("At least the system Penalty Fund must exist.");
  // A valid saved revision can originate from a legacy numeric form or from a
  // Prisma.Decimal object returned by authenticated server test/callers.
  // Reject malformed or sub-cent values rather than treating Decimal as NaN.
  const isValidSnapshotMoney = (amount: unknown): boolean => {
    try {
      if (amount == null || (typeof amount !== "number" && typeof amount !== "string" &&
        (typeof amount !== "object" || typeof (amount as { toString?: unknown }).toString !== "function"))) {
        return false;
      }
      moneyCentavos(amount as number | string);
      return true;
    } catch { return false; }
  };
  if (!Array.isArray(savedFundSnapshot) || savedFundSnapshot.some(row =>
    !row || typeof row.id !== "string" || typeof row.fundName !== "string" ||
    !isValidSnapshotMoney(row.amount))) {
    throw new Error("Invalid fund-list revision. Refresh the Setup page.");
  }
  const known = new Map(savedFundSnapshot.map(row => [row.id, row]));

  const result = await withFinancialContextTransaction(async tx => {
    const where = { organizationId: organization.id, academicYear, term: academicTerm };
    const existing = await tx.fund.findMany({ where, orderBy: { fundName: "asc" } });
    const usage = await inspectFundUsage(tx, organization.id, existing);
    const periodKey = usage.periodKey(academicYear, academicTerm);
    if (usage.closedPeriods.has(periodKey)) {
      throw new Error("This term has an active carry-over and is closed. Reverse the rollover before modifying its fund structure.");
    }
    // Prevent a stale browser tab from deleting pools somebody else just added.
    if (existing.some(row => {
      const previous = known.get(row.id);
      return !previous || previous.fundName !== row.fundName ||
        moneyCentavos(previous.amount) !== moneyCentavos(row.initialAllocation);
    }) || savedFundSnapshot.length !== existing.length) {
      throw new Error("The fund list or an opening allocation changed since this page was loaded. Refresh Setup and try again.");
    }
    const activity = usage.periodsWithActivity.has(periodKey);
    const existingById = new Map(existing.map(row => [row.id,row]));
    const suppliedIds = new Set(prepared.flatMap(row => row.id ? [row.id] : []));
    for (const id of suppliedIds) {
      if (!existingById.has(id)) throw new Error("An existing fund was changed in another session. Refresh Setup.");
    }
    const changes: string[] = [];
    const orphanRestorations: string[] = [];
    let needsReason = false;

    // Validate ALL changes before issuing ANY write.
    for (const saved of existing) {
      const incoming = prepared.find(row => row.id === saved.id);
      const reason = usage.referenced.get(usage.refKey(academicYear,academicTerm,saved.fundName));
      const reserved = saved.fundName.toLowerCase() === PENALTY_FUND_NAME.toLowerCase();
      const changed = !incoming || incoming.fundName !== saved.fundName ||
        Math.round(incoming.amount * 100) !== moneyCentavos(saved.initialAllocation);
      if (!changed) continue;
      if (reserved || reason) {
        throw new Error(`${saved.fundName} is protected (${reserved ? "System Penalty Fund" : reason}). Its name, opening allocation, and record cannot be changed.`);
      }
      if (!incoming) {
        changes.push(`REMOVED ${saved.fundName} (opening ₱${Number(saved.initialAllocation).toFixed(2)})`);
      } else {
        changes.push(`EDITED ${saved.fundName} -> ${incoming.fundName}; opening ₱${Number(saved.initialAllocation).toFixed(2)} -> ₱${incoming.amount.toFixed(2)}`);
      }
      if (activity) needsReason = true;
    }
    for (const row of prepared.filter(row => !row.id)) {
      const linked = usage.referenced.get(usage.refKey(academicYear,academicTerm,row.fundName));
      if (linked) {
        // Restore only a missing Fund configuration for an EXISTING real
        // ledger account. The existing historical receipts already contribute
        // to its balance; no opening amount or retroactive reallocation is due.
        if (row.amount !== 0) {
          throw new Error(`Historical fund ${row.fundName} can only be restored with a ₱0.00 opening allocation.`);
        }
        if (explanation.length < 20) {
          throw new Error(`Restoring referenced fund ${row.fundName} requires an audit reason of at least 20 characters.`);
        }
        const historicReceiptCount = await tx.collection.count({ where: {
          ...where,
          fundAllocation: { equals: row.fundName, mode: "insensitive" },
        } });
        if (historicReceiptCount === 0) {
          throw new Error(`Referenced fund ${row.fundName} has no receipt history. Review its ledger and request a separate reconciliation.`);
        }
        orphanRestorations.push(row.fundName);
        changes.push(`RESTORED CONFIGURATION ${row.fundName} (opening ₱0.00; ${historicReceiptCount} existing receipt lines untouched)`);
        continue;
      }
      if (activity && row.amount !== 0) {
        throw new Error(`New fund ${row.fundName} must start at ₱0.00 during an active term. Use Realignment to transfer existing funds.`);
      }
      changes.push(`CREATED ${row.fundName} (opening ₱${row.amount.toFixed(2)})`);
    }
    if (activity && needsReason && explanation.length < 10) {
      throw new Error("An adjustment reason of at least 10 characters is required to change or remove an unused existing fund during an active term.");
    }
    const resultingNames = new Set(prepared.map(row => row.fundName.toLowerCase()));
    if (resultingNames.size !== prepared.length) throw new Error("Duplicate fund name.");
    if (!changes.length) return { created: 0, changed: 0, message: "No fund changes to save." };

    // Compare with the pre-adjustment ledger to reject NEW balance deficiencies,
    // while not blocking a harmless zero-opening pool because of older errors.
    const openingChanged = existing.some(saved => {
      const incoming = prepared.find(row => row.id === saved.id);
      return !incoming ? Number(saved.initialAllocation) !== 0 :
        Math.round(incoming.amount * 100) !== Math.round(Number(saved.initialAllocation) * 100);
    });
    const baselineLedger = (activity && openingChanged) || orphanRestorations.length > 0
      ? await getPeriodLedger(tx, organization.id, academicYear, academicTerm) : null;
    // Remove unused funds first to free up names, then update by immutable ID.
    for (const saved of existing) {
      if (!suppliedIds.has(saved.id)) {
        await tx.fund.delete({ where: { id: saved.id } });
      }
    }
    let created = 0;
    for (const row of prepared) {
      if (row.id) {
        const saved = existingById.get(row.id)!;
        if (saved.fundName !== row.fundName ||
            Math.round(Number(saved.initialAllocation) * 100) !== Math.round(row.amount * 100)) {
          await tx.fund.update({ where: { id: row.id }, data: { fundName: row.fundName, initialAllocation: row.amount } });
        }
      } else {
        await tx.fund.create({ data: { ...where, fundName: row.fundName, initialAllocation: row.amount, currentBalance: 0 } });
        created++;
      }
    }
    if (baselineLedger) {
      const ledger = await getPeriodLedger(tx, organization.id, academicYear, academicTerm);
      if (orphanRestorations.length > 0) {
        const before = new Map(baselineLedger.funds.map(f => [f.name, Math.round(f.balance * 100)]));
        const after = new Map(ledger.funds.map(f => [f.name, Math.round(f.balance * 100)]));
        // Restoring a referenced pool can also create the required system
        // Penalty Fund with a ZERO opening balance. That harmless new zero
        // bucket must not cause rejection; all PREEXISTING buckets and the
        // total must remain identical, and all newly introduced buckets
        // must have exactly zero balance.
        const existingBalanceChanged = [...before].some(
          ([name, amount]) => after.get(name) !== amount
        );
        const newNonzeroBalance = [...after].some(
          ([name, amount]) => !before.has(name) && amount !== 0
        );
        if (Math.round(baselineLedger.totalRemaining * 100) !== Math.round(ledger.totalRemaining * 100) ||
            existingBalanceChanged || newNonzeroBalance) {
          throw new Error("Restoring this fund configuration would change the existing financial ledger. No changes were saved.");
        }
      }
      const previousBalances = new Map(baselineLedger.funds.map(f => [f.name, Math.round(f.balance * 100)]));
      if (ledger.funds.some(f => {
        const now = Math.round(f.balance * 100);
        const before = previousBalances.get(f.name) ?? 0;
        return now < 0 && now < before;
      }) ||
      Math.round(ledger.totalRemaining * 100) < Math.round(ledger.cashierBalance * 100) &&
      Math.round(ledger.totalRemaining * 100) < Math.round(baselineLedger.totalRemaining * 100)) {
        throw new Error("This opening-allocation change would worsen a negative balance or cashier-custody shortfall. Use Realignment or reconcile the records first.");
      }
    }
    await tx.systemLog.create({ data: {
      organizationId: organization.id,
      user: officerName,
      action: "SETUP_FUNDS",
      details: `Fund-pool changes for ${academicTerm} (${academicYear}): ${changes.join("; ")}. Reason: ${explanation || "Initial configuration / zero-opening pool creation"}`,
    }});
    return { created, changed: changes.length, message: `${changes.length} fund-pool change(s) saved with audit history.` };
  }, financialTenantContextForOfficer(organization.id, officerIdentity, "tab-setup"), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeoutMs: 30000, maxWaitMs: 10000 });

  const root = `/department/${cleanDepartment}`;
  for (const route of ["", "/setup", "/setup/collections", "/summary", "/reports", "/advances", "/realign", "/liquidations", "/collections", "/cashier-remittance", "/collectibles"]) {
    revalidatePath(root + route);
  }
  return { success: true, ...result };
}

// =========================================================================
// ORGANIZATION BRANDING
// =========================================================================

export async function updateEntityLogo(formData: FormData) {
  const session = await auth();

  if (!session?.user) {
    throw new Error("401 Unauthorized.");
  }

  const organizationId = String(
    formData.get("organizationId") || ""
  ).trim();

  const logoFile = formData.get("logo");

  if (
    !organizationId ||
    !(logoFile instanceof File) ||
    logoFile.size === 0
  ) {
    return {
      success: false,
      message: "Organization ID and a new file are required.",
    };
  }

  // Resolve the organization and authorize the current user for its setup.
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      subdomain: true,
      logo: true,
    },
  });

  if (!org) {
    return {
      success: false,
      message: "Organization not found.",
    };
  }

  const {
    organization,
    cleanDepartment,
    officerIdentity,
  } = await requireSetupOrganization(org.subdomain);

  if (organization.id !== org.id) {
    throw new Error("Organization access validation failed.");
  }

  // Only allow common image formats.
  const allowedTypes: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
  };

  const extension = allowedTypes[logoFile.type];

  if (!extension) {
    return {
      success: false,
      message: "Upload a PNG, JPEG, or WebP image.",
    };
  }

  if (logoFile.size > 5 * 1024 * 1024) {
    return {
      success: false,
      message: "The logo must not exceed 5 MB.",
    };
  }

  try {
    const filename =
      `logos/${org.subdomain}_logo_${Date.now()}.${extension}`;

    const blob = await put(filename, logoFile, {
      access: "public",
      addRandomSuffix: false,
      contentType: logoFile.type,
    });

    await withFinancialContextTransaction(tx => tx.organization.update({
      where: { id: org.id },
      data: { logo: blob.url },
    }), financialTenantContextForOfficer(organization.id, officerIdentity, "tab-setup"));

    // Delete the previous image only after the database update succeeds.
    if (
      org.logo &&
      org.logo.includes("vercel-storage.com") &&
      org.logo !== blob.url
    ) {
      try {
        await del(org.logo);
      } catch (error) {
        console.warn(
          "Could not delete the previous organization logo.",
          error
        );
      }
    }

    revalidatePath("/dashboard/provisions");
    revalidatePath(`/department/${cleanDepartment}/setup`);
    revalidatePath(`/department/${cleanDepartment}`);

    return {
      success: true,
      message: "Logo updated successfully.",
    };
  } catch (error: unknown) {
    console.error("Organization logo update failed:", error);

    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Failed to update the organization logo.",
    };
  }
}

// =========================================================================
// PERSISTENT ROLLOVER REVERSAL
// =========================================================================

export async function reverseRollover(
  department: string,
  transferId: string,
  reason: string
) {
  const { cleanDepartment, organization, officerName, officerIdentity } = await requireSetupOrganization(department);
  const id = String(transferId || "").trim();
  const explanation = String(reason || "").trim();
  if (!id || explanation.length < 5 || explanation.length > 1000) {
    throw new Error("Choose a rollover and provide a reversal reason of 5–1,000 characters.");
  }

  const reversal = await withFinancialContextTransaction(async tx => {
    const first = await tx.fundTransfer.findFirst({
      where: { id, organizationId: organization.id },
    });
    if (!first || !/\sRollover$/i.test(String(first.sourceFund || ""))) {
      throw new Error("An authorized rollover record was not found.");
    }

    const firstMetadata = parseRolloverMetadata(first.reason);
    const groupId = firstMetadata?.groupId || first.id;
    if (firstMetadata?.groupId && first.id !== firstMetadata.groupId) {
      throw new Error("The rollover group reference is inconsistent. No records were changed.");
    }

    let transferRows = [first];
    if (firstMetadata?.groupId) {
      const candidates = await tx.fundTransfer.findMany({
        where: {
          organizationId: organization.id,
          sourceFund: { contains: "Rollover", mode: "insensitive" },
          academicYear: first.academicYear,
          term: first.term,
        },
        orderBy: [{ timestamp: "asc" }, { id: "asc" }],
      });
      transferRows = candidates.filter(candidate =>
        parseRolloverMetadata(candidate.reason)?.groupId === groupId
      );
      if (transferRows.length === 0 || !transferRows.some(row => row.id === groupId)) {
        throw new Error("The complete rollover group could not be found. No records were changed.");
      }
    }

    const closureRecord = await tx.academicPeriodTransition.findFirst({
      where: { organizationId: organization.id, transferId: groupId, status: "Closed" },
    });
    const deferred = Boolean(firstMetadata?.deferred || closureRecord?.feePolicy === "deferred");
    if ((closureRecord?.feePolicy === "deferred" && !firstMetadata?.deferred) ||
        (firstMetadata?.deferred && closureRecord?.feePolicy !== "deferred")) {
      throw new Error("The deferred close-out record and rollover metadata do not agree. No records were changed.");
    }
    if (deferred && (transferRows.length < 1 || transferRows.some(row => {
      const metadata = parseRolloverMetadata(row.reason);
      return !metadata || metadata.groupId !== groupId || metadata.deferred !== true ||
        metadata.sourceAY !== firstMetadata?.sourceAY || metadata.sourceTerm !== firstMetadata?.sourceTerm ||
        metadata.totalAmountCents !== firstMetadata?.totalAmountCents ||
        metadata.destinationBalanceBeforeCents === undefined ||
        metadata.fallbackFundName !== firstMetadata?.fallbackFundName ||
        JSON.stringify(metadata.fallbackSources ?? []) !== JSON.stringify(firstMetadata?.fallbackSources ?? []) ||
        JSON.stringify(metadata.sameNameMappings ?? []) !== JSON.stringify(firstMetadata?.sameNameMappings ?? []) ||
        metadata.fallbackDestinationBalanceBeforeCents !== firstMetadata?.fallbackDestinationBalanceBeforeCents;
    }))) {
      throw new Error("Deferred rollover metadata is incomplete or inconsistent. No records were changed.");
    }

    const groupTotalCents = transferRows.reduce((sum, row) => sum + toCents(row.amount), 0);
    if (!Number.isSafeInteger(groupTotalCents) ||
        (deferred ? groupTotalCents < 0 : groupTotalCents <= 0) ||
        (deferred && groupTotalCents !== firstMetadata?.totalAmountCents)) {
      throw new Error("The rollover group total is invalid. No records were changed.");
    }
    const isZeroDeferredMarker = deferred && groupTotalCents === 0 &&
      transferRows.length === 1 && firstMetadata?.totalAmountCents === 0 &&
      firstMetadata.splits.length === 0 && toCents(transferRows[0].amount) === 0;
    if (deferred && groupTotalCents === 0 && !isZeroDeferredMarker) {
      throw new Error("A zero-balance deferred close-out must use exactly one zero-value audit marker with no cash splits.");
    }
    if (closureRecord && (
      closureRecord.destinationAY !== first.academicYear ||
      closureRecord.destinationTerm !== first.term ||
      !matchesRolloverSource(first.sourceFund, closureRecord.sourceAY, closureRecord.sourceTerm) ||
      toCents(closureRecord.amount) !== groupTotalCents
    )) {
      throw new Error("The formal period closure does not reconcile to the rollover transfer group. No records were changed.");
    }
    if (deferred) {
      const allSourceSplits = transferRows.flatMap(row => parseRolloverMetadata(row.reason)!.splits);
      const uniqueSourceNames = new Set(allSourceSplits.map(split => split.name));
      const splitTotalCents = allSourceSplits.reduce((sum, split) => sum + split.cents, 0);
      const rowAmountsMatch = transferRows.every(row => {
        const metadata = parseRolloverMetadata(row.reason)!;
        return metadata.splits.reduce((sum, split) => sum + split.cents, 0) === toCents(row.amount);
      });
      if (uniqueSourceNames.size !== allSourceSplits.length ||
          !Number.isSafeInteger(splitTotalCents) || splitTotalCents !== groupTotalCents ||
          !rowAmountsMatch) {
        throw new Error("Rollover source-pool splits do not reconcile to the grouped transfer amounts.");
      }
    }
    if (transferRows.some(row =>
      row.academicYear !== first.academicYear || row.term !== first.term ||
      row.sourceFund !== first.sourceFund ||
      (toCents(row.amount) <= 0 && !(isZeroDeferredMarker && toCents(row.amount) === 0))
    )) {
      throw new Error("The rollover group contains mismatched destination periods or source references.");
    }

    const closure = closureRecord;
    if (deferred && !closure) {
      throw new Error("The deferred period closure record is missing. Contact an accounting administrator before reversal.");
    }
    if (closure) {
      const active = await tx.organization.findUnique({
        where: { id: organization.id }, select: { activeAy: true, activeTerm: true },
      });
      if (!active || active.activeAy !== closure.destinationAY || active.activeTerm !== closure.destinationTerm) {
        throw new Error("Destination is no longer the active period. Reverse subsequent transitions first.");
      }
    }

    const previousReversals = await tx.voidTransaction.findMany({
      where: {
        organizationId: organization.id,
        transactionType: "ROLLOVER_REVERSAL",
        referenceId: { in: transferRows.map(row => row.id) },
      },
      select: { referenceId: true },
    });
    if (previousReversals.length > 0) {
      throw new Error("This rollover or one of its pool transfers has already been reversed.");
    }

    if (deferred && closure) {
      const linkedArrearPayments = await tx.arrearPaymentLink.count({
        where: {
          organizationId: organization.id,
          originAY: closure.sourceAY,
          originTerm: closure.sourceTerm,
        },
      });
      if (linkedArrearPayments > 0) {
        throw new Error("This previous-term close-out already has historical-arrears receipts posted in the active term. Reverse those linked receipts through the approved audit process before reversing the rollover.");
      }
    }

    const destination = await getPeriodLedger(tx, organization.id, first.academicYear, first.term);
    if (destination.activeRollover) {
      throw new Error("The destination term has already been carried forward. Reverse its subsequent rollover first.");
    }

    if (deferred) {
      // A deferred reversal must not consume funds that existed before rollover.
      // Each destination pool must retain at least its original balance plus the
      // full inbound amount, net of subsequent expenses and realignments.
      for (const transfer of transferRows) {
        const metadata = parseRolloverMetadata(transfer.reason)!;
        const currentPool = destination.funds.find(f => f.name === transfer.destinationFund);
        const currentCents = toCents(currentPool?.balance ?? 0);
        const requiredCents = metadata.destinationBalanceBeforeCents! + toCents(transfer.amount);
        if (currentCents < requiredCents) {
          throw new Error(
            `Cannot reverse the rollover safely: ${transfer.destinationFund} now has ₱${fromCents(currentCents).toFixed(2)}, but at least ₱${fromCents(requiredCents).toFixed(2)} must remain to restore its pre-rollover balance.`
          );
        }
      }
      if (firstMetadata?.fallbackFundName) {
        const fallbackPool = destination.funds.find(f =>
          f.name.trim().toLowerCase() === firstMetadata.fallbackFundName!.trim().toLowerCase()
        );
        const currentFallbackCents = toCents(fallbackPool?.balance ?? 0);
        const fallbackBeforeCents = firstMetadata.fallbackDestinationBalanceBeforeCents ?? 0;
        if (currentFallbackCents < fallbackBeforeCents) {
          throw new Error(
            `Cannot reverse the close-out safely: fallback pool ${firstMetadata.fallbackFundName} has ₱${fromCents(currentFallbackCents).toFixed(2)}, below its pre-close balance of ₱${fromCents(fallbackBeforeCents).toFixed(2)}.`
          );
        }
      }
    } else {
      if (transferRows.length !== 1) {
        throw new Error("Only a grouped deferred close-out can contain multiple destination-pool transfers.");
      }
      const creditedPool = destination.funds.find(f => f.name === first.destinationFund);
      if (!creditedPool || toCents(creditedPool.balance) < toCents(first.amount)) {
        throw new Error("The destination fund no longer has enough available balance to reverse this rollover. Reconcile expenditures and realignments first.");
      }
    }

    if (firstMetadata?.copiedFeeIds?.length) {
      const [receipts, dues, penalties, advances, audits, remittances, cashier, enrollments] = await Promise.all([
        tx.collection.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.collectible.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.penalty.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.cashAdvance.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.audit.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.onlineRemittance.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.cashierRemittance.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
        tx.enrollment.count({ where: { organizationId: organization.id, academicYear: first.academicYear, term: first.term } }),
      ]);
      if ([receipts, dues, penalties, advances, audits, remittances, cashier, enrollments].some(n => n > 0)) {
        throw new Error("Cannot reverse a rollover that copied collection fees after destination-period activity has begun. Reconcile the destination period and fee schedule first.");
      }
      const saved = await tx.collectionSetup.findMany({ where: {
        organizationId: organization.id, academicYear: first.academicYear,
        term: first.term, id: { in: firstMetadata.copiedFeeIds },
      }});
      const snapshots = firstMetadata.copiedFeeSnapshot || [];
      if (saved.length !== firstMetadata.copiedFeeIds.length || snapshots.length !== saved.length ||
        saved.some(f => !snapshots.some(original => original.id === f.id &&
          original.category === f.category && original.name === f.name &&
          moneyCentavos(original.amount) === moneyCentavos(f.amount) && original.targetFund === f.targetFund &&
          original.isPackage === f.isPackage))) {
        throw new Error("Copied destination fees have been changed or removed. Reversal requires accounting reconciliation; no records were changed.");
      }
      await tx.collectionSetup.deleteMany({ where: {
        organizationId: organization.id, id: { in: firstMetadata.copiedFeeIds },
      }});
    }

    let firstReversalDate: Date | null = null;
    for (const transfer of transferRows) {
      const reversalRow = await tx.voidTransaction.create({
        data: {
          organizationId: organization.id,
          transactionType: "ROLLOVER_REVERSAL",
          referenceId: transfer.id,
          amount: transfer.amount,
          reason: explanation,
          voidedBy: officerName,
        },
      });
      firstReversalDate ??= reversalRow.date;
    }

    if (closure) {
      await tx.academicPeriodTransition.update({
        where: { id: closure.id },
        data: { status: "Reopened", reopenedAt: new Date() },
      });
      // A normal sequential rollover reopens its source as the active period.
      // A deferred close-out is historical: keep the current destination active.
      if (!deferred) {
        await tx.organization.update({
          where: { id: organization.id },
          data: { activeAy: closure.sourceAY, activeTerm: closure.sourceTerm },
        });
      }
    }

    await tx.systemLog.create({
      data: {
        organizationId: organization.id,
        user: officerName,
        action: "ROLLOVER_REVERSAL",
        details: `Reversed rollover group ${groupId}; ₱${fromCents(groupTotalCents).toFixed(2)} across ${transferRows.length} destination pool(s); source ${first.sourceFund}; destination ${first.term} (${first.academicYear}); active period ${deferred ? "preserved" : "reopened to source"}; reason: ${explanation}`,
      },
    });
    return {
      reversedBy: officerName,
      reversedAt: manilaDateInput(firstReversalDate || new Date()),
    };
  }, financialTenantContextForOfficer(organization.id, officerIdentity, "tab-setup"), {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    timeoutMs: 30000,
    maxWaitMs: 10000,
  });

  const root = `/department/${cleanDepartment}`;
  for (const route of ["", "/setup", "/setup/collections", "/collections", "/collectibles", "/summary", "/realign", "/reports", "/advances", "/liquidations"]) {
    revalidatePath(root + route);
  }
  return { success: true, message: "Rollover reversal recorded successfully.", ...reversal };
}