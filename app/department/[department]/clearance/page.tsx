// /app/department/[department]/clearance/page.tsx

import { moneyNumber } from "@/lib/money-precision";
import { prisma } from '@/lib/prisma';
import { auth } from '@/auth';
import { fmt, money } from '@/lib/utils';
import { requireTabAccess } from '@/lib/permissions';
import { formatInTimeZone } from 'date-fns-tz';
import { notFound, redirect } from 'next/navigation';
import crypto from 'node:crypto';
import Link from 'next/link';
import StudentClearanceInquiry from './StudentClearanceInquiry';
import StudentClearanceGuide from './StudentClearanceGuide';
import StudentEmailChange from './StudentEmailChange';
import ClearanceClientView from './ClearanceClientView';
import ClearanceManager from './ClearanceManager';
import DataPrivacyModal from '../components/DataPrivacyModal';
import { Metadata } from 'next';
import { decodeStudentDue, activeCollectibleDue } from '../(protected)/collectibles/due-link';
import { getPeriodLedger, isAcademicPeriodClosed } from '../(protected)/realign/ledger';
import { listHistoricalDebts, type HistoricalDebt } from '@/lib/student-arrears';
import { buildOutstandingPenaltyItems, formatPenaltyDuration, isCanonicalPenaltyReceipt } from '@/lib/penalty-clearance-status';
import { withOrganizationContextTransaction } from '@/lib/tenant-context';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Centralized Liquidation of Expense & Audit Records',
  referrer: 'no-referrer',
  robots: { index: false, follow: false, noarchive: true },
};

function formatOrgDisplayName(organizationName: string) {
  const lower = String(organizationName || '').trim().toLowerCase();
  if (!lower) return 'Department Portal';
  if (
    lower.startsWith('college') ||
    lower.includes('department') ||
    lower.includes('institute') ||
    lower.includes('school')
  ) {
    return organizationName;
  }
  return organizationName;
}

function getClearanceSecret(): string {
  const secret =
    process.env.CLEARANCE_SALT ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error(
      'Server configuration error: CLEARANCE_SALT or AUTH_SECRET environment variable is required.'
    );
  }
  return secret;
}

