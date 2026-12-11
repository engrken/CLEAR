"use server";

import { randomUUID } from "node:crypto";
import { moneyNumber } from "@/lib/money-precision";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTabAccess } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import {
  CARRIED_GENERAL_FUND,
  embedRolloverMetadata,
  getNextPeriod,
  getPeriodLedger,
  sourceLabel,
  toCents,
  fromCents,
  type RolloverMetadata,
} from "./ledger";
import { followingAcademicYear, isValidPeriod, configurationForYear, type CalendarByYear } from "@/lib/academic-periods";
import { groupDeferredRolloverPools } from "@/lib/financial/deferred-rollover-mapping";
import { decodeStudentDue } from "../collectibles/due-link";

type TransferRequest = {
  fromFund: string;
  toFund: string;
  amount: number;
  reason: string;
  ay: string;
  term: string;
};

type CarryRequest = {
  sourceAY: string;
  sourceTerm: string;
  destAY?: string;
  destTerm?: string;
  amount?: number; // backwards-compatible: actual amount is ALWAYS calculated on server
  reason: string;
  feePolicy?: "retain" | "manual";
  expectedSourceFeeCount?: number;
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
  return { cleanDepartment, orgId: organization.id, actor };
}

function revalidateModule(department: string) {
  const root = `/department/${department}`;
  for (const page of ["", "/realign", "/advances", "/liquidations", "/reports", "/summary", "/setup", "/setup/collections", "/collections", "/collectibles", "/cashier-remittance"]) {
    revalidatePath(`${root}${page}`);
  }
}

/** Retry only serialization conflicts, never authorization/balance failures. */
async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000,
        maxWait: 10000,
      });
    } catch (error: any) {
      if (error?.code === "P2034" && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error("Unable to complete transaction. Please retry.");
}

export async function transferFunds(department: string, data: TransferRequest) {
  const { cleanDepartment, orgId, actor } = await authorize(department);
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
  });

  revalidateModule(cleanDepartment);
  return { success: true, ...record };
}

/**
 * Moves the ENTIRE verified available source-term balance to the next period.
 * The DB retains ONE destination-period rollover transfer. Its reason contains
 * an allocation snapshot, so the source period is debited without ghost funds.
 * setup/reverseRollover works as before: a ROLLOVER_REVERSAL void on the
 * transfer ID removes BOTH the outbound and inbound effect.
 */
