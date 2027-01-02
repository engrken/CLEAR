// app/department/[department]/(protected)/realign/page.tsx
import { prisma } from "@/lib/prisma";
import { requireTabAccess } from "@/lib/permissions";
import RealignManager from "./RealignManager";
import ActivateNextPeriodButton from "./ActivateNextPeriodButton";
import { getNextPeriod, getPeriodLedger } from "./ledger";
import type { Metadata } from "next";
import { followingAcademicYear, type CalendarByYear } from "@/lib/academic-periods";
import { withOrganizationContextTransaction } from '@/lib/tenant-context';

export const metadata: Metadata = {
  title: "Centralized Liquidation of Expenses & Audit Records",
};
export const dynamic = "force-dynamic";

export default async function RealignPage({
  params,
  searchParams,
}: {
  params: Promise<{ department: string }>;
  searchParams?: Promise<{ ay?: string; term?: string }>;
}) {
  const { department } = await params;
  const cleanDepartment = decodeURIComponent(department).trim().toLowerCase();

  // Same permission used by the realignment server actions.
  await requireTabAccess("tab-transfer", cleanDepartment);

  const search = searchParams ? await searchParams : {};
  const organization = await prisma.organization.findUnique({
    where: { subdomain: cleanDepartment },
    select: { id: true, activeAy: true, activeTerm: true },
  });
  if (!organization) {
    return (
      <div className="alert alert-danger p-4 shadow-sm border-secondary">
        <h4 className="fw-bold">Department Not Found</h4>
        The department &apos;{cleanDepartment}&apos; does not exist.
      </div>
    );
  }

  const ay = search.ay || organization.activeAy || "A.Y. 2026 - 2027";
  const term = search.term || organization.activeTerm || "1st Sem";

  let nextPeriod: { ay: string; term: string };
  let calendarConfigs: CalendarByYear = {};
  try {
    const upcomingAy = followingAcademicYear(ay);
    const calendarRows = await withOrganizationContextTransaction(organization.id, tx => tx.academicPeriodConfig.findMany({
      where: { organizationId: organization.id, academicYear: { in: [ay, upcomingAy] } },
      select: { academicYear: true, mode: true, includeSummer: true },
    }));
    calendarConfigs = Object.fromEntries(calendarRows.map(row => [row.academicYear, {
      mode: row.mode as "Semester" | "Trimester" | "FullYear", includeSummer: row.includeSummer,
    }]));
    nextPeriod = getNextPeriod(ay, term, calendarConfigs);
  } catch (error) {
    return (
      <div className="alert alert-warning">
        {error instanceof Error ? error.message : "Invalid accounting period."}
      </div>
    );
  }

  const [destFeeRows, sourceLedger, nextLedger, nextFundRows] = await withOrganizationContextTransaction(organization.id, tx => Promise.all([
    tx.collectionSetup.findMany({
      where: { organizationId: organization.id, academicYear: nextPeriod.ay, term: nextPeriod.term },
      select: { targetFund: true },
    }),
    getPeriodLedger(tx, organization.id, ay, term),
    getPeriodLedger(tx, organization.id, nextPeriod.ay, nextPeriod.term),
    tx.fund.findMany({
      where: { organizationId: organization.id, academicYear: nextPeriod.ay, term: nextPeriod.term },
      select: { fundName: true, initialAllocation: true },
      orderBy: { fundName: "asc" },
    }),
  ]));
  const nextFundNames = new Set(nextFundRows.map(row => row.fundName.trim().toLowerCase()));
  const destinationFeeTargetsReady = destFeeRows.length > 0 &&
    destFeeRows.every(row => Boolean(row.targetFund?.trim()) && nextFundNames.has(row.targetFund.trim().toLowerCase()));
  const destinationFundAllocationsReady = nextFundRows.length > 0 &&
    nextFundRows.every(row => Math.round(Number(row.initialAllocation ?? 0) * 100) === 0);
  const destinationReady = destinationFeeTargetsReady && destinationFundAllocationsReady &&
    !nextLedger.activeRollover && !nextLedger.hasNegativeFunds &&
    Math.abs(nextLedger.totalRemaining) < 0.005;

  const destinationFunds = nextFundRows.map(row => ({
    name: row.fundName,
    balance: nextLedger.funds.find(f => f.name === row.fundName)?.balance ?? 0,
  }));
  // Close-out is available only for a period explicitly kept open when its
  // immediate successor was activated (or reopened by a valid reversal).
  const sourceTransition = await withOrganizationContextTransaction(organization.id, tx => tx.academicPeriodTransition.findUnique({
    where: { organizationId_sourceAY_sourceTerm: {
      organizationId: organization.id, sourceAY: ay, sourceTerm: term,
    } },
    select: { status: true, destinationAY: true, destinationTerm: true },
  }));
  const deferredRolloverAvailable =
    (organization.activeAy !== ay || organization.activeTerm !== term) &&
    organization.activeAy === nextPeriod.ay &&
    organization.activeTerm === nextPeriod.term &&
    ["OpenForCollections", "Reopened"].includes(String(sourceTransition?.status || "")) &&
    sourceTransition?.destinationAY === organization.activeAy &&
    sourceTransition?.destinationTerm === organization.activeTerm;

  return (
    <div className="module card p-3 p-md-4 border-secondary shadow-sm bg-body text-body">
      <div className="mb-3">
        <h5 className="text-info fw-bold mb-1">
          <i className="bi bi-arrow-left-right me-2" />
          Fund Realignments &amp; Term Carry-Over
        </h5>
        <p className="text-muted small mb-1">
          Activate the next term while keeping this period open for collections, then close the previous
          term manually after report generation and reconciliation. Carry-over preserves each fund&apos;s designation,
          the active term&apos;s existing activity and fee setup, and all unpaid student obligations.
        </p>
        <p className="text-muted small mb-0">
          Before closing a final term, choose the next school year&apos;s Full-Year, Semester, or
          Trimester calendar under <a href={`/department/${cleanDepartment}/setup`} className="text-info">System Setup → Academic Calendar</a>.
          Open periods require all pending remittances and cash custody to be reconciled.
        </p>
      </div>

      {organization.activeAy === ay && organization.activeTerm === term && (
        <ActivateNextPeriodButton
          department={cleanDepartment}
          sourceAY={ay}
          sourceTerm={term}
          destinationAY={nextPeriod.ay}
          destinationTerm={nextPeriod.term}
          ready={destinationReady}
        />
      )}
      <RealignManager
        department={cleanDepartment}
        ay={ay}
        term={term}
        funds={sourceLedger.funds}
        totalRemaining={sourceLedger.totalRemaining}
        unliquidated={sourceLedger.unliquidated}
        cashierBalance={sourceLedger.cashierBalance}
        negativeFunds={sourceLedger.negativeFunds}
        nextPeriod={nextPeriod}
        destinationFunds={destinationFunds}
        selectedPeriodIsActive={organization.activeAy === ay && organization.activeTerm === term}
        deferredRolloverAvailable={deferredRolloverAvailable}
        activeRollover={sourceLedger.activeRollover}
      />
    </div>
  );
}
