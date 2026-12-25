"use server";

import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTabAccess } from "@/lib/permissions";
import { financialTenantContextForOfficer, withFinancialTransaction } from "@/lib/financial-transaction";
import { revalidatePath } from "next/cache";
import {
  embedRolloverMetadata,
  getNextPeriod,
  getPeriodLedger,
  sourceLabel,
  toCents,
  fromCents,
  type RolloverMetadata,
} from "./ledger";
import { followingAcademicYear, isValidPeriod, configurationForYear, type CalendarByYear } from "@/lib/academic-periods";
import {
  deferredGeneralFundPoolName,
  groupDeferredRolloverPools,
  resolveDeferredFundDestinations,
} from "@/lib/financial/deferred-rollover-mapping";
import { decodeStudentDue } from "../collectibles/due-link";
import { PENALTY_FUND_NAME } from "@/lib/penalty-fund";

type TransferRequest = {
  fromFund: string;
  toFund: string;
  amount: number;
  reason: string;
  ay: string;
  term: string;
};



function textValue(value: unknown): string {
  return String(value ?? "").trim();
}

async function authorize(department: string) {
  const cleanDepartment = textValue(department).toLowerCase();
  if (!cleanDepartment) throw new Error("Department is required.");
  const officer = await requireTabAccess("tab-transfer", cleanDepartment);
  const organization = await prisma.organization.findUnique({
    where: { subdomain: cleanDepartment },
    select: { id: true },
  });
  if (!organization) throw new Error("Department not found.");
  const actor = String((officer as any).fullName || officer.name || officer.email || "Authorized Officer");
  return { cleanDepartment, orgId: organization.id, actor, officer };
}

function revalidateModule(department: string) {
  const root = `/department/${department}`;
  for (const page of ["", "/realign", "/advances", "/liquidations", "/reports", "/summary", "/setup", "/setup/collections", "/collections", "/collectibles", "/cashier-remittance"]) {
    revalidatePath(`${root}${page}`);
  }
}

/** Retry only serialization conflicts, never authorization/balance failures. */
async function serializable<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  tenantContext: ReturnType<typeof financialTenantContextForOfficer>
): Promise<T> {
  return withFinancialTransaction(work, {
    maxAttempts: 3,
    timeoutMs: 20000,
    tenantContext
  });
}

export async function transferFunds(department: string, data: TransferRequest) {
  const { cleanDepartment, orgId, actor, officer } = await authorize(department);
  const fromFund = textValue(data.fromFund);
  const toFund = textValue(data.toFund);
  const reason = textValue(data.reason);
  const ay = textValue(data.ay);
  const term = textValue(data.term);
  const cents = toCents(data.amount);

  if (!fromFund || !toFund) throw new Error("Choose a source and destination fund.");
  if (fromFund === toFund) throw new Error("Source and destination funds must differ.");
  if (!ay || !term) throw new Error("Accounting period is missing.");
  if (cents <= 0) throw new Error("Transfer amount must be greater than ₱0.00.");
  if (Math.abs(Number(data.amount) * 100 - cents) > 0.000001) {
    throw new Error("Transfer amounts cannot contain fractions of a centavo.");
  }
  if (!reason) throw new Error("A transfer reason is required.");
  if (reason.length > 500) throw new Error("Please limit the reason to 500 characters.");

  const record = await serializable(async tx => {
    const ledger = await getPeriodLedger(tx, orgId, ay, term);
    if (ledger.activeRollover) {
      throw new Error("This term has already been carried over. Reverse the rollover in Setup before posting new fund realignments.");
    }
    const source = ledger.funds.find(f => f.name === fromFund);
    const destination = ledger.funds.find(f => f.name === toFund);
    if (!source || !destination) {
      throw new Error("One of the selected fund pools no longer exists. Refresh and try again.");
    }
    if (toCents(source.balance) < cents) {
      throw new Error(`Insufficient funds in ${fromFund}. Available: ₱${source.balance.toFixed(2)}.`);
    }
    const transfer = await tx.fundTransfer.create({
      data: {
        organizationId: orgId,
        academicYear: ay,
        term,
        sourceFund: fromFund,
        destinationFund: toFund,
        amount: fromCents(cents),
        reason,
        encodedBy: actor,
      },
    });
    await tx.systemLog.create({
      data: {
        organizationId: orgId,
        user: actor,
        action: "TRANSFER_FUNDS",
        details: `${ay} ${term}: ₱${fromCents(cents).toFixed(2)} moved from ${fromFund} to ${toFund}. Ref ${transfer.id}. Reason: ${reason}`,
      },
    });
    return { id: transfer?.id || "ZERO-BALANCE", amount: fromCents(cents) };
  }, financialTenantContextForOfficer(orgId, officer, "tab-transfer"));
  revalidateModule(cleanDepartment);
  return { success: true, ...record };
}