export async function carryOverTermBalance(department: string, data: CarryRequest) {
  await authorize(department);
  throw new Error(
    "Direct one-step term closure is disabled. Activate the next period while keeping this term open, then use Close Previous Period & Carry Into Active Term after reconciliation."
  );
  /* Legacy implementation retained below for audit/history; unreachable from current workflows. */
  const { cleanDepartment, orgId, actor } = await authorize(department);
  const sourceAY = textValue(data.sourceAY);
  const sourceTerm = textValue(data.sourceTerm);
  const reason = textValue(data.reason);
  if (!sourceAY || !sourceTerm) throw new Error("Select a source accounting period.");
  if (!reason) throw new Error("A carry-over justification is required.");
  if (reason.length > 500) throw new Error("Please limit the reason to 500 characters.");

  if (data.feePolicy !== "manual" && data.feePolicy !== "retain") {
    throw new Error("Choose whether next-period fees will be retained or configured manually.");
  }
  const record = await serializable(async tx => {
    // All calendar and finance decisions are computed from the same transaction snapshot.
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
    if (data.destAY && textValue(data.destAY) !== next.ay) throw new Error("Carry-over destination period has changed. Refresh and preview again.");
    if (data.destTerm && textValue(data.destTerm) !== next.term) throw new Error("Carry-over destination period has changed. Refresh and preview again.");
    const orgState = await tx.organization.findUnique({ where: { id: orgId },
      select: { activeAy: true, activeTerm: true } });
    if (!orgState || orgState.activeAy !== sourceAY || orgState.activeTerm !== sourceTerm) {
      throw new Error("Only the organization's currently active period can be closed. Change periods through the controlled transition workflow.");
    }
    const existingClosure = await tx.academicPeriodTransition.findUnique({
      where: { organizationId_sourceAY_sourceTerm: { organizationId: orgId, sourceAY, sourceTerm } },
    });
    if (existingClosure && existingClosure.status !== "Reopened") {
      throw new Error("This source period already has an active closure. An authorized reversal is required before repeating a transition.");
    }
    const ledger = await getPeriodLedger(tx, orgId, sourceAY, sourceTerm);
    const destinationLedger = await getPeriodLedger(tx, orgId, next.ay, next.term);
    if (destinationLedger.activeRollover || toCents(destinationLedger.totalRemaining) !== 0) {
      throw new Error("The destination period already contains an opening balance or closed rollover. Reconcile its funds before activating it.");
    }
    const [pendingRemittances, destinationCollections, destinationPenalties,
      destinationDues, destinationAdvances, destinationAudits, destinationCashier] = await Promise.all([
        tx.onlineRemittance.count({ where: { organizationId: orgId, academicYear: sourceAY,
          term: sourceTerm, status: { contains: "Pending", mode: "insensitive" } } }),
        tx.collection.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
        tx.penalty.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
        tx.collectible.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
        tx.cashAdvance.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
        tx.audit.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
        tx.cashierRemittance.count({ where: { organizationId: orgId, academicYear: next.ay, term: next.term } }),
      ]);
    if (pendingRemittances) throw new Error("Verify or reject pending student remittances before closing the term.");
    if ([destinationCollections,destinationPenalties,destinationDues,destinationAdvances,
      destinationAudits,destinationCashier].some(n => n > 0)) {
      throw new Error("The destination period already has transactions. An accounting administrator must reconcile it before opening a new period.");
    }
    if (ledger.activeRollover) {
      const prev = ledger.activeRollover;
      throw new Error(`This source term was already carried over to ${prev.destinationTerm} (${prev.destinationAY}). Reverse that rollover from Setup before trying again.`);
    }
    if (ledger.unliquidated > 0) {
      throw new Error(`Resolve pending/unliquidated cash advances (₱${ledger.unliquidated.toFixed(2)}) before closing the term.`);
    }
    if (Math.abs(ledger.cashierBalance) > 0.005) {
      throw new Error(`University Cashier still holds ₱${ledger.cashierBalance.toFixed(2)} from this term. Settle safekeeping custody before carry-over.`);
    }
    if (ledger.hasNegativeFunds) {
      const names = ledger.negativeFunds.map(f => `${f.name} (₱${f.balance.toFixed(2)})`).join(", ");
      throw new Error(`Resolve negative fund balances before closing this term: ${names}. You can realign available funds first.`);
    }
    const splits = ledger.funds
      .map(f => ({ name: f.name, cents: toCents(f.balance) }))
      .filter(f => f.cents > 0);
    const total = splits.reduce((sum, split) => sum + split.cents, 0);
    if (!Number.isSafeInteger(total) || total < 0) {
      throw new Error("Closing requires a nonnegative available balance.");
    }
    if (data.amount !== undefined && toCents(data.amount) !== total) {
      throw new Error("Available balance changed. Refresh and preview the carry-over again.");
    }
    // Use the existing next-term General Fund; create a zero-opening account
    // only when missing. Do NOT make a second "Carried Over" pool.
    await tx.fund.upsert({
      where: { organizationId_academicYear_term_fundName: {
        organizationId: orgId, academicYear: next.ay, term: next.term,
        fundName: CARRIED_GENERAL_FUND,
      } },
      create: { organizationId: orgId, academicYear: next.ay, term: next.term,
        fundName: CARRIED_GENERAL_FUND, initialAllocation: 0, currentBalance: 0 },
      update: {},
    });
    const existingDestinationFees = await tx.collectionSetup.count({
      where: { organizationId: orgId, academicYear: next.ay, term: next.term },
    });
    let copiedFeeCount = 0;
    const copiedFeeSnapshot: NonNullable<RolloverMetadata["copiedFeeSnapshot"]> = [];
    if (data.feePolicy === "retain") {
      if (existingDestinationFees !== 0) {
        throw new Error("Destination period already has configured fees. Do not overwrite them; select manual setup instead, or clear unused fees with authorization before rollover.");
      }
      const sourceFees = await tx.collectionSetup.findMany({
        where: { organizationId: orgId, academicYear: sourceAY, term: sourceTerm },
      });
      if (data.expectedSourceFeeCount !== sourceFees.length) {
        throw new Error("Source fee setup changed after preview. Refresh the page and retry.");
      }
      if (sourceFees.length === 0) throw new Error("No source-period fee items exist to retain. Select manual fee setup.");
      // Each newly carried fee must point to a real zero-opening fund pool.
      for (const fundName of new Set(sourceFees.map(f => f.targetFund))) {
        await tx.fund.upsert({
          where: { organizationId_academicYear_term_fundName: {
            organizationId: orgId, academicYear: next.ay, term: next.term, fundName,
          } },
          create: { organizationId: orgId, academicYear: next.ay, term: next.term,
            fundName, initialAllocation: 0, currentBalance: 0 },
          update: {},
        });
      }
      for (const sourceFee of sourceFees) {
        const copied = await tx.collectionSetup.create({ data: {
          organizationId: orgId, academicYear: next.ay, term: next.term,
          category: sourceFee.category, name: sourceFee.name, amount: sourceFee.amount,
          targetFund: sourceFee.targetFund, isPackage: sourceFee.isPackage,
        }});
        copiedFeeSnapshot.push({ id: copied.id, category: copied.category, name: copied.name,
          amount: moneyNumber(copied.amount), targetFund: copied.targetFund, isPackage: copied.isPackage });
      }
      copiedFeeCount = sourceFees.length;
    }
    const metadata: RolloverMetadata = { version: 2, sourceAY, sourceTerm, splits,
      copiedFeeIds: copiedFeeSnapshot.map(row => row.id), copiedFeeSnapshot };
    const transfer = total > 0 ? await tx.fundTransfer.create({
      data: {
        organizationId: orgId,
        academicYear: next.ay,
        term: next.term,
        sourceFund: sourceLabel(sourceAY, sourceTerm),
        destinationFund: CARRIED_GENERAL_FUND,
        amount: fromCents(total),
        reason: embedRolloverMetadata(reason, metadata),
        encodedBy: actor,
      },
    }) : null;
    const closureFields = { destinationAY: next.ay, destinationTerm: next.term,
      amount: fromCents(total), transferId: transfer?.id || null,
      feePolicy: data.feePolicy!, copiedFeesJson: JSON.stringify(copiedFeeSnapshot),
      reason, closedBy: actor, closedAt: new Date(), status: "Closed", reopenedAt: null };
    if (existingClosure) {
      await tx.academicPeriodTransition.update({ where: { id: existingClosure.id },
        data: closureFields });
    } else {
      await tx.academicPeriodTransition.create({ data: {
        organizationId: orgId, sourceAY, sourceTerm, ...closureFields,
      } });
    }
    // Atomically activate the new accounting period. All financial writers
    // must then use the new period, while the source is immutable.
    const activated = await tx.organization.updateMany({
      where: { id: orgId, activeAy: sourceAY, activeTerm: sourceTerm },
      data: { activeAy: next.ay, activeTerm: next.term },
    });
    if (activated.count !== 1) throw new Error("Active period changed concurrently. Closure was rolled back.");
    await tx.systemLog.create({
      data: {
        organizationId: orgId,
        user: actor,
        action: "CLOSE_AND_OPEN_PERIOD",
        details: `Ref ${transfer?.id || "ZERO-BALANCE"}: ₱${fromCents(total).toFixed(2)} carried from ${sourceTerm} (${sourceAY}) to ${next.term} (${next.ay}), General Fund. Fee policy: ${data.feePolicy}; ${copiedFeeCount} fee items copied. Sources: ${splits.map(f => `${f.name} ₱${fromCents(f.cents).toFixed(2)}`).join("; ")}. Reason: ${reason}`,
      },
    });
    return { id: transfer?.id || "ZERO-BALANCE", amount: fromCents(total), destinationAY: next.ay, destinationTerm: next.term, feePolicy: data.feePolicy, copiedFeeCount };
  });

  revalidateModule(cleanDepartment);
  return { success: true, ...record };
}