function generateClearanceSignature(orgId: string, studentId: string, ay: string, term: string): string {
  const secret = getClearanceSecret();
  const payload = `CLEAR-V2|${orgId}|${studentId.trim().toLowerCase()}|${ay.trim()}|${term.trim()}`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function verifyClearanceSignature(
  orgId: string,
  studentId: string,
  ay: string,
  term: string,
  providedSig: string
): boolean {
  try {
    // SHA-256 HMAC certificates use exactly 64 hex characters. Reject malformed
    // public tokens before doing any signing or tenant ledger work.
    if (!/^[0-9a-f]{64}$/i.test(providedSig)) return false;
    const expectedSig = generateClearanceSignature(orgId, studentId, ay, term);
    const a = Buffer.from(expectedSig.toLowerCase(), 'utf8');
    const b = Buffer.from(String(providedSig || '').trim().toLowerCase(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function checkOfficerClearanceAccess(department: string): Promise<boolean> {
  try {
    await requireTabAccess('tab-clearance', department);
    return true;
  } catch {
    return false;
  }
}

function isVoidedCollection(c: { paymentType?: unknown; status?: unknown }) {
  const pt = String(c.paymentType || '').toUpperCase();
  const st = String(c.status || '').toUpperCase();
  return pt.includes('VOID') || st.includes('VOID') || st.includes('CANCEL');
}

function buildTermPackage(collectionSetups: any[], _term: string) {
  // The official package is defined exclusively by this organization's setup.
  // Never silently introduce FCU-specific default fees for an unrelated tenant.
  const pkgItems = collectionSetups.filter(c => c.isPackage === true);
  return {
    total: money(pkgItems.reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0)),
    items: pkgItems.map((c: any) => ({
      name: String(c.name || "").trim(),
      rate: money(moneyNumber(c.amount)),
      fund: String(c.targetFund || "").trim(),
    })),
  };
}

const PublicHeader = ({ organizationName }: { organizationName: string }) => {
  const displayOrgName = formatOrgDisplayName(organizationName);
  return (
    <header className="navbar border-bottom border-secondary px-4 py-3 bg-body shadow-sm d-print-none text-body">
      <div className="d-flex align-items-center gap-3 w-100">
        <img src="/clearsys.png" alt="clearsys Logo" style={{ width: '55px', objectFit: 'contain' }} />
        <div>
          <h5 className="mb-0 fw-bold text-info">CLEAR System</h5>
          <small className="text-muted text-uppercase fw-semibold" style={{ letterSpacing: '0.05em' }}>
            {displayOrgName}
          </small>
        </div>
      </div>
    </header>
  );
};

export default async function ClearancePage({
  params,
  searchParams,
}: {
  params: Promise<{ department: string }>;
  searchParams?: Promise<{
    ay?: string;
    term?: string;
    q?: string;
    sig?: string;
    collectionPeriod?: string;
  }>;
}) {
  const { department } = await params;
  const resolvedSearch = searchParams ? await searchParams : {};

  const cleanDepartment = decodeURIComponent(department).toLowerCase().trim();
  const basePath = `/department/${encodeURIComponent(cleanDepartment)}`;

  const organization = await prisma.organization.findUnique({
    where: { subdomain: cleanDepartment },
  });

  if (!organization) {
    return (
      <div className="d-flex flex-column min-vh-100 bg-body-tertiary">
        <main className="flex-grow-1 p-4 d-flex align-items-center justify-content-center">
          <div className="alert alert-danger p-4 shadow-sm border-secondary text-center">
            <h4 className="fw-bold mb-2">Department Not Found</h4>
            <p className="small mb-0">The department &apos;{decodeURIComponent(department)}&apos; does not exist.</p>
          </div>
        </main>
      </div>
    );
  }

  const ay = resolvedSearch.ay || organization.activeAy || 'A.Y. 2026 - 2027';
  const term = resolvedSearch.term || organization.activeTerm || '1st Sem';
  const q = resolvedSearch.q?.trim();
  const sigParam = resolvedSearch.sig?.trim();
  const queryString = `?ay=${encodeURIComponent(ay)}&term=${encodeURIComponent(term)}`;

  // 🚀 SECURITY FIX (F31): Verify both session AND tenant/tab authorization before granting Officer view
  const session = await auth();
  const hasSession = Boolean(session?.user);
  const isOfficer = hasSession ? await checkOfficerClearanceAccess(cleanDepartment) : false;

  // Reject malformed/forged public certificates BEFORE querying any financial
  // ledger, arrears or student records. This also prevents expensive anonymous
  // requests masquerading as signed certificates.
  if (sigParam && q && !verifyClearanceSignature(organization.id, q, ay, term, sigParam)) {
    return (
      <div className="d-flex flex-column min-vh-100 bg-body-tertiary text-body">
        <PublicHeader organizationName={organization.name} />
        <main className="flex-grow-1 p-3 p-md-5 mx-auto w-100" style={{ maxWidth: '760px' }}>
          <div className="card border-danger bg-body shadow-sm p-4">
            <h1 className="h4 text-danger fw-bold">Invalid clearance certificate</h1>
            <p>The digital clearance certificate could not be verified. Request a fresh signed certificate from your authorized officer.</p>
            <Link href={`${basePath}/clearance`} className="btn btn-outline-secondary">Return to student clearance</Link>
          </div>
        </main>
      </div>
    );
  }

  // Private student inquiry is ALWAYS enforced in Production and Preview.
  // An identifier/email in an anonymous GET URL is never identity proof.
  // Only independently HMAC-signed clearance certificates retain public GET verification.
  if (!isOfficer && !(sigParam && q)) {
    // Clean legacy bookmarked ?q= URLs without echoing IDs into SSR HTML.
    if (q || sigParam) redirect(`${basePath}/clearance`);

    // Public payment proofs may target any still-open configured term. This
    // does not expose private student balances or change which term is active.
    const explicitlyOpenPrevious = await withOrganizationContextTransaction(organization.id, tx => tx.academicPeriodTransition.findMany({
      where: { organizationId: organization.id,
        status: { in: ["OpenForCollections", "Reopened"] },
        destinationAY: organization.activeAy, destinationTerm: organization.activeTerm },
      select: { sourceAY: true, sourceTerm: true },
    }));
    const publicOpenPeriods = [
      { ay: organization.activeAy, term: organization.activeTerm },
      ...explicitlyOpenPrevious.map(period => ({ ay: period.sourceAY, term: period.sourceTerm })),
    ].filter((period, index, rows) =>
      rows.findIndex(item => item.ay === period.ay && item.term === period.term) === index
    );
    const requestedPublicPeriod = (() => {
      try {
        const parsed = JSON.parse(String(resolvedSearch.collectionPeriod || ""));
        if (Array.isArray(parsed) && parsed.length === 2 &&
            typeof parsed[0] === "string" && typeof parsed[1] === "string") {
          return { ay: parsed[0], term: parsed[1] };
        }
      } catch { /* older bookmarks can still use ay/term */ }
      return resolvedSearch.ay && resolvedSearch.term
        ? { ay: resolvedSearch.ay, term: resolvedSearch.term } : null;
    })();
    const publicSelectedPeriod = (requestedPublicPeriod && publicOpenPeriods.find(period =>
      period.ay === requestedPublicPeriod.ay && period.term === requestedPublicPeriod.term
    )) || publicOpenPeriods.find(period =>
      period.ay === organization.activeAy && period.term === organization.activeTerm
    ) || { ay: organization.activeAy, term: organization.activeTerm };
    const publicPeriodUnavailable = Boolean(requestedPublicPeriod &&
      !publicOpenPeriods.some(period => period.ay === requestedPublicPeriod.ay && period.term === requestedPublicPeriod.term));
    const publicAY = publicSelectedPeriod.ay;
    const publicTerm = publicSelectedPeriod.term;

    // Preserve the existing public proof workflow; fee details are read only
    // from the selected open period's actual Fee Setup.
    const publicFeeSetups = await withOrganizationContextTransaction(organization.id, tx => tx.collectionSetup.findMany({
      where: {
        organizationId: organization.id,
        academicYear: publicAY,
        term: publicTerm,
      },
      orderBy: { name: 'asc' },
    }));
    const publicPackage = buildTermPackage(publicFeeSetups, publicTerm);
    const publicPackageRates = new Map<string, number>();
    for (const setup of publicFeeSetups) {
      if (!setup.isPackage || !Number.isFinite(Number(setup.amount)) || Number(setup.amount) <= 0) continue;
      publicPackageRates.set(setup.category, (publicPackageRates.get(setup.category) || 0) + money(moneyNumber(setup.amount)));
    }
    const publicFeeOptions = [
      ...Array.from(publicPackageRates, ([category, amount]) => ({
        category, name: 'Departmental Fee (Full Package)', amount,
      })),
      ...publicFeeSetups.filter(c => Number(c.amount) > 0).map(c => ({
        category: c.category, name: c.name, amount: money(moneyNumber(c.amount)),
      })),
    ];
    const publicPeriodClosed = await withOrganizationContextTransaction(organization.id, tx => isAcademicPeriodClosed(
      tx, organization.id, publicAY, publicTerm
    ));

    return (
      <div className="d-flex flex-column min-vh-100 bg-body-tertiary text-body">
        {!hasSession && <PublicHeader organizationName={organization.name} />}
        <main className="flex-grow-1 p-3 p-md-5 mx-auto w-100" style={{ maxWidth: '760px' }}>
          <StudentClearanceGuide department={cleanDepartment} />
          <div className="d-flex justify-content-end mt-2"><Link href="/support#student-clearance" className="small text-info text-decoration-none"><i className="bi bi-question-circle me-1" />CLEAR System Support</Link></div>
          <StudentClearanceInquiry
            department={cleanDepartment}
            organizationName={organization.name}
            academicYear={organization.activeAy}
            term={organization.activeTerm}
          />
          <div className="mt-4"><StudentEmailChange department={cleanDepartment} /></div>
          <div className="mt-4">
            <form method="get" className="card border-secondary p-3 mb-3">
              <label className="form-label small fw-semibold mb-1">Semester for this payment</label>
              <div className="d-flex flex-wrap gap-2">
                <select name="collectionPeriod" className="form-select flex-grow-1"
                  defaultValue={JSON.stringify([publicAY, publicTerm])}>
                  {publicOpenPeriods.map(period => {
                    const active = period.ay === organization.activeAy && period.term === organization.activeTerm;
                    return <option key={JSON.stringify([period.ay, period.term])}
                      value={JSON.stringify([period.ay, period.term])}>
                      {period.term} ({period.ay}){active ? " — Active term" : " — Previous term still open"}
                    </option>;
                  })}
                </select>
                <button type="submit" className="btn btn-outline-info">Choose Payment Term</button>
              </div>
              {publicPeriodUnavailable && <div className="small text-warning mt-2">
                That period is closed or unavailable for new payment proofs. The active term is selected instead.
              </div>}
              <small className="text-muted mt-2">Submit proof only for the fee and semester shown. A closed term cannot receive a new proof.</small>
            </form>
            <ClearanceClientView
              department={cleanDepartment}
              ay={publicAY}
              term={publicTerm}
              defaultStudentId=""
              defaultFullName=""
              defaultEmail=""
              feeOptions={publicFeeOptions}
              packageRate={publicPackage.total}
              closed={publicPeriodClosed}
            />
          </div>
        </main>
        {!hasSession && <DataPrivacyModal />}
      </div>
    );
  }

  // 🚀 SECURITY FIX (F30): Compute termPkg directly from collectionSetup without invoking internal treasury engine
  const collectionSetups = await withOrganizationContextTransaction(organization.id, tx => tx.collectionSetup.findMany({
    where: { organizationId: organization.id, academicYear: ay, term },
    orderBy: { name: 'asc' },
  }));

  const termPkg = buildTermPackage(collectionSetups, term);

  // Directory membership is not term enrollment. Require an explicit Enrolled
  // record for this tenant/AY/term before assessing the package or issuing QR.
  const termEnrolledRows = await withOrganizationContextTransaction(organization.id, tx => tx.enrollment.findMany({
    where: { organizationId: organization.id, academicYear: ay, term, enrollmentStatus: 'Enrolled' },
    select: { studentId: true },
  }));
  const termEnrolledStudentIds = new Set(termEnrolledRows.map((row) => row.studentId));

  const periodLedger = await withOrganizationContextTransaction(organization.id, tx => getPeriodLedger(tx, organization.id, ay, term));
  const isClosed = Boolean(periodLedger.activeRollover);
  // Historic debts are assessed records, not inferred fees for all prior years.
  const historicalDebts = await withOrganizationContextTransaction(organization.id, tx => listHistoricalDebts(tx, organization.id, ay, term));
  const historicalByStudent = new Map<string, HistoricalDebt[]>();
  for (const debt of historicalDebts) {
    const key = debt.studentId.trim().toLowerCase();
    historicalByStudent.set(key, [...(historicalByStudent.get(key) || []), debt]);
  }

  // Public proof options are derived from the real Fee Setup, not an
  // invented 'Other' fee. Package options are explicitly scoped by category.
  const packageRates = new Map<string, number>();
  for (const setup of collectionSetups) {
    if (!setup.isPackage || !Number.isFinite(Number(setup.amount)) || Number(setup.amount) <= 0) continue;
    packageRates.set(setup.category, (packageRates.get(setup.category) || 0) + money(moneyNumber(setup.amount)));
  }
  const feeOptions = [
    ...Array.from(packageRates, ([category, amount]) => ({
      category, name: 'Departmental Fee (Full Package)', amount,
    })),
    ...collectionSetups.filter(c => Number(c.amount) > 0).map(c => ({
      category: c.category, name: c.name, amount: money(moneyNumber(c.amount)),
    })),
  ];

  // Helper to evaluate a single student's live obligations
  const evaluateStudentObligations = (
    student: { id: string; studentId: string; fullName: string },
    collections: any[],
    penalties: any[],
    advances: any[],
    collectibles: any[] = []
  ) => {
    const unpaidItems: { category: string; itemDescription: string; balanceDue: number; hoursLate?: number }[] = [];
    const studentDbIdKey = String(student.id || '').trim().toLowerCase();
    const studentNumKey = String(student.studentId || '').trim().toLowerCase();
    const studentNameKey = String(student.fullName || '').trim().toLowerCase();

    const validCols = collections.filter((c) => !isVoidedCollection(c));

    // 🚀 FIX (F50): Match collections by Student CUID (`student.id`), Student ID Number (`student.studentId`), or Full Name
    const myCollections = validCols.filter((c) => {
      const cStudentId = String(c.studentId || '').trim().toLowerCase();
      const cStudentName = String(c.studentName || '').trim().toLowerCase();
      return (
        (cStudentId && (cStudentId === studentDbIdKey || cStudentId === studentNumKey)) ||
        (cStudentName && cStudentName === studentNameKey)
      );
    });

    const isPackageCollection = (desc: string) => {
      const descLower = desc.toLowerCase();
      return (
        termPkg.items.some((pi: any) => String(pi.name).trim().toLowerCase() === descLower) ||
        descLower.includes('package') ||
        descLower === 'departmental fee'
      );
    };

    const packagePaid = money(
      myCollections
        .filter((c) => isPackageCollection(String(c.itemDescription || '')))
        .reduce((sum, c) => sum + (Number(c.amountPaid) || 0), 0)
    );

    const remainingPkg = money(termPkg.total - packagePaid);
    if (termEnrolledStudentIds.has(student.id) && termPkg.total > 0 && remainingPkg > 0) {
      unpaidItems.push({
        category: 'Departmental Fee',
        itemDescription: 'Mandatory Package Balance',
        balanceDue: remainingPkg,
      });
    }

    // Group standalone items accurately by itemDescription
    const standaloneGroups = new Map<
      string,
      { category: string; assessed: number; paid: number; hasDue: boolean }
    >();
    for (const c of myCollections) {
      const desc = String(c.itemDescription || '').trim();
      if (!desc || isPackageCollection(desc) || /^Historical (Penalty|Collectible) \[/i.test(desc)) continue;
      // Cash OR remainder is not a second fee after linked community service.
      if (isCanonicalPenaltyReceipt(c, student, penalties)) continue;
      const key = desc.toLowerCase();
      const group = standaloneGroups.get(key) || {
        category: String(c.category || 'Assessment'),
        assessed: 0,
        paid: 0,
        hasDue: false,
      };
      group.assessed = Math.max(group.assessed, money(c.standardRate));
      group.paid = money(group.paid + money(c.amountPaid));
      if (money(c.balanceDue) > 0) group.hasDue = true;
      standaloneGroups.set(key, group);
    }

    standaloneGroups.forEach((group, key) => {
      const rem = money(group.assessed - group.paid);
      if (rem > 0) {
        const displayDesc =
          myCollections.find(
            (c) => String(c.itemDescription || '').trim().toLowerCase() === key
          )?.itemDescription || key;
        unpaidItems.push({
          category: group.category,
          itemDescription: displayDesc,
          balanceDue: rem,
        });
      }
    });

    // Keep each outstanding penalty as a separate obligation row. The helper
    // filters by this student and excludes settled, voided and cancelled fines.
    for (const penaltyItem of buildOutstandingPenaltyItems(student, penalties)) {
      unpaidItems.push({
        ...penaltyItem,
        balanceDue: money(penaltyItem.balanceDue),
      });
    }

    const myAdvances = advances.filter((ca) => {
      const req = String(ca.requestor || '').toLowerCase();
      const st = String(ca.status || '').toUpperCase();
      return (
        studentNumKey &&
        req.includes(studentNumKey) &&
        (st.includes('PENDING') || st.includes('UNLIQUIDATED')) &&
        !st.includes('CANCEL') &&
        !st.includes('VOID') &&
        !st.includes('LIQUIDATED')
      );
    });

    if (myAdvances.length > 0) {
      myAdvances.forEach((ca) =>
        unpaidItems.push({
          category: 'Cash Advance',
          itemDescription: `Unliquidated CA [${ca.advanceId}]`,
          balanceDue: money(ca.amountApproved),
        })
      );
    }

    const myCollectibles = collectibles.filter((due) => {
      if (!activeCollectibleDue(due)) return false;
      const marker = decodeStudentDue(due.status);
      return marker && marker.studentId.toLowerCase() === studentNumKey;
    });
    for (const due of myCollectibles) {
      const marker = decodeStudentDue(due.status);
      if (!marker) continue;
      // Replace duplicate item-level remainder derived from prior installment rows
      // with the linked collectible's authoritative unpaid balance.
      const existing = unpaidItems.findIndex((u) =>
        u.itemDescription.trim().toLowerCase() === marker.itemDescription.trim().toLowerCase());
      if (existing >= 0) unpaidItems.splice(existing, 1);
      unpaidItems.push({
        category: String(due.category || 'Collectible'),
        itemDescription: marker.itemDescription,
        balanceDue: money(due.balanceDue),
      });
    }
    // Historic penalty/collectible obligations survive rollover and academic-year changes.
    // Display originating period for officers; public view still reveals status only.
    for (const debt of historicalByStudent.get(studentNumKey) || []) {
      unpaidItems.push({
        category: `${debt.category} — Previous Period`,
        itemDescription: `${debt.itemDescription} (${debt.originTerm}, ${debt.originAY})`,
        balanceDue: money(debt.balanceDue),
        ...(debt.hoursLate !== undefined ? { hoursLate: debt.hoursLate } : {}),
      });
    }
    return unpaidItems;
  };

  // =========================================================================
  // 1. DIGITAL QR SIGNATURE VERIFICATION VIEW
  // =========================================================================
  if (sigParam && q) {
    const isCryptoValid = verifyClearanceSignature(organization.id, q, ay, term, sigParam);
    let isLiveCleared = false;
    let verifiedStudent: any = null;
    let liveUnpaid: { category: string; itemDescription: string; balanceDue: number; hoursLate?: number }[] = [];

    if (isCryptoValid) {
      // 🚀 SECURITY FIX (F49): Verify live database status so revoked/voided clearances cannot pass verification
      verifiedStudent = await withOrganizationContextTransaction(organization.id, tx => tx.student.findFirst({
        where: {
          organizationId: organization.id,
          studentId: { equals: q, mode: 'insensitive' },
        },
      }));

      if (verifiedStudent) {
        const [studentCols, studentPens, studentAdvs, studentDues] = await withOrganizationContextTransaction(organization.id, tx => Promise.all([
          tx.collection.findMany({
            where: {
              organizationId: organization.id,
              academicYear: ay,
              term,
              OR: [
                { studentId: verifiedStudent.id },
                { studentId: { equals: verifiedStudent.studentId, mode: 'insensitive' } },
                { studentName: { equals: verifiedStudent.fullName, mode: 'insensitive' } },
              ],
            },
          }),
          tx.penalty.findMany({
            where: {
              organizationId: organization.id,
              academicYear: ay,
              term,
              studentId: { equals: verifiedStudent.studentId, mode: 'insensitive' },
            },
          }),
          tx.cashAdvance.findMany({
            where: {
              organizationId: organization.id,
              academicYear: ay,
              term,
              requestor: { contains: verifiedStudent.studentId, mode: 'insensitive' },
            },
          }),
          tx.collectible.findMany({ where: { organizationId: organization.id, academicYear: ay, term } }),
        ]));

        liveUnpaid = evaluateStudentObligations(
          verifiedStudent,
          studentCols,
          studentPens,
          studentAdvs,
          studentDues
        );
        isLiveCleared = termEnrolledStudentIds.has(verifiedStudent.id) && liveUnpaid.length === 0;
      }
    }

    const isSignatureValid = isCryptoValid && isLiveCleared;
    const displayOrgName = formatOrgDisplayName(organization.name);

    return (
      <div className="d-flex flex-column min-vh-100 bg-body-tertiary text-body">
        {!hasSession && <PublicHeader organizationName={organization.name} />}
        <main className="flex-grow-1 p-3 p-md-5 w-100 d-flex align-items-center justify-content-center">
          <div className="card p-4 border-secondary text-center shadow-lg w-100 bg-body text-body" style={{ maxWidth: '550px' }}>
            <h4 className="text-info fw-bold mb-1">{displayOrgName}</h4>
            <small className="text-muted d-block mb-4">Centralized Liquidation of Expenses & Audit Records</small>

            {isSignatureValid ? (
              <>
                <div className="bg-success text-white p-3 rounded fw-bold fs-5 mb-4 shadow-sm">
                  <i className="bi bi-check-circle-fill me-2"></i>OFFICIAL CLEARANCE VALID
                </div>
                <table className="table table-sm table-borderless text-start text-body mb-4">
                  <tbody>
                    <tr className="border-bottom border-secondary">
                      <td className="text-muted py-2">Student ID:</td>
                      <td className="fw-bold text-info py-2">{verifiedStudent?.studentId || q}</td>
                    </tr>
                    {isOfficer && verifiedStudent?.fullName && (
                      <tr className="border-bottom border-secondary">
                        <td className="text-muted py-2">Student Name:</td>
                        <td className="fw-bold py-2">{verifiedStudent.fullName}</td>
                      </tr>
                    )}
                    <tr className="border-bottom border-secondary">
                      <td className="text-muted py-2">Academic Term:</td>
                      <td className="py-2">{term} ({ay})</td>
                    </tr>
                    <tr className="border-bottom border-secondary">
                      <td className="text-muted py-2">Verification Time:</td>
                      <td className="py-2">{formatInTimeZone(new Date(), 'Asia/Manila', 'MMM dd, yyyy - hh:mm a')}</td>
                    </tr>
                    <tr>
                      <td className="text-muted py-2">Crypto Hash:</td>
                      <td className="font-monospace text-muted small py-2">{sigParam.substring(0, 16)}...</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-success small fw-semibold m-0">
                  This certificate confirms no unpaid financial obligations for this student, including recorded previous-period arrears, at the verification time.
                </p>
              </>
            ) : (
              <div className="bg-danger text-white p-3 rounded fw-bold fs-5 mb-3 shadow-sm">
                <i className="bi bi-x-circle-fill me-2"></i>INVALID OR ON HOLD
                <p className="fs-6 fw-normal m-0 mt-2">
                  This clearance token is either invalid or active financial obligations were logged after issuance.
                </p>
                {/* Show itemized breakdown ONLY to authenticated officers */}
                {isOfficer && liveUnpaid.length > 0 && (
                  <div className="mt-3 p-3 bg-body text-body rounded text-start">
                    <h6 className="text-danger fw-bold small text-uppercase mb-2">
                      Officer View — Itemized Hold Breakdown:
                    </h6>
                    <ul className="list-group list-group-flush small">
                      {liveUnpaid.map((item, idx) => (
                        <li key={idx} className="list-group-item bg-transparent d-flex justify-content-between px-0 py-1">
                          <span>
                            <strong>{item.category}:</strong> {item.itemDescription}
                            {formatPenaltyDuration(item.hoursLate) ? (
                              <small className="d-block text-muted">Assessed duration: {formatPenaltyDuration(item.hoursLate)} late</small>
                            ) : null}
                          </span>
                          <span className="text-danger fw-bold">{fmt(item.balanceDue)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
        {!hasSession && <DataPrivacyModal />}
      </div>
    );
  }

  // =========================================================================
  // 2. OFFICER CLEARANCE DASHBOARD VIEW (SHOWS FULL ITEMIZED BREAKDOWN)
  // =========================================================================
  if (isOfficer && !(sigParam && q)) {
    const [allStudents, allCollections, allPenalties, allAdvances, allDues] = await withOrganizationContextTransaction(organization.id, tx => Promise.all([
      tx.student.findMany({ where: { organizationId: organization.id }, orderBy: { fullName: 'asc' } }),
      tx.collection.findMany({ where: { organizationId: organization.id, academicYear: ay, term } }),
      tx.penalty.findMany({ where: { organizationId: organization.id, academicYear: ay, term } }),
      tx.cashAdvance.findMany({ where: { organizationId: organization.id, academicYear: ay, term } }),
      tx.collectible.findMany({ where: { organizationId: organization.id, academicYear: ay, term } }),
    ]));

    const clearanceRoster = allStudents.map((student) => {
      const unpaidItems = evaluateStudentObligations(
        student,
        allCollections,
        allPenalties,
        allAdvances,
        allDues
      );

      return {
        studentId: student.studentId,
        fullName: student.fullName,
        email: student.email,
        isEnrolled: termEnrolledStudentIds.has(student.id),
        isCleared: termEnrolledStudentIds.has(student.id) && unpaidItems.length === 0,
        unpaidItems,
      };
    });

    // If officer also passed a direct `?q=...` query, find that student in the roster to highlight their itemized balance immediately
    const queriedStudent = q
      ? clearanceRoster.find(
          (s) =>
            s.studentId.toLowerCase() === q.toLowerCase() ||
            (s.email && s.email.toLowerCase() === q.toLowerCase()) ||
            s.fullName.toLowerCase().includes(q.toLowerCase())
        )
      : null;

    return (
      <div className="d-flex flex-column min-vh-100 bg-body-tertiary">
        <main className="flex-grow-1 p-3 p-md-5 mx-auto w-100" style={{ maxWidth: '1200px' }}>
          <div className="module card p-3 p-md-4 border-secondary shadow-sm h-100 bg-body text-body">
            <h5 className="text-info mb-3 fw-bold">
              <i className="bi bi-shield-check me-2"></i> Officer Clearance Dashboard
            </h5>

            {q && queriedStudent && (
              <div className="card p-3 border-info shadow-sm mb-4 bg-body-secondary">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <div>
                    <span className="badge bg-info text-dark me-2">OFFICER LOOKUP</span>
                    <strong className="text-info fs-5">{queriedStudent.fullName}</strong>{' '}
                    <span className="text-muted">({queriedStudent.studentId})</span>
                  </div>
                  <div className="d-flex flex-wrap gap-2">
                    {!queriedStudent.isCleared && <Link href={`${basePath}/collections/arrears?studentId=${encodeURIComponent(queriedStudent.studentId)}&ay=${encodeURIComponent(organization.activeAy || ay)}&term=${encodeURIComponent(organization.activeTerm || term)}`}
                      className="btn btn-sm btn-outline-info">Pay Previous-Period Arrears</Link>}
                    <Link href={`${basePath}/clearance${queryString}`} className="btn btn-sm btn-outline-secondary">Clear Filter</Link>
                  </div>
                </div>

                {queriedStudent.isCleared ? (
                  <div className="alert border-success bg-success bg-opacity-10 text-success py-3 mb-0 text-center">
                    <div className="fw-bold mb-2">
                      <i className="bi bi-patch-check-fill me-2"></i> CLEARED FOR SIGNING
                    </div>
                    <p className="small text-body mb-0">
                      Students obtain their own QR after completing the private email OTP check.
                      Scan the QR presented by the student with your phone camera to verify current
                      clearance validity. Confirm the presenter's identity separately.
                    </p>
                  </div>
                ) : (
                  <div className="mt-2">
                    <h6 className="text-danger fw-bold small text-uppercase mb-2">
                      <i className="bi bi-exclamation-triangle-fill me-1"></i> {queriedStudent.isEnrolled ? 'Clearance On Hold — Itemized Balance Breakdown:' : 'Not enrolled in this term — no automatic mandatory package fee'}
                    </h6>
                    <div className="table-responsive">
                      <table className="table table-sm table-bordered border-secondary mb-0 bg-body text-body">
                        <thead className="table-dark">
                          <tr>
                            <th>Category</th>
                            <th>Obligation / Item Description</th>
                            <th className="text-end">Balance Due</th>
                          </tr>
                        </thead>
                        <tbody>
                          {queriedStudent.unpaidItems.map((item, i) => (
                            <tr key={i}>
                              <td><span className="badge bg-secondary">{item.category}</span></td>
                              <td>{item.itemDescription}</td>
                              <td className="text-end text-danger fw-bold">{fmt(item.balanceDue)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="fw-bold">
                            <td colSpan={2} className="text-end">Total Arrears:</td>
                            <td className="text-end text-danger">
                              {fmt(queriedStudent.unpaidItems.reduce((s, x) => s + x.balanceDue, 0))}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            <ClearanceManager
              department={cleanDepartment}
              ay={ay}
              term={term}
              students={clearanceRoster}
              feeOptions={feeOptions}
              packageRate={termPkg.total}
              closed={isClosed}
            />
          </div>
        </main>
      </div>
    );
  }

  // All other paths fail closed; no legacy anonymous student-ID lookup remains.
  notFound();
}
