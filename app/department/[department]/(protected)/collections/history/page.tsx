import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireTabAccess } from "@/lib/permissions";
import ReceiptHistoryClient from "./ReceiptHistoryClient";
import { baseOfficialReceiptNumber, buildIssuedReceipts, filterIssuedReceipts } from "./receipt-grouping";
import { canPageDefaultReceiptHistory } from "@/lib/receipts/receipt-history-paging";
import { loadDefaultReceiptGroups } from "./paged-group-query";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Issued Receipt History | CLEAR System" };

const get = (v: string | undefined, max: number) => String(v || "").trim().slice(0, max);
const number = (v: string | undefined, fallback: number, max: number) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, max) : fallback;
};
function isoDate(v: string | undefined) {
  const value = get(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
    ? value : "";
}

type Search = {
  ay?: string; term?: string; q?: string; or?: string;
  status?: string; category?: string; description?: string;
  paymentType?: string; from?: string; to?: string;
  inconsistentOnly?: string; page?: string; size?: string;
};

export default async function ReceiptHistoryPage({
  params, searchParams,
}: {
  params: Promise<{ department: string }>;
  searchParams?: Promise<Search>;
}) {
  const { department } = await params;
  const slug = decodeURIComponent(department).trim().toLowerCase();
  await requireTabAccess("tab-payment", slug);
  const org = await prisma.organization.findUnique({
    where: { subdomain: slug },
    select: { id: true, activeAy: true, activeTerm: true },
  });
  if (!org) return <div className="alert alert-danger">Department not found.</div>;

  const query = searchParams ? await searchParams : {};
  const ay = query.ay === "all" ? "" : get(query.ay, 70) || org.activeAy || "";
  const term = query.term === "all" ? "" : get(query.term, 60) ||
    (query.ay === "all" ? "" : org.activeTerm || "");
  const q = get(query.q, 80);
  // Accept a package allocation suffix (e.g. OR-P02) as a search for the
  // complete issued receipt, never only one allocation from a package.
  const exactOr = baseOfficialReceiptNumber(get(query.or, 50));
  const status = ["all", "valid", "voided", "inconsistent"].includes(query.status || "")
    ? query.status! : "all";
  const category = get(query.category, 100);
  const description = get(query.description, 120);
  const paymentType = get(query.paymentType, 80);
  const from = isoDate(query.from);
  const to = isoDate(query.to);
  const inconsistentOnly = query.inconsistentOnly === "1";
  const pageSize = [10, 25, 50, 100].includes(Number(query.size)) ? Number(query.size) : 25;
  const requestedPage = number(query.page, 1, 100000);

  // Unfiltered history uses receipt-group-aware SQL pagination. Filtered audit
  // searches remain on the established canonical full-group reconciliation path.
  // The fast path is read-only and verifies every selected group's allocation
  // count before returning anything to the UI.
  const profile = process.env.CLEAR_PROFILE_RECEIPT_HISTORY === '1';
  const queryStartedAt = profile ? performance.now() : 0;
  const eligibleForGroupPaging = canPageDefaultReceiptHistory({
    ay, term, q, exactOr, status, category, description, paymentType,
    from, to, inconsistentOnly,
  });

  let paged = null;
  if (eligibleForGroupPaging) {
    try {
      paged = await loadDefaultReceiptGroups({
        organizationId: org.id, ay, term, requestedPage, pageSize,
      });
    } catch {
      // A failed optimization must never break this read-only audit page.
      // Avoid logging SQL, tenant identifiers, search data or receipt details.
      console.warn('[clear/receipt-history] group paging unavailable; using canonical fallback');
    }
  }

  const data = paged ?? await (async () => {
    const fallbackQueryStartedAt = profile ? performance.now() : 0;
    let receiptCandidates: string[] | null = null;
    if (q.length >= 3 && !exactOr) {
      const matching = await prisma.collection.findMany({
        where: {
          organizationId: org.id,
          ...(ay ? { academicYear: ay } : {}),
          ...(term ? { term } : {}),
          OR: [
            { studentName: { contains: q, mode: 'insensitive' } },
            { orNumber: { contains: q, mode: 'insensitive' } },
            { student: { is: { organizationId: org.id, studentId: {
              contains: q, mode: 'insensitive',
            } } } },
          ],
        },
        select: { orNumber: true },
        take: 151,
      });
      if (matching.length <= 150) {
        const bases = new Set(matching.map(row =>
          row.orNumber.trim().toUpperCase().replace(/-P\\d+$/i, '')));
        if (bases.size <= 60) receiptCandidates = [...bases];
      }
    }

    const allocationLines = await prisma.collection.findMany({
      where: {
        organizationId: org.id,
        ...(ay ? { academicYear: ay } : {}),
        ...(term ? { term } : {}),
        ...(exactOr ? { OR: [
          { orNumber: { equals: exactOr, mode: "insensitive" as const } },
          { orNumber: { startsWith: `${exactOr}-P`, mode: "insensitive" as const } },
        ] } : {}),
        ...(receiptCandidates !== null ? { OR: receiptCandidates.flatMap(base => [
          { orNumber: { equals: base, mode: "insensitive" as const } },
          { orNumber: { startsWith: `${base}-P`, mode: "insensitive" as const } },
        ]) } : {}),
      },
      orderBy: [{ timestamp: "desc" }, { id: "desc" }],
      select: {
        id: true, orNumber: true, studentId: true, studentName: true,
        student: { select: { studentId: true } },
        academicYear: true, term: true, date: true, timestamp: true,
        encodedBy: true, category: true, itemDescription: true,
        paymentType: true, status: true, amountPaid: true,
      },
    });
    const dbDurationMs = profile ? performance.now() - fallbackQueryStartedAt : 0;
    const groupingStartedAt = profile ? performance.now() : 0;

    // Inspect historical money as recorded. Unsafe legacy precision remains
    // visible as Inconsistent; no rounding, repair or financial write occurs.
    const grouped = buildIssuedReceipts(allocationLines);
    const categories = [...new Set(grouped.flatMap(receipt => receipt.categories))].sort();
    const paymentTypes = [...new Set(grouped.flatMap(receipt => receipt.paymentTypes))].sort();
    const matched = filterIssuedReceipts(grouped, {
      q, exactOr, status, category, description, paymentType,
      from, to, inconsistentOnly,
    });
    const total = matched.length;
    const maxPage = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, maxPage);
    const receipts = matched.slice((page - 1) * pageSize, page * pageSize);
    return {
      receipts, categories, paymentTypes, page, maxPage, total,
      allocationCount: allocationLines.length,
      receiptGroupCount: grouped.length,
      dbDurationMs,
      groupingDurationMs: profile ? performance.now() - groupingStartedAt : 0,
    };
  })();

  const { receipts, categories, paymentTypes, total, page, maxPage } = data;
  const queryDurationMs = data.dbDurationMs;
  const groupingDurationMs = data.groupingDurationMs;

  if (profile) {
    console.info('[clear/perf/receipt-history]', {
      dbMs: Math.round(queryDurationMs),
      groupingMs: Math.round(groupingDurationMs),
      allocationLines: data.allocationCount,
      receiptGroups: data.receiptGroupCount,
      resultGroups: total,
      pageSize,
      pagedGroupQuery: paged !== null,
    });
  }

  const receiptNumbers = receipts.map(row => row.orNumber);
  const retryableRows = receiptNumbers.length ? await prisma.digitalReceiptDelivery.findMany({
    where: { organizationId: org.id, referenceNo: { in: receiptNumbers },
      documentType: "Official Payment Receipt",
      status: { in: ["Failed", "Pending", "Sending"] }, attempts: { gt: 0 } },
    select: { referenceNo: true }, distinct: ["referenceNo"],
  }) : [];
  const retryableReceiptNumbers = retryableRows.map(row => row.referenceNo);
  if (profile) {
    console.info('[clear/perf/receipt-history]', {
      dbMs: Math.round(queryDurationMs),
      groupingMs: Math.round(performance.now() - groupingStartedAt),
      allocationLines: allocationLines.length,
      receiptGroups: grouped.length,
      resultGroups: total,
      pageSize,
      narrowed: Boolean(exactOr || receiptCandidates !== null),
    });
  }

  return (
    <section className="module card shadow-sm border-secondary p-3 p-md-4">
      <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap mb-3">
        <div>
          <h4 className="text-accent mb-1"><i className="bi bi-receipt me-2"/>Collections Receipt History</h4>
          <div className="small text-muted">
            One row per issued official receipt, including legacy and current package allocations.
          </div>
        </div>
        <Link className="btn btn-outline-secondary btn-sm"
          href={`/department/${encodeURIComponent(slug)}/collections?ay=${encodeURIComponent(ay || org.activeAy || "")}&term=${encodeURIComponent(term || org.activeTerm || "")}`}>
          <i className="bi bi-arrow-left me-1"/>Collections
        </Link>
      </div>
      <ReceiptHistoryClient
        key={JSON.stringify([ay,term,q,exactOr,status,category,description,paymentType,from,to,inconsistentOnly,page,pageSize])}
        department={slug} receipts={receipts} retryableReceiptNumbers={retryableReceiptNumbers} q={q} exactOr={exactOr}
        ay={ay} term={term} statusFilter={status}
        category={category} description={description} paymentType={paymentType}
        from={from} to={to} inconsistentOnly={inconsistentOnly}
        categories={categories} paymentTypes={paymentTypes}
        page={page} pageSize={pageSize} total={total} maxPage={maxPage}
      />
    </section>
  );
}