/**
 * Disabled legacy single-step rollover. New term activation and previous-term
 * close-out must happen as two explicit officer-controlled operations.
 */
export async function carryOverTermBalance(department: string) {
  await authorize(department);
  throw new Error(
    "Direct one-step term closure is disabled. Activate the next period while keeping this term open, then use Close Previous Period & Carry Into Active Term after report generation and reconciliation."
  );
}

type DeferredCarryRequest = {
  sourceAY: string;
  sourceTerm: string;
  destAY: string;
  destTerm: string;
  amount: number;
  mappings: { sourceFund: string; destinationFund: string }[];
  reason: string;
  reportPrepared: boolean;
};

/**
 * Close a previous period after its immediate successor has already become
 * active and started collecting. Unlike the sequential rollover above, this
 * action never changes Organization.activeAy/activeTerm and never copies or
 * overwrites destination fees or opening allocations.
 *
 * Each destination pool receives one ledger transfer. All rows share a
 * groupId, so the history/reversal UI treats them as one atomic close-out.
 */
/**
 * Preserve unpaid mandatory package-fee balances as student-linked historical
 * obligations when a semester is closed. Existing direct item receipts and
 * legacy package receipts are credited before the collectible is created.
 */
async function snapshotHistoricalPackageBalances(
  tx: Prisma.TransactionClient,
  organizationId: string,
  academicYear: string,
  term: string,
  actor: string,
): Promise<number> {
  const fees = await tx.collectionSetup.findMany({
    where: { organizationId, academicYear, term, isPackage: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  if (!fees.length) return 0;

  const enrollments = await tx.enrollment.findMany({
    where: {
      organizationId, academicYear, term,
      enrollmentStatus: { equals: "Enrolled", mode: "insensitive" },
    },
    select: { studentId: true },
  });
  const enrolledDbIds = [...new Set(enrollments.map(row => row.studentId))];
  if (!enrolledDbIds.length) return 0;
  if (enrolledDbIds.length > 10000) {
    throw new Error("This term has more than 10,000 enrolled students. Complete the controlled historical assessment batch before closing.");
  }

  const [students, existing] = await Promise.all([
    tx.student.findMany({
      where: { organizationId, id: { in: enrolledDbIds } },
      select: { id: true, studentId: true },
    }),
    tx.collectible.findMany({ where: { organizationId, academicYear, term } }),
  ]);
  if (students.length !== enrolledDbIds.length) {
    throw new Error("An enrolled student is missing from the tenant roster. Reconcile the roster before close-out.");
  }

  const receipts = await tx.collection.findMany({
    where: { organizationId, academicYear, term, studentId: { in: students.map(row => row.id) } },
    select: {
      studentId: true, category: true, itemDescription: true,
      amountPaid: true, status: true, paymentType: true,
    },
  });
  const existingKeys = new Set(existing.flatMap(row => {
    const marker = decodeStudentDue(row.status);
    return marker ? [
      `${marker.studentId.trim().toLowerCase()}|${row.category.trim().toLowerCase()}|${marker.itemDescription.trim().toLowerCase()}`,
    ] : [];
  }));
  const validReceipts = receipts.filter(row =>
    !/VOID|CANCEL/i.test(String(row.status || "")) &&
    !/VOID/i.test(String(row.paymentType || ""))
  );

  const categories = [...new Set(fees.map(fee => fee.category))];
  const newAssessments: Array<{
    organizationId: string; academicYear: string; term: string;
    category: string; headcount: number; balanceDue: number;
    status: string; encodedBy: string | null;
  }> = [];

  for (const student of students) {
    for (const category of categories) {
      const categoryFees = fees.filter(fee => fee.category === category);
      const normalizedNames = categoryFees.map(fee => fee.name.trim().toLowerCase());
      if (new Set(normalizedNames).size !== normalizedNames.length) {
        throw new Error(`Duplicate mandatory fee names in category ${category}. Resolve Fee Setup duplicates before closing.`);
      }
      const studentReceipts = validReceipts.filter(row =>
        row.studentId === student.id &&
        row.category.trim().toLowerCase() === category.trim().toLowerCase()
      );
      const paidFor = (description: string) => studentReceipts
        .filter(row => row.itemDescription.trim().toLowerCase() === description.trim().toLowerCase())
        .reduce((sum, row) => sum + toCents(row.amountPaid), 0);

      let legacyPackageCredit =
        paidFor("Departmental Fee Package (All Items)") +
        paidFor("Departmental Fee (Full Package)");

      for (const fee of categoryFees) {
        const rateCents = toCents(fee.amount);
        if (rateCents <= 0) {
          throw new Error(`Mandatory fee ${fee.name} must have a positive configured amount before close-out.`);
        }
        const alreadyPaid = paidFor(fee.name);
        const remaining = Math.max(0, rateCents - alreadyPaid);
        const legacyApplied = Math.min(legacyPackageCredit, remaining);
        legacyPackageCredit -= legacyApplied;
        const dueCents = remaining - legacyApplied;
        if (dueCents <= 0) continue;

        const key = `${student.studentId.trim().toLowerCase()}|${category.trim().toLowerCase()}|${fee.name.trim().toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        newAssessments.push({
          organizationId, academicYear, term, category,
          headcount: 1, balanceDue: dueCents / 100,
          status: `Outstanding|SID:${encodeURIComponent(student.studentId)}|ITEM:${encodeURIComponent(fee.name)}`,
          encodedBy: actor,
        });
        existingKeys.add(key);
      }
    }
  }

  if (!newAssessments.length) return 0;
  const created = await tx.collectible.createMany({ data: newAssessments });
  return created.count;
}

export async function carryOverPreviousPeriod(department: string, data: DeferredCarryRequest) {
  const { cleanDepartment, orgId, actor, officer } = await authorize(department);
  const sourceAY = textValue(data.sourceAY);
  const sourceTerm = textValue(data.sourceTerm);
  const destAY = textValue(data.destAY);
  const destTerm = textValue(data.destTerm);
  const reason = textValue(data.reason);

  if (!sourceAY || !sourceTerm || !destAY || !destTerm) {
    throw new Error("Source and destination accounting periods are required.");
  }
  if (sourceAY === destAY && sourceTerm === destTerm) {
    throw new Error("Source and destination periods must differ.");
  }
  if (!reason || reason.length > 500) {
    throw new Error("A carry-over justification of 1–500 characters is required.");
  }
  if (!Number.isFinite(Number(data.amount)) ||
      Math.abs(Number(data.amount) * 100 - Math.round(Number(data.amount) * 100)) > 0.000001) {
    throw new Error("The carry-over amount must use whole centavos.");
  }
  if (!Array.isArray(data.mappings)) {
    throw new Error("Source fund mappings must be provided as a list.");
  }
  if (data.mappings.length === 0 && Number(data.amount) > 0) {
    throw new Error("Map every positive source fund pool to its matching pool or the automatic General Fund fallback.");
  }
  if (data.reportPrepared !== true) {
    throw new Error("Generate and save the previous-period summary report from Reports before confirming the carry-over.");
  }

  const normalizedMappings = data.mappings.map(row => ({
    sourceFund: textValue(row?.sourceFund),
    destinationFund: textValue(row?.destinationFund),
  }));
  if (normalizedMappings.some(row => !row.sourceFund || !row.destinationFund)) {
    throw new Error("Every source and destination fund selection must be valid.");
  }

  const record = await serializable(async tx => {
    const upcomingAy = followingAcademicYear(sourceAY);
    const rows = await tx.academicPeriodConfig.findMany({
      where: { organizationId: orgId, academicYear: { in: [sourceAY, upcomingAy] } },
      select: { academicYear: true, mode: true, includeSummer: true },
    });
    const calendars: CalendarByYear = Object.fromEntries(rows.map(row => [row.academicYear, {
      mode: row.mode as "Semester" | "Trimester" | "FullYear", includeSummer: row.includeSummer,
    }]));
    if (!isValidPeriod(sourceAY, sourceTerm, configurationForYear(sourceAY, calendars))) {
      throw new Error("Invalid source term for this organization's academic calendar.");
    }
    const next = getNextPeriod(sourceAY, sourceTerm, calendars);
    if (destAY !== next.ay || destTerm !== next.term) {
      throw new Error("The destination must be the immediate next accounting period. Refresh the period selection.");
    }

    const orgState = await tx.organization.findUnique({
      where: { id: orgId }, select: { activeAy: true, activeTerm: true },
    });
    if (!orgState || orgState.activeAy !== destAY || orgState.activeTerm !== destTerm) {
      throw new Error("Deferred close-out is available only when the immediate next period is already the organization's active period.");
    }

    const existingClosure = await tx.academicPeriodTransition.findUnique({
      where: { organizationId_sourceAY_sourceTerm: { organizationId: orgId, sourceAY, sourceTerm } },
    });
    if (!existingClosure || !["Reopened", "OpenForCollections"].includes(existingClosure.status) ||
        existingClosure.destinationAY !== destAY || existingClosure.destinationTerm !== destTerm) {
      throw new Error("This term was not explicitly activated as an open previous collection period. Activate its immediate successor through the controlled workflow first.");
    }

    const [sourceLedger, destinationLedger, pendingSourceRemittances] = await Promise.all([
      getPeriodLedger(tx, orgId, sourceAY, sourceTerm),
      getPeriodLedger(tx, orgId, destAY, destTerm),
      tx.onlineRemittance.count({
        where: { organizationId: orgId, academicYear: sourceAY, term: sourceTerm,
          status: { contains: "Pending", mode: "insensitive" } },
      }),
    ]);

    if (sourceLedger.activeRollover) {
      throw new Error("The source period already has an active rollover. Reverse it before creating a deferred close-out.");
    }
    if (destinationLedger.activeRollover) {
      throw new Error("The active destination period has already been carried forward. Complete transitions in order.");
    }
    if (pendingSourceRemittances > 0) {
      throw new Error("Verify or reject pending online remittances in the source period before closing it.");
    }
    if (sourceLedger.unliquidated > 0) {
      throw new Error(`Resolve pending/unliquidated source-period cash advances (₱${sourceLedger.unliquidated.toFixed(2)}) before closing.`);
    }
    if (Math.abs(sourceLedger.cashierBalance) > 0.005) {
      throw new Error(`University Cashier still holds ₱${sourceLedger.cashierBalance.toFixed(2)} from the source period. Settle custody first.`);
    }
    if (sourceLedger.hasNegativeFunds) {
      const names = sourceLedger.negativeFunds.map(f => `${f.name} (₱${f.balance.toFixed(2)})`).join(", ");
      throw new Error(`Resolve negative source fund balances before closing: ${names}.`);
    }

    const sourceBalances = sourceLedger.funds
      .map(f => ({ name: f.name, cents: toCents(f.balance) }))
      .filter(f => f.cents > 0);
    const sourceTotalCents = sourceBalances.reduce((sum, f) => sum + f.cents, 0);
    if (!Number.isSafeInteger(sourceTotalCents) || sourceTotalCents < 0) {
      throw new Error("The source-period balance is invalid. Reconcile the period before closing.");
    }
    if (sourceLedger.funds.length === 0) {
      throw new Error("Configure at least one source-period fund pool before closing this term, even if its balance is zero.");
    }
    if (toCents(data.amount) !== sourceTotalCents) {
      throw new Error("The source-period balance changed after preview. Refresh and review the fund mapping again.");
    }

    const historicalPackageAssessments = await snapshotHistoricalPackageBalances(
      tx, orgId, sourceAY, sourceTerm, actor,
    );

    // Resolve destinations in the transaction, not from the browser's preview:
    // same-named destination pools retain their identity; unmatched source pools
    // share one automatically created, zero-opening General Fund for this source
    // period. Include zero-balance source names so historical arrears still have
    // a valid receiving pool after close-out.
    const configuredDestinationFunds = await tx.fund.findMany({
      where: { organizationId: orgId, academicYear: destAY, term: destTerm },
      select: { fundName: true, initialAllocation: true },
    });
    // Penalty Fund is a system-controlled designated pool. Preserve it as such
    // when the source period has it, even if the officer has not yet taken a
    // penalty payment in the succeeding term.
    if (sourceLedger.funds.some(fund => fund.name.trim().toLowerCase() === PENALTY_FUND_NAME.toLowerCase()) &&
        !configuredDestinationFunds.some(fund => fund.fundName.trim().toLowerCase() === PENALTY_FUND_NAME.toLowerCase())) {
      const penaltyFund = await tx.fund.create({
        data: { organizationId: orgId, academicYear: destAY, term: destTerm,
          fundName: PENALTY_FUND_NAME, initialAllocation: 0, currentBalance: 0 },
        select: { fundName: true, initialAllocation: true },
      });
      configuredDestinationFunds.push(penaltyFund);
    }
    const fallbackName = deferredGeneralFundPoolName(sourceTerm, sourceAY);
    const destinationPlan = resolveDeferredFundDestinations(
      sourceLedger.funds.map(fund => fund.name),
      sourceBalances,
      configuredDestinationFunds.map(fund => fund.fundName),
      fallbackName,
    );
    let fallbackPoolCreated = false;
    if (destinationPlan.fallbackRequired &&
        !configuredDestinationFunds.some(fund => fund.fundName.trim().toLowerCase() === destinationPlan.fallbackFundName.toLowerCase())) {
      const createdFallback = await tx.fund.create({
        data: {
          organizationId: orgId,
          academicYear: destAY,
          term: destTerm,
          fundName: destinationPlan.fallbackFundName,
          initialAllocation: 0,
          currentBalance: 0,
        },
        select: { fundName: true, initialAllocation: true },
      });
      configuredDestinationFunds.push(createdFallback);
      fallbackPoolCreated = true;
    }

    const submittedBySource = new Map<string, string>();
    for (const mapping of normalizedMappings) {
      const key = mapping.sourceFund.toLowerCase();
      if (submittedBySource.has(key)) {
        throw new Error(`Source pool ${mapping.sourceFund} was mapped more than once.`);
      }
      submittedBySource.set(key, mapping.destinationFund);
    }
    if (submittedBySource.size !== destinationPlan.mappings.length ||
        destinationPlan.mappings.some(mapping =>
          submittedBySource.get(mapping.sourceFund.toLowerCase()) !== mapping.destinationFund
        )) {
      throw new Error("The submitted close-out mapping is stale or inconsistent with the active-term fund setup. Refresh and review the automatic General Fund fallback.");
    }

    const mappingPlan = sourceTotalCents > 0
      ? groupDeferredRolloverPools(sourceBalances, destinationPlan.mappings)
      : { totalCents: 0, destinations: [] as { destinationFund: string; amountCents: number; splits: { name: string; cents: number }[] }[] };
    if (mappingPlan.totalCents !== sourceTotalCents) {
      throw new Error("The mapped allocation total does not equal the verified source balance.");
    }
    const destinationNames = mappingPlan.destinations.map(group => group.destinationFund);
    const configuredNames = new Set(configuredDestinationFunds.map(f => f.fundName));
    if (destinationNames.some(name => !configuredNames.has(name))) {
      throw new Error("A resolved destination pool is not configured for the active period. No rollover was posted.");
    }

    const groupId = randomUUID();
    const total = mappingPlan.totalCents;
    const destinationBalanceByName = new Map(destinationLedger.funds.map(f => [f.name, toCents(f.balance)]));
    const sameNameMappings = sourceLedger.funds.flatMap(source => {
      const destination = configuredDestinationFunds.find(fund =>
        fund.fundName.trim().toLowerCase() === source.name.trim().toLowerCase()
      );
      return destination ? [{ sourceFund: source.name, destinationFund: destination.fundName }] : [];
    }).sort((left, right) => left.sourceFund.localeCompare(right.sourceFund));
    let transferRows = mappingPlan.destinations;
    // A reconciled zero-balance term still needs a formal close-out marker so
    // its unpaid student obligations move into historical arrears and the
    // period is visibly closed. The zero-value marker changes no cash balance.
    if (transferRows.length === 0) {
      const firstSource = sourceLedger.funds[0].name;
      const markerDestination = destinationPlan.fallbackRequired
        ? destinationPlan.fallbackFundName
        : configuredDestinationFunds.find(fund =>
            fund.fundName.trim().toLowerCase() === firstSource.trim().toLowerCase()
          )?.fundName;
      if (!markerDestination || !configuredDestinationFunds.some(fund => fund.fundName === markerDestination)) {
        throw new Error("A zero-value close-out marker requires an existing matching destination or the automatic previous-term General Fund.");
      }
      transferRows = [{ destinationFund: markerDestination, amountCents: 0, splits: [] }];
    }
    for (let index = 0; index < transferRows.length; index++) {
      const group = transferRows[index];
      const destinationFund = group.destinationFund;
      const metadata: RolloverMetadata = {
        version: 2, sourceAY, sourceTerm, splits: group.splits,
        groupId, deferred: true, totalAmountCents: total,
        destinationBalanceBeforeCents: destinationBalanceByName.get(destinationFund) ?? 0,
        sameNameMappings,
        ...(destinationPlan.fallbackRequired ? {
          fallbackFundName: destinationPlan.fallbackFundName,
          fallbackSources: [...destinationPlan.fallbackSources].sort((a, b) => a.localeCompare(b)),
          fallbackDestinationBalanceBeforeCents: destinationBalanceByName.get(destinationPlan.fallbackFundName) ?? 0,
        } : {}),
      };
      await tx.fundTransfer.create({
        data: {
          ...(index === 0 ? { id: groupId } : {}),
          organizationId: orgId,
          academicYear: destAY,
          term: destTerm,
          sourceFund: sourceLabel(sourceAY, sourceTerm),
          destinationFund,
          amount: fromCents(group.amountCents),
          reason: embedRolloverMetadata(reason, metadata),
          encodedBy: actor,
        },
      });
    }

    const closureFields = {
      destinationAY: destAY, destinationTerm: destTerm,
      amount: fromCents(total), transferId: groupId,
      feePolicy: "deferred", copiedFeesJson: "[]",
      reason, closedBy: actor, closedAt: new Date(),
      status: "Closed", reopenedAt: null,
    };
    if (existingClosure) {
      await tx.academicPeriodTransition.update({
        where: { id: existingClosure.id }, data: closureFields,
      });
    } else {
      await tx.academicPeriodTransition.create({
        data: { organizationId: orgId, sourceAY, sourceTerm, ...closureFields },
      });
    }

    const allocationSummary = transferRows.map(group =>
      `${group.destinationFund} ₱${fromCents(group.amountCents).toFixed(2)} ← ${group.splits.map(split => split.name).join(", ")}`
    ).join("; ");
    const fallbackSummary = destinationPlan.fallbackRequired
      ? `Unmatched source pools (${destinationPlan.fallbackSources.join(", ")}) use ${destinationPlan.fallbackFundName}; pool ${fallbackPoolCreated ? "was automatically created with ₱0.00 opening allocation" : "already existed and was preserved"}.`
      : "All source funds had matching destination pools; no fallback pool was needed.";
    await tx.systemLog.create({
      data: {
        organizationId: orgId, user: actor, action: "DEFERRED_PERIOD_CLOSE",
        details: `Group ${groupId}: ₱${fromCents(total).toFixed(2)} carried from ${sourceTerm} (${sourceAY}) into already-active ${destTerm} (${destAY}). Destination pool mapping: ${allocationSummary}. ${fallbackSummary} ${historicalPackageAssessments} unpaid mandatory package fee balance(s) were preserved as student-linked historical obligations. Manual source-period summary report was confirmed generated through Reports before close-out. Existing destination activity and fee setup were preserved. Reason: ${reason}`,
      },
    });

    return {
      id: groupId, amount: fromCents(total),
      destinationAY: destAY, destinationTerm: destTerm,
      mappedPools: transferRows.length,
      fallbackFundName: destinationPlan.fallbackRequired ? destinationPlan.fallbackFundName : null,
      fallbackPoolCreated,
      fallbackSourceCount: destinationPlan.fallbackSources.length,
    };
  }, financialTenantContextForOfficer(orgId, officer, "tab-transfer"));
  revalidateModule(cleanDepartment);
  return { success: true, ...record };
}


type ActivateNextPeriodRequest = { sourceAY: string; sourceTerm: string; reason: string };

/**
 * Activate the immediate next academic period for new collections without
 * closing the current period. The source remains open for ordinary receipts;
 * no funds or student balances are moved by this operation.
 */
export async function activateNextPeriodForCollections(
  department: string,
  data: ActivateNextPeriodRequest,
) {
  const { cleanDepartment, orgId, actor, officer } = await authorize(department);
  const sourceAY = textValue(data.sourceAY);
  const sourceTerm = textValue(data.sourceTerm);
  const reason = textValue(data.reason);
  if (!sourceAY || !sourceTerm) throw new Error("Select the currently active source period.");
  if (!reason || reason.length > 500) throw new Error("An activation reason of 1–500 characters is required.");

  const activatedPeriod = await serializable(async tx => {
    const upcomingAY = followingAcademicYear(sourceAY);
    const rows = await tx.academicPeriodConfig.findMany({
      where: { organizationId: orgId, academicYear: { in: [sourceAY, upcomingAY] } },
      select: { academicYear: true, mode: true, includeSummer: true },
    });
    const calendars: CalendarByYear = Object.fromEntries(rows.map(row => [row.academicYear, {
      mode: row.mode as "Semester" | "Trimester" | "FullYear", includeSummer: row.includeSummer,
    }]));
    if (!isValidPeriod(sourceAY, sourceTerm, configurationForYear(sourceAY, calendars))) {
      throw new Error("The selected source term is not enabled in the organization's academic calendar.");
    }
    const next = getNextPeriod(sourceAY, sourceTerm, calendars);
    const orgState = await tx.organization.findUnique({
      where: { id: orgId }, select: { activeAy: true, activeTerm: true },
    });
    if (!orgState || orgState.activeAy !== sourceAY || orgState.activeTerm !== sourceTerm) {
      throw new Error("Only the currently active term can activate its immediate successor.");
    }
    const unresolvedPrevious = await tx.academicPeriodTransition.findFirst({
      where: { organizationId: orgId,
        status: { in: ["OpenForCollections", "Reopened"] },
        destinationAY: sourceAY, destinationTerm: sourceTerm },
      select: { sourceAY: true, sourceTerm: true },
    });
    if (unresolvedPrevious) {
      throw new Error(
        `Close the still-open previous period ${unresolvedPrevious.sourceTerm} (${unresolvedPrevious.sourceAY}) before activating another term.`
      );
    }
    const sourceLedger = await getPeriodLedger(tx, orgId, sourceAY, sourceTerm);
    if (sourceLedger.activeRollover) throw new Error("The current term is already closed by a carry-over.");
    const sourceTransition = await tx.academicPeriodTransition.findUnique({
      where: { organizationId_sourceAY_sourceTerm: { organizationId: orgId, sourceAY, sourceTerm } },
    });
    if (sourceTransition?.status === "Closed") {
      throw new Error("The source period is already closed. Reverse its carry-over before changing the active period.");
    }
    const destinationLedger = await getPeriodLedger(tx, orgId, next.ay, next.term);
    if (destinationLedger.activeRollover || toCents(destinationLedger.totalRemaining) !== 0) {
      throw new Error("The next term must have zero opening fund balances and no prior rollover before it can be activated.");
    }
    const [fundRows, feeRows, collections, penalties, collectibles, advances, audits, cashier, remittances, transfers, closure] = await Promise.all([
      tx.fund.findMany({ where: { organizationId: orgId, academicYear: next.ay, term: next.term },
        select: { fundName: true, initialAllocation: true } }),
      tx.collectionSetup.findMany({ where: { organizationId: orgId, academicYear: next.ay, term: next.term },
        select: { targetFund: true } }),
      tx.collection.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.penalty.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.collectible.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.cashAdvance.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.audit.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.cashierRemittance.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.onlineRemittance.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.fundTransfer.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      tx.academicPeriodTransition.findFirst({ where: { organizationId: orgId, sourceAY: next.ay, sourceTerm: next.term, status: "Closed" }, select: { id: true } }),
    ]);
    if (closure) throw new Error("The next term has a previous close-out. An authorized reversal is required before activation.");
    if (fundRows.length === 0 || feeRows.length === 0) {
      throw new Error("Prepare the next term's zero-opening fund pools and fee schedule in System Setup before activating collections.");
    }
    const destinationFundNames = new Set(fundRows.map(row => row.fundName.trim().toLowerCase()));
    if (fundRows.some(row => toCents(row.initialAllocation) !== 0) ||
        feeRows.some(row => !destinationFundNames.has(row.targetFund.trim().toLowerCase()))) {
      throw new Error("All next-term fund pools must have zero opening allocations, and every fee must target a configured next-term fund.");
    }
    if (destinationLedger.hasNegativeFunds ||
        [collections, penalties, collectibles, advances, audits, cashier, remittances, transfers].some(count => count > 0)) {
      throw new Error("The next term already contains financial transactions, remittances, or an invalid opening balance. Reconcile it before activation; no period was changed.");
    }
    const openPeriodFields = {
      destinationAY: next.ay, destinationTerm: next.term,
      amount: 0, transferId: null, feePolicy: "manual", copiedFeesJson: "[]",
      reason: `Activated next term while keeping this period open. ${reason}`,
      closedBy: actor, closedAt: new Date(), status: "OpenForCollections", reopenedAt: null,
    };
    if (sourceTransition) {
      await tx.academicPeriodTransition.update({
        where: { id: sourceTransition.id }, data: openPeriodFields,
      });
    } else {
      await tx.academicPeriodTransition.create({
        data: { organizationId: orgId, sourceAY, sourceTerm, ...openPeriodFields },
      });
    }
    const changed = await tx.organization.updateMany({
      where: { id: orgId, activeAy: sourceAY, activeTerm: sourceTerm },
      data: { activeAy: next.ay, activeTerm: next.term },
    });
    if (changed.count !== 1) throw new Error("The active period changed concurrently. Activation was rolled back.");
    await tx.systemLog.create({ data: {
      organizationId: orgId, user: actor, action: "ACTIVATE_NEXT_PERIOD_FOR_COLLECTIONS",
      details: `Activated ${next.term} (${next.ay}) while ${sourceTerm} (${sourceAY}) remains open for regular collections. No previous-period balance was carried over. Reason: ${reason}`,
    } });
    return next;
  }, financialTenantContextForOfficer(orgId, officer, "tab-transfer"));
  revalidateModule(cleanDepartment);
  return { success: true, academicYear: activatedPeriod.ay, term: activatedPeriod.term };
}
