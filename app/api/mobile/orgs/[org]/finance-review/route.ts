// GET /api/mobile/orgs/:org/finance-review?kind=penalties|advances|liquidations|collections
// Recent, current-period financial REVIEW ONLY. All four categories independently
// require the corresponding live server-side officer permission for the tenant.
// This endpoint never allocates ORs, settles fines, approves, liquidates or posts.
import { withOrganizationContextTransaction } from '@/lib/tenant-context';
import { ApiFailure, handler, preflight } from '@/lib/mobile/http';
import { requireMobileOfficer } from '@/lib/mobile/session';
import { toCentavos } from '@/lib/mobile/serialize';

// Financial reads must never silently display a missing source amount as zero.
// Exact money conversion errors are treated as a sanitized, read-only 422.
function readOnlyCentavos(value: Parameters<typeof toCentavos>[0]): number {
  if (value == null) {
    throw new ApiFailure(422, 'financial_data_review', 'This financial record requires review. No amount was changed.');
  }
  try {
    return toCentavos(value);
  } catch {
    throw new ApiFailure(422, 'financial_data_review', 'This financial record requires review. No amount was changed.');
  }
}

type Ctx = { params: Promise<{ org: string }> };
type Kind = 'penalties' | 'advances' | 'liquidations' | 'collections';
const PERMISSION: Readonly<Record<Kind, string>> = {
  penalties: 'tab-penalties',
  advances: 'tab-advances',
  liquidations: 'tab-audit',
  collections: 'tab-payment',
};
const PAGE_LIMIT = 40;
type Cursor = { v: 1; org: string; ay: string; term: string; kind: Kind; at: string; id: string };
function parseCursor(raw: string | null, org: string, ay: string, term: string, kind: Kind): Cursor | null {
  if (raw === null) return null;
  if (!raw || raw.length > 1100 || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    throw new ApiFailure(400, 'invalid_cursor', 'Finance cursor is invalid. Refresh the list.');
  }
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    if (Buffer.from(JSON.stringify(value)).toString('base64url') !== raw ||
        value.v !== 1 || value.org !== org || value.ay !== ay || value.term !== term ||
        value.kind !== kind || typeof value.at !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.at) ||
        !Number.isFinite(Date.parse(value.at)) || new Date(value.at).toISOString() !== value.at ||
        typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(value.id)) {
      throw Error('Mismatched or malformed cursor');
    }
    return value as Cursor;
  } catch {
    throw new ApiFailure(400, 'invalid_cursor', 'Finance cursor is invalid or expired. Refresh the list.');
  }
}
export const dynamic = 'force-dynamic';