/**
 * Materialize unpaid mandatory fee-package balances as student-linked historical
 * collectibles at close-out. This preserves balances even after the old fee
 * period is no longer the current term; later arrears receipts remain linked
 * to these exact collectible IDs.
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
    where: { organizationId, academicYear, term,
      enrollmentStatus: { equals: "Enrolled", mode: "insensitive" } },
    select: { studentId: true },
  });
  const enrolledStudentDbIds = [...new Set(enrollments.map(row => row.studentId))];
  if (!enrolledStudentDbIds.length) return 0;
  if (enrolledStudentDbIds.length > 10000) {
    throw new Error("This term has more than 10,000 enrolled students. Use the controlled historical assessment batch process before closing.");
  }
  const [students, existing] = await Promise.all([
    tx.student.findMany({ where: { organizationId, id: { in: enrolledStudentDbIds } },
      select: { id: true, studentId: true } }),
    tx.collectible.findMany({ where: { organizationId, academicYear, term } }),
  ]);
  if (students.length !== enrolledStudentDbIds.length) {
    throw new Error("An enrolled student record is missing from the tenant roster. Reconcile the roster before close-out.");
  }
  const [receipts] = await Promise.all([
    tx.collection.findMany({
      where: { organizationId, academicYear, term, studentId: { in: students.map(student => student.id) } },
      select: { studentId: true, category: true, itemDescription: true, amountPaid: true, status: true, paymentType: true },
    }),
  ]);
  const existingKeys = new Set(existing.flatMap(row => {
    const marker = decodeStudentDue(row.status);
    return marker ? [`${marker.studentId.trim().toLowerCase()}|${row.category.trim().toLowerCase()}|${marker.itemDescription.trim().toLowerCase()}`] : [];
  }));
  const validReceipts = receipts.filter(row =>
    !/VOID|CANCEL/i.test(String(row.status || "")) &&
    !/VOID/i.test(String(row.paymentType || ""))
  );
  const newAssessments: { organizationId: string; academicYear: string; term: string;
    category: string; headcount: number; balanceDue: number; status: string; encodedBy: string | null }[] = [];
  const categories = [...new Set(fees.map(fee => fee.category))];
  for (const student of students) {
    const studentId = student.studentId;
    for (const category of categories) {
      const categoryFees = fees.filter(fee => fee.category === category);
      const nameKeys = categoryFees.map(fee => fee.name.trim().toLowerCase());
      if (new Set(nameKeys).size !== nameKeys.length) {
        throw new Error(`Duplicate mandatory fee names in category ${category}. Reconcile Fee Setup before closing the term.`);
      }
      const studentReceipts = validReceipts.filter(row =>
        row.studentId === student.id && row.category.trim().toLowerCase() === category.trim().toLowerCase()
      );
      const paidFor = (description: string) => studentReceipts
        .filter(row => row.itemDescription.trim().toLowerCase() === description.trim().toLowerCase())
        .reduce((sum, row) => sum + toCents(row.amountPaid), 0);
      // Legacy package-level receipts are applied to mandatory package items in
      // name order, matching the current cashier's legacy package allocation.
      let legacyPackageCredit = paidFor("Departmental Fee Package (All Items)") + paidFor("Departmental Fee (Full Package)");
      for (const fee of categoryFees) {
        const rateCents = toCents(fee.amount);
        if (rateCents <= 0) throw new Error(`Mandatory fee ${fee.name} must have a positive configured amount before close-out.`);
        const directPaid = paidFor(fee.name);
        const available = Math.max(0, rateCents - directPaid);
        const legacyApplied = Math.min(legacyPackageCredit, available);
        legacyPackageCredit -= legacyApplied;
        const dueCents = available - legacyApplied;
        if (dueCents <= 0) continue;
        const key = `${studentId.trim().toLowerCase()}|${category.trim().toLowerCase()}|${fee.name.trim().toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        newAssessments.push({
          organizationId, academicYear, term, category, headcount: 1,
          balanceDue: dueCents / 100,
          status: `Outstanding|SID:${encodeURIComponent(studentId)}|ITEM:${encodeURIComponent(fee.name)}`,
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
export async function carryOverPreviousPeriod(department: string, data: DeferredCarryRequest) {
  const { cleanDepartment, orgId, actor } = await authorize(department);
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
  if (!Array.isArray(data.mappings) || data.mappings.length === 0) {
    throw new Error("Map every positive source fund pool to an existing destination pool.");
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
    if (existingClosure && !["Reopened", "OpenForCollections"].includes(existingClosure.status)) {
      throw new Error("This source period already has an active closure. Reverse that close-out before repeating it.");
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
    if (!Number.isSafeInteger(sourceTotalCents) || sourceTotalCents <= 0) {
      throw new Error("There is no positive available source-period balance to carry forward. Reconcile the period before closing.");
    }
    if (toCents(data.amount) !== sourceTotalCents) {
      throw new Error("The source-period balance changed after preview. Refresh and review the fund mapping again.");
    }

    const mappingPlan = groupDeferredRolloverPools(sourceBalances, normalizedMappings);
    if (mappingPlan.totalCents !== sourceTotalCents) {
      throw new Error("The mapped allocation total does not equal the verified source balance.");
    }
    const historicalPackageAssessments = await snapshotHistoricalPackageBalances(
      tx, orgId, sourceAY, sourceTerm, actor,
    );

    const destinationNames = mappingPlan.destinations.map(group => group.destinationFund);
    const configuredDestinationFunds = await tx.fund.findMany({
      where: { organizationId: orgId, academicYear: destAY, term: destTerm },
      select: { fundName: true },
    });
    const configuredNames = new Set(configuredDestinationFunds.map(f => f.fundName));
    if (destinationNames.some(name => !configuredNames.has(name))) {
      throw new Error("A selected destination pool is not configured for the active period. Configure its zero-opening pool first; no rollover was posted.");
    }
    const configuredByFoldedName = new Map(configuredDestinationFunds.map(f => [f.fundName.trim().toLowerCase(), f.fundName]));
    const selectedBySource = new Map(normalizedMappings.map(row => [row.sourceFund, row.destinationFund]));
    for (const source of sourceBalances) {
      const selected = selectedBySource.get(source.name);
      const matching = configuredByFoldedName.get(source.name.trim().toLowerCase());
      if (matching && selected !== matching) {
        throw new Error(`The destination period has a matching ${matching} pool. Its balance must remain in that designated fund.`);
      }
      if (source.name.trim().toLowerCase() === "general fund") {
        const generalFund = configuredByFoldedName.get("general fund");
        if (!generalFund) {
          throw new Error("Create a zero-opening General Fund pool in the destination period before closing; unrestricted balances cannot be silently assigned to another fund.");
        }
        if (selected !== generalFund) {
          throw new Error("Unrestricted General Fund balances must be carried into the destination General Fund.");
        }
      }
    }

    const groupId = randomUUID();
    const total = mappingPlan.totalCents;
    const destinationBalanceByName = new Map(destinationLedger.funds.map(f => [f.name, toCents(f.balance)]));
    const transferRows = mappingPlan.destinations;
    for (let index = 0; index < transferRows.length; index++) {
      const group = transferRows[index];
      const destinationFund = group.destinationFund;
      const metadata: RolloverMetadata = {
        version: 2, sourceAY, sourceTerm, splits: group.splits,
        groupId, deferred: true, totalAmountCents: total,
        destinationBalanceBeforeCents: destinationBalanceByName.get(destinationFund) ?? 0,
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
    await tx.systemLog.create({
      data: {
        organizationId: orgId, user: actor, action: "DEFERRED_PERIOD_CLOSE",
        details: `Group ${groupId}: ₱${fromCents(total).toFixed(2)} carried from ${sourceTerm} (${sourceAY}) into already-active ${destTerm} (${destAY}). Destination pool mapping: ${allocationSummary}. ${historicalPackageAssessments} unpaid mandatory package fee balance(s) were preserved as student-linked historical obligations. Manual source-period summary report was confirmed generated through Reports before close-out. Existing destination activity and fee setup were preserved. Reason: ${reason}`,
      },
    });

    return {
      id: groupId, amount: fromCents(total),
      destinationAY: destAY, destinationTerm: destTerm,
      mappedPools: transferRows.length,
    };
  });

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
  const { cleanDepartment, orgId, actor } = await authorize(department);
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
  });
  revalidateModule(cleanDepartment);
  return { success: true, academicYear: activatedPeriod.ay, term: activatedPeriod.term };
}
