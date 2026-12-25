"use server";

import { Prisma } from "@prisma/client";
import { requireTabAccess } from "@/lib/permissions";
import { withFinancialContextTransaction, financialTenantContextForOfficer } from "@/lib/financial-transaction";
import { configurationForYear, isValidPeriod, type CalendarByYear } from "@/lib/academic-periods";
import { listHistoricalDebts, olderThan, type HistoricalDebt } from "@/lib/student-arrears";
import { decodeStudentDue, activeCollectibleDue } from "@/app/department/[department]/(protected)/collectibles/due-link";
import { isClosedPenaltyStatus } from "@/lib/penalty-clearance-status";
import {
  resolveCollectibleArrearsAmounts,
  resolvePenaltyArrearsAmounts,
  type ArrearsBasisStatus,
} from "@/lib/arrears-reconciliation";

type ReportRow = {
  key: string;
  studentId: string;
  fullName: string;
  yearLevel: string;
  obligationType: "Penalty" | "Collectible";
  originAY: string;
  originTerm: string;
  category: string;
  itemDescription: string;
  assessmentDate: string | null;
  assessedAmount: number | null;
  settledAmount: number | null;
  balanceDue: number;
  basisStatus: ArrearsBasisStatus;
  status: string;
  note: string | null;
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function normalized(value: unknown): string {
  return clean(value).toLowerCase();
}

function feeKey(ay: string, term: string, category: string, name: string): string {
  return [ay, term, category, name].map(normalized).join("\u0000");
}

function dateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function statusFor(settledAmount: number | null, basisStatus: ArrearsBasisStatus): string {
  if (basisStatus === "INCOMPLETE") return "Reconciliation required";
  return (settledAmount ?? 0) > 0 ? "Partially paid / credited" : "Unpaid";
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function generateArrearsReconciliationReport(
  department: string,
  asOfAYInput: string,
  asOfTermInput: string,
) {
  let slug = "";
  try {
    slug = decodeURIComponent(String(department || "")).trim().toLowerCase();
  } catch {
    throw new Error("Invalid department identifier.");
  }
  if (!slug) throw new Error("Department is required.");

  const officer = await requireTabAccess("tab-reports", slug);
  const actor = clean(officer.fullName || officer.name || officer.email) || "Authorized Officer";

  const organizationId = String(officer.organizationId || "").trim();
  if (!organizationId) throw new Error("Department not found.");

  const asOfAY = clean(asOfAYInput);
  const asOfTerm = clean(asOfTermInput);
  if (!asOfAY || !asOfTerm) throw new Error("Select the reporting academic year and period.");

  return withFinancialContextTransaction(async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, activeAy: true, activeTerm: true },
    });
    if (!organization) throw new Error("Department not found.");

    const calendarRows = await tx.academicPeriodConfig.findMany({
      where: { organizationId: organization.id },
      select: { academicYear: true, mode: true, includeSummer: true },
    });
    const calendars: CalendarByYear = Object.fromEntries(calendarRows.map((row) => [
      row.academicYear,
      { mode: row.mode as "Semester" | "Trimester" | "FullYear", includeSummer: row.includeSummer },
    ]));

    if (!isValidPeriod(asOfAY, asOfTerm, configurationForYear(asOfAY, calendars))) {
      throw new Error("The selected reporting period is not enabled in this organization's academic calendar.");
    }

    const activeAY = organization.activeAy || asOfAY;
    const activeTerm = organization.activeTerm || asOfTerm;
    if (olderThan(activeAY, activeTerm, asOfAY, asOfTerm, calendars)) {
      throw new Error("The selected reporting period is later than the organization's active accounting period.");
    }

    const historicalDebts = await listHistoricalDebts(tx, organization.id, asOfAY, asOfTerm);
    const [selectedPenalties, selectedCollectibles] = await Promise.all([
      tx.penalty.findMany({
        where: { organizationId: organization.id, academicYear: asOfAY, term: asOfTerm, fineAmount: { gt: 0 } },
        select: { id: true, studentId: true, status: true, activity: true, fineAmount: true },
      }),
      tx.collectible.findMany({
        where: {
          organizationId: organization.id,
          academicYear: asOfAY,
          term: asOfTerm,
          balanceDue: { gt: 0 },
          status: { contains: "|SID:", mode: "insensitive" },
        },
        select: { id: true, status: true, category: true, balanceDue: true },
      }),
    ]);

    const selectedPeriodDebts: HistoricalDebt[] = [];
    for (const penalty of selectedPenalties) {
      if (!penalty.studentId || isClosedPenaltyStatus(penalty.status)) continue;
      selectedPeriodDebts.push({
        obligationType: "penalty",
        obligationId: penalty.id,
        studentId: penalty.studentId,
        category: "Penalty",
        itemDescription: penalty.activity,
        balanceDue: Number(penalty.fineAmount),
        originAY: asOfAY,
        originTerm: asOfTerm,
      });
    }
    for (const collectible of selectedCollectibles) {
      if (!activeCollectibleDue(collectible)) continue;
      const marker = decodeStudentDue(collectible.status);
      if (!marker) continue;
      selectedPeriodDebts.push({
        obligationType: "collectible",
        obligationId: collectible.id,
        studentId: marker.studentId,
        category: collectible.category,
        itemDescription: marker.itemDescription,
        balanceDue: Number(collectible.balanceDue),
        originAY: asOfAY,
        originTerm: asOfTerm,
      });
    }

    // Include debts originating in the selected period itself as well as all
    // recognized unpaid obligations from earlier periods. This lets officers
    // reconcile the period before closing and verify carry-in after rollover.
    const debts = [...historicalDebts, ...selectedPeriodDebts];
    if (debts.length > 10000) {
      throw new Error("This report contains more than 10,000 outstanding obligations. Narrow the period scope or request a paginated report.");
    }

    const penaltyIds = debts.filter((debt) => debt.obligationType === "penalty").map((debt) => debt.obligationId);
    const collectibleIds = debts.filter((debt) => debt.obligationType === "collectible").map((debt) => debt.obligationId);
    const studentNumbers = Array.from(new Set(debts.map((debt) => debt.studentId).filter(Boolean)));

    const collectibleDebts = debts.filter((debt) => debt.obligationType === "collectible");
    const [students, penalties, collectibles, settlementEvents, feeSetups] = await Promise.all([
      studentNumbers.length
        ? tx.student.findMany({
            where: { organizationId: organization.id, studentId: { in: studentNumbers } },
            select: { studentId: true, fullName: true, yearLevel: true },
          })
        : Promise.resolve([]),
      penaltyIds.length
        ? tx.penalty.findMany({
            where: { organizationId: organization.id, id: { in: penaltyIds } },
            select: {
              id: true, date: true, assessedAmount: true, fineAmount: true,
              hoursLate: true, ratePerHour: true,
            },
          })
        : Promise.resolve([]),
      collectibleIds.length
        ? tx.collectible.findMany({
            where: { organizationId: organization.id, id: { in: collectibleIds } },
            select: { id: true, balanceDue: true },
          })
        : Promise.resolve([]),
      penaltyIds.length
        ? tx.penaltySettlementEvent.findMany({
            where: { organizationId: organization.id, penaltyRecordId: { in: penaltyIds } },
            select: { penaltyRecordId: true, amount: true },
          })
        : Promise.resolve([]),
      collectibleDebts.length
        ? tx.collectionSetup.findMany({
            where: {
              organizationId: organization.id,
              isPackage: false,
              OR: collectibleDebts.map((debt) => ({
                academicYear: debt.originAY,
                term: debt.originTerm,
                category: debt.category,
                name: debt.itemDescription,
              })),
            },
            select: { academicYear: true, term: true, category: true, name: true, amount: true },
          })
        : Promise.resolve([]),
    ]);

    const studentByNumber = new Map(students.map((student) => [normalized(student.studentId), student]));
    const penaltyById = new Map(penalties.map((penalty) => [penalty.id, penalty]));
    const collectibleById = new Map(collectibles.map((collectible) => [collectible.id, collectible]));
    const eventsByPenalty = new Map<string, number[]>();
    for (const event of settlementEvents) {
      const previous = eventsByPenalty.get(event.penaltyRecordId) || [];
      previous.push(Number(event.amount));
      eventsByPenalty.set(event.penaltyRecordId, previous);
    }

    const feesByKey = new Map<string, number[]>();
    for (const fee of feeSetups) {
      const key = feeKey(fee.academicYear, fee.term, fee.category, fee.name);
      const previous = feesByKey.get(key) || [];
      previous.push(Number(fee.amount));
      feesByKey.set(key, previous);
    }

    const rows: ReportRow[] = [];
    for (const debt of debts) {
      const student = studentByNumber.get(normalized(debt.studentId));
      const studentNameMissing = !student;
      const shared = {
        key: debt.obligationType + ":" + debt.obligationId,
        studentId: debt.studentId,
        fullName: student?.fullName || "Student roster record unavailable",
        yearLevel: student?.yearLevel || "Unassigned",
        originAY: debt.originAY,
        originTerm: debt.originTerm,
        category: debt.category,
        itemDescription: debt.itemDescription,
      };

      if (debt.obligationType === "penalty") {
        const penalty = penaltyById.get(debt.obligationId);
        const basis = penalty
          ? resolvePenaltyArrearsAmounts({
              assessedAmount: penalty.assessedAmount,
              fineAmount: debt.balanceDue,
              hoursLate: penalty.hoursLate,
              ratePerHour: penalty.ratePerHour,
              settlementAmounts: eventsByPenalty.get(penalty.id) || [],
            })
          : {
              assessedAmount: null,
              settledAmount: null,
              outstandingAmount: roundMoney(debt.balanceDue),
              basisStatus: "INCOMPLETE" as const,
              note: "The original penalty record was not available during report generation.",
            };

        const notes = [
          basis.note,
          studentNameMissing ? "The student is no longer present in the current roster; verify the historical student record." : null,
        ].filter(Boolean);
        const basisStatus: ArrearsBasisStatus =
          studentNameMissing && basis.basisStatus === "VERIFIED" ? "REVIEW" : basis.basisStatus;
        rows.push({
          ...shared,
          obligationType: "Penalty",
          assessmentDate: penalty ? dateOnly(penalty.date) : null,
          assessedAmount: basis.assessedAmount,
          settledAmount: basis.settledAmount,
          balanceDue: roundMoney(debt.balanceDue),
          basisStatus,
          status: statusFor(basis.settledAmount, basisStatus),
          note: notes.length ? notes.join(" ") : null,
        });
      } else {
        const collectible = collectibleById.get(debt.obligationId);
        const matches = feesByKey.get(feeKey(debt.originAY, debt.originTerm, debt.category, debt.itemDescription)) || [];
        const configuredFee = matches.length === 1 ? matches[0] : null;
        const basis = collectible
          ? resolveCollectibleArrearsAmounts(configuredFee, debt.balanceDue)
          : {
              assessedAmount: null,
              settledAmount: null,
              outstandingAmount: roundMoney(debt.balanceDue),
              basisStatus: "INCOMPLETE" as const,
              note: "The original collectible record was not available during report generation.",
            };
        const extraNote = matches.length > 1
          ? "More than one original standalone fee matches this assessment; the assessed amount was not guessed."
          : null;
        const notes = [
          basis.note,
          extraNote,
          studentNameMissing ? "The student is no longer present in the current roster; verify the historical student record." : null,
        ].filter(Boolean);
        const basisStatus: ArrearsBasisStatus =
          (extraNote || studentNameMissing) && basis.basisStatus === "VERIFIED" ? "REVIEW" : basis.basisStatus;
        rows.push({
          ...shared,
          obligationType: "Collectible",
          assessmentDate: null,
          assessedAmount: basis.assessedAmount,
          settledAmount: basis.settledAmount,
          balanceDue: roundMoney(debt.balanceDue),
          basisStatus,
          status: statusFor(basis.settledAmount, basisStatus),
          note: notes.length ? notes.join(" ") : null,
        });
      }
    }

    rows.sort((a, b) => a.fullName.localeCompare(b.fullName) ||
      a.originAY.localeCompare(b.originAY) || a.originTerm.localeCompare(b.originTerm) ||
      a.obligationType.localeCompare(b.obligationType) || a.itemDescription.localeCompare(b.itemDescription));

    const totalOutstanding = roundMoney(rows.reduce((sum, row) => sum + Math.round(row.balanceDue * 100), 0) / 100);
    const penaltyOutstanding = roundMoney(rows.filter((row) => row.obligationType === "Penalty")
      .reduce((sum, row) => sum + Math.round(row.balanceDue * 100), 0) / 100);
    const collectibleOutstanding = roundMoney(rows.filter((row) => row.obligationType === "Collectible")
      .reduce((sum, row) => sum + Math.round(row.balanceDue * 100), 0) / 100);
    const knownAssessedTotal = roundMoney(rows.reduce((sum, row) =>
      sum + (row.assessedAmount === null ? 0 : Math.round(row.assessedAmount * 100)), 0) / 100);
    const knownSettledTotal = roundMoney(rows.reduce((sum, row) =>
      sum + (row.settledAmount === null ? 0 : Math.round(row.settledAmount * 100)), 0) / 100);
    const incompleteCount = rows.filter((row) => row.basisStatus !== "VERIFIED").length;
    const studentCount = new Set(rows.map((row) => normalized(row.studentId))).size;

    await tx.systemLog.create({
      data: {
        organizationId: organization.id,
        user: actor,
        action: "GENERATE_ARREARS_RECONCILIATION_REPORT",
        details: "Generated arrears reconciliation report through " + asOfTerm + " (" + asOfAY + "). " +
          rows.length + " outstanding obligation(s), " + studentCount + " student(s), PHP " +
          totalOutstanding.toFixed(2) + " outstanding. " + incompleteCount +
          " row(s) need reconciliation review. No financial records were changed.",
      },
    });

    return {
      organizationName: organization.name,
      asOfAY,
      asOfTerm,
      generatedAt: new Date().toISOString(),
      generatedBy: actor,
      rows,
      totals: {
        obligationCount: rows.length,
        studentCount,
        penaltyCount: rows.filter((row) => row.obligationType === "Penalty").length,
        collectibleCount: rows.filter((row) => row.obligationType === "Collectible").length,
        penaltyOutstanding,
        collectibleOutstanding,
        totalOutstanding,
        knownAssessedTotal,
        knownSettledTotal,
        incompleteCount,
      },
    };
  }, financialTenantContextForOfficer(organizationId, officer, "tab-reports"), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    timeoutMs: 20_000,
  });
}