export const GET = handler(async (req: Request, { params }: Ctx) => {
  const query = new URL(req.url).searchParams;
  const kind = query.get('kind');
  if (!kind || !Object.prototype.hasOwnProperty.call(PERMISSION, kind)) {
    throw new ApiFailure(400, 'invalid', 'Choose penalties, advances, liquidations or collections.');
  }
  const mode = kind as Kind;
  const rawLimit = query.get('limit') ?? '20';
  if (!/^[1-9]\d*$/.test(rawLimit) || Number(rawLimit) > PAGE_LIMIT) {
    throw new ApiFailure(400, 'invalid', 'Limit must be between 1 and 40.');
  }
  const limit = Number(rawLimit);
  const { org: slug } = await params;
  // Crucial: authorization precedes any financial record query.
  const { org } = await requireMobileOfficer(req, slug, PERMISSION[mode]);
  const where = { organizationId: org.id, academicYear: org.activeAy, term: org.activeTerm };
  const take = limit + 1;
  const cursor = parseCursor(query.get('cursor'), org.id, org.activeAy, org.activeTerm, mode);
  // All rows come from the web's canonical financial tables. Collection rows
  // remain allocations, never complete official-receipt totals.
  const pageWhere = (field: 'date' | 'dateIssued' | 'timestamp') =>
    cursor ? { ...where, OR: [
      { [field]: { lt: new Date(cursor.at) } },
      { [field]: new Date(cursor.at), id: { lt: cursor.id } },
    ] } : where;
  const finish = <T extends { id: string }>(rows: T[], when: (item: T) => Date) => {
    const page = rows.slice(0, limit);
    const hasMore = rows.length > limit;
    const last = page[page.length - 1];
    const nextCursor = hasMore && last ? Buffer.from(JSON.stringify({
      v: 1, org: org.id, ay: org.activeAy, term: org.activeTerm,
      kind: mode, at: when(last).toISOString(), id: last.id,
    } satisfies Cursor)).toString('base64url') : null;
    return { page, hasMore, nextCursor };
  };

  if (mode === 'penalties') {
    const rows = await withOrganizationContextTransaction(org.id, tx => tx.penalty.findMany({
      where: pageWhere('date'), orderBy: [{ date: 'desc' }, { id: 'desc' }], take,
      select: { id: true, penaltyId: true, studentName: true, activity: true,
        fineAmount: true, status: true, date: true },
    }));
    const paged = finish(rows, row => row.date);
    return {
      kind: mode, scope: 'active_period', ay: org.activeAy, term: org.activeTerm,
      limit, hasMore: paged.hasMore, nextCursor: paged.nextCursor, amountMeaning: 'Remaining penalty balance',
      entries: paged.page.map(p => ({
        id: p.id, reference: p.penaltyId, title: p.studentName,
        subtitle: p.activity, status: p.status,
        amountCentavos: readOnlyCentavos(p.fineAmount),
        when: p.date.toISOString(),
      })),
    };
  }

  if (mode === 'advances') {
    const rows = await withOrganizationContextTransaction(org.id, tx => tx.cashAdvance.findMany({
      where: pageWhere('dateIssued'), orderBy: [{ dateIssued: 'desc' }, { id: 'desc' }], take,
      select: { id: true, advanceId: true, requestor: true, purpose: true,
        fundSource: true, amountApproved: true, status: true, dateIssued: true },
    }));
    const paged = finish(rows, row => row.dateIssued);
    return {
      kind: mode, scope: 'active_period', ay: org.activeAy, term: org.activeTerm,
      limit, hasMore: paged.hasMore, nextCursor: paged.nextCursor, amountMeaning: 'Original approved advance (not current outstanding)',
      entries: paged.page.map(a => ({
        id: a.id, reference: a.advanceId, title: a.requestor,
        subtitle: [a.fundSource, a.purpose].filter(Boolean).join(' · '),
        status: a.status, amountCentavos: readOnlyCentavos(a.amountApproved),
        when: a.dateIssued.toISOString(),
      })),
    };
  }

  if (mode === 'liquidations') {
    const rows = await withOrganizationContextTransaction(org.id, tx => tx.audit.findMany({
      where: pageWhere('date'), orderBy: [{ date: 'desc' }, { id: 'desc' }], take,
      select: { id: true, auditId: true, referenceCaId: true, requestor: true,
        fundSource: true, totalExpense: true, status: true, date: true },
    }));
    const paged = finish(rows, row => row.date);
    return {
      kind: mode, scope: 'active_period', ay: org.activeAy, term: org.activeTerm,
      limit, hasMore: paged.hasMore, nextCursor: paged.nextCursor, amountMeaning: 'Recorded liquidation expense',
      entries: paged.page.map(a => ({
        id: a.id, reference: a.auditId, title: a.requestor,
        subtitle: [a.referenceCaId, a.fundSource].filter(Boolean).join(' · '),
        status: a.status, amountCentavos: readOnlyCentavos(a.totalExpense),
        when: a.date.toISOString(),
      })),
    };
  }

  // Collection rows are allocation lines, NOT one row per official receipt.
  // NEVER sum or count these as completed receipts; full canonical grouped
  // Receipt History is available through separately authenticated secure web.
  const rows = await withOrganizationContextTransaction(org.id, tx => tx.collection.findMany({
    where: pageWhere('timestamp'), orderBy: [{ timestamp: 'desc' }, { id: 'desc' }], take,
    select: { id: true, orNumber: true, studentName: true, itemDescription: true,
      category: true, amountPaid: true, status: true, timestamp: true },
  }));
  const paged = finish(rows, row => row.timestamp);
  return {
    kind: mode, scope: 'active_period', ay: org.activeAy, term: org.activeTerm,
    limit, hasMore: paged.hasMore, nextCursor: paged.nextCursor,
    amountMeaning: 'Individual receipt allocation line (not full OR total)',
    entries: paged.page.map(c => ({
      id: c.id, reference: c.orNumber, title: c.studentName,
      subtitle: [c.category, c.itemDescription].filter(Boolean).join(' · '),
      status: c.status, amountCentavos: readOnlyCentavos(c.amountPaid),
      when: c.timestamp.toISOString(),
    })),
  };
});
export const OPTIONS = preflight;
