import { prisma } from "@/lib/prisma";
import { withOrganizationContextTransaction } from "@/lib/tenant-context";
import { requireTabAccess } from "@/lib/permissions";
import {
  academicYearStart,
  configurationForYear,
  periodsFor,
  type CalendarByYear,
} from "@/lib/academic-periods";
import type { Metadata } from "next";
import ArrearsReconciliationReport from "../reports/ArrearsReconciliationReport";

export const metadata: Metadata = {
  title: "Arrears Reconciliation Report | CLEAR System",
};

export default async function ArrearsReconciliationPage({
  params,
  searchParams,
}: {
  params: Promise<{ department: string }>;
  searchParams?: Promise<{ ay?: string; term?: string }>;
}) {
  const { department } = await params;
  const cleanDepartment = decodeURIComponent(department).trim().toLowerCase();

  // Reuse the same report permission as Detailed Reports to preserve existing access.
  await requireTabAccess("tab-reports", cleanDepartment);

  const resolvedSearch = searchParams ? await searchParams : {};
  const organization = await prisma.organization.findUnique({
    where: { subdomain: cleanDepartment },
    select: {
      id: true,
      name: true,
      activeAy: true,
      activeTerm: true,
    },
  });

  if (!organization) {
    return <div className="alert alert-danger p-4">Department Not Found</div>;
  }

  const [calendarRows, penaltyYears, collectibleYears] = await withOrganizationContextTransaction(organization.id, tx =>
    Promise.all([
      tx.academicPeriodConfig.findMany({
        where: { organizationId: organization.id },
        select: { academicYear: true, mode: true, includeSummer: true },
      }),
      tx.penalty.findMany({
        where: { organizationId: organization.id, fineAmount: { gt: 0 } },
        distinct: ["academicYear"],
        select: { academicYear: true },
      }),
      tx.collectible.findMany({
        where: { organizationId: organization.id, balanceDue: { gt: 0 } },
        distinct: ["academicYear"],
        select: { academicYear: true },
      }),
    ])
  );

  const calendarConfigs: CalendarByYear = Object.fromEntries(
    calendarRows.map((row) => [
      row.academicYear,
      {
        mode: row.mode as "Semester" | "Trimester" | "FullYear",
        includeSummer: row.includeSummer,
      },
    ]),
  );
  const activeAY = organization.activeAy || "A.Y. 2026 - 2027";
  const activeTerm = organization.activeTerm || "1st Sem";
  const allYears = Array.from(
    new Set([
      activeAY,
      ...calendarRows.map((row) => row.academicYear),
      ...penaltyYears.map((row) => row.academicYear),
      ...collectibleYears.map((row) => row.academicYear),
    ]),
  ).sort((a, b) => academicYearStart(a) - academicYearStart(b));

  const activeYearNumber = academicYearStart(activeAY);
  const activeTerms = periodsFor(configurationForYear(activeAY, calendarConfigs));
  const activeTermIndex = activeTerms.indexOf(activeTerm);
  const periodOptions = allYears.flatMap((year) => {
    const yearNumber = academicYearStart(year);
    if (yearNumber > activeYearNumber) return [];
    const terms = periodsFor(configurationForYear(year, calendarConfigs));
    return terms
      .filter(
        (periodTerm) =>
          yearNumber < activeYearNumber ||
          activeTermIndex < 0 ||
          terms.indexOf(periodTerm) <= activeTermIndex,
      )
      .map((periodTerm) => ({
        ay: year,
        term: periodTerm,
        label: periodTerm + " (" + year + ")",
      }));
  });

  const ay = resolvedSearch.ay || activeAY;
  const term = resolvedSearch.term || activeTerm;

  return (
    <div className="module card p-3 p-md-4 border-secondary shadow-sm">
      <ArrearsReconciliationReport
        department={cleanDepartment}
        orgName={organization.name}
        defaultAy={ay}
        defaultTerm={term}
        periodOptions={periodOptions}
      />
    </div>
  );
}
