// /app/department/[department]/(protected)/remittances/page.tsx

import { prisma } from '@/lib/prisma';
import RemittanceVerificationQueue from './RemittanceVerificationQueue';
import { getPeriodLedger } from '../realign/ledger';
import { Metadata } from 'next';
import { requireTabAccess } from '@/lib/permissions';
import { withOrganizationContextTransaction } from '@/lib/tenant-context';

export const metadata: Metadata = {
  title: 'Online Remittance Verification | CLEAR',
};

export default async function RemittancesPage({
  params,
  searchParams,
}: {
  params: Promise<{ department: string }>;
  searchParams?: Promise<{ ay?: string; term?: string; period?: string; }>;
}) {
  const { department } = await params;
  const cleanDepartment = decodeURIComponent(department).toLowerCase().trim();

  // 🚀 SECURITY FIX: Enforce tab-level permissions for remittances access
  await requireTabAccess('tab-remittances', cleanDepartment);

  const resolvedSearch = searchParams ? await searchParams : {};

  const organization = await prisma.organization.findUnique({
    where: { subdomain: cleanDepartment },
    select: {
      id: true,
      activeAy: true,
      activeTerm: true,
    }
  });

  if (!organization) {
    return (
      <div className="alert alert-danger p-4 shadow-sm border-secondary">
        <h4 className="fw-bold mb-2">Department Not Found</h4>
        <p className="small mb-0">The department &apos;{decodeURIComponent(department)}&apos; does not exist.</p>
      </div>
    );
  }

  // The queue must allow officers to verify proofs against any still-open
  // period, not only the currently active academic term.
  const explicitlyOpenPrevious = await withOrganizationContextTransaction(organization.id, tx => tx.academicPeriodTransition.findMany({
    where: { organizationId: organization.id,
      status: { in: ["OpenForCollections", "Reopened"] },
      destinationAY: organization.activeAy, destinationTerm: organization.activeTerm },
    select: { sourceAY: true, sourceTerm: true },
  }));
  const openPeriods = [
    { ay: organization.activeAy, term: organization.activeTerm },
    ...explicitlyOpenPrevious.map(period => ({ ay: period.sourceAY, term: period.sourceTerm })),
  ].filter((period, index, rows) =>
    rows.findIndex(item => item.ay === period.ay && item.term === period.term) === index
  );
  const requestedPair = (() => {
    try {
      const parsed = JSON.parse(String(resolvedSearch.period || ""));
      return Array.isArray(parsed) && parsed.length === 2 &&
        typeof parsed[0] === "string" && typeof parsed[1] === "string"
        ? { ay: parsed[0], term: parsed[1] } : null;
    } catch { return null; }
  })();
  const desired = requestedPair || (resolvedSearch.ay && resolvedSearch.term
    ? { ay: resolvedSearch.ay, term: resolvedSearch.term } : null);
  const selectedPeriod = (desired && openPeriods.find(period =>
    period.ay === desired.ay && period.term === desired.term
  )) || openPeriods.find(period =>
    period.ay === organization.activeAy && period.term === organization.activeTerm
  ) || { ay: organization.activeAy, term: organization.activeTerm };
  const periodUnavailable = Boolean(desired &&
    !openPeriods.some(period => period.ay === desired.ay && period.term === desired.term));
  const ay = selectedPeriod.ay;
  const term = selectedPeriod.term;

  let canVoid = false;
  try { await requireTabAccess('tab-void', cleanDepartment); canVoid = true; } catch { /* no void permission */ }
  const serialize = (data: any[]) => JSON.parse(JSON.stringify(data || []));

  const ledger = await withOrganizationContextTransaction(organization.id, tx => getPeriodLedger(tx, organization.id, ay, term));
  const funds = await withOrganizationContextTransaction(organization.id, tx => tx.fund.findMany({
    where: { organizationId: organization.id, academicYear: ay, term }
  }));

  const rawRemittances = await withOrganizationContextTransaction(organization.id, tx => tx.onlineRemittance.findMany({
    where: { organizationId: organization.id, academicYear: ay, term },
    orderBy: { timestamp: 'desc' }
  }));

  const remittances = rawRemittances.map(r => ({
    ...r,
    studentId: r.studentId ?? '',
  }));

  // Historical ledger buckets are not approved destinations. Every configured
  // fund remains selectable even if its current net balance is negative:
  // incoming payments must be able to restore a depleted fund.
  const fundOptions = funds.map(f => ({ id: f.id, fundName: f.fundName }));

  return (
    <div className="module card p-3 p-md-4 border-secondary shadow-sm bg-body text-body">
      <div className="mb-4">
        <h5 className="text-info mb-1 fw-bold"><i className="bi bi-wallet2 me-2"></i>Online Remittance Verification</h5>
        <p className="text-muted small mb-0">Verify online student payments and issue Official Receipts.</p>
      </div>
      <form method="get" className="d-flex flex-wrap align-items-end gap-2 mb-3">
        <div style={{ minWidth: 260, flex: "1 1 320px" }}>
          <label className="form-label small fw-semibold mb-1">Verification period</label>
          <select name="period" className="form-select" defaultValue={JSON.stringify([ay, term])}>
            {openPeriods.map(period => {
              const active = period.ay === organization.activeAy && period.term === organization.activeTerm;
              return <option key={JSON.stringify([period.ay, period.term])}
                value={JSON.stringify([period.ay, period.term])}>
                {period.term} ({period.ay}){active ? " — Active term" : " — Previous term still open"}
              </option>;
            })}
          </select>
        </div>
        <button type="submit" className="btn btn-outline-info">Open Selected Queue</button>
        {periodUnavailable && <span className="small text-warning">That period is closed or not configured for payment verification.</span>}
      </form>

      <RemittanceVerificationQueue 
        department={cleanDepartment}
        ay={ay}
        term={term}
        remittances={serialize(remittances)}
        funds={fundOptions.length > 0 ? fundOptions : funds}
        closed={Boolean(ledger.activeRollover)}
        canVoid={canVoid} 
      />
    </div>
  );
}