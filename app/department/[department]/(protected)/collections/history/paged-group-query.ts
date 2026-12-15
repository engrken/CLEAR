import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  baseOfficialReceiptNumber,
  buildIssuedReceipts,
  type IssuedReceipt,
} from "./receipt-grouping";
import {
  markCrossPeriodReceiptReuse,
  receiptGroupKey,
} from "@/lib/receipts/receipt-history-paging";

type GroupPageRow = {
  total: bigint | number;
  page: bigint | number;
  max_page: bigint | number;
  academicYear: string | null;
  term: string | null;
  base: string | null;
  allocation_count: bigint | number | null;
  period_count: bigint | number | null;
  categories: string[] | null;
  payment_types: string[] | null;
};

export type PagedReceiptGroups = {
  receipts: IssuedReceipt[];
  categories: string[];
  paymentTypes: string[];
  page: number;
  maxPage: number;
  total: number;
  allocationCount: number;
  receiptGroupCount: number;
  dbDurationMs: number;
  groupingDurationMs: number;
};

function safeInteger(value: bigint | number | null): number | null {
  if (value === null) return null;
  const numeric = typeof value === "bigint" ? Number(value) : value;
  return Number.isSafeInteger(numeric) && numeric >= 0 ? numeric : null;
}

/**
 * Read-only SQL pagination over complete official receipt groups.
 *
 * Group identity is Academic Year + Term + normalized base OR. The materialized
 * tenant-wide group CTE also counts period reuse for each base OR, even when a
 * duplicate is outside the requested page or selected period. Every allocation
 * belonging to each selected group is then loaded under the same RepeatableRead
 * snapshot and reconciled by the canonical TypeScript function.
 */
export async function loadDefaultReceiptGroups(input: {
  organizationId: string;
  ay: string;
  term: string;
  requestedPage: number;
  pageSize: number;
}): Promise<PagedReceiptGroups | null> {
  const { organizationId, ay, term, requestedPage, pageSize } = input;
  if (!organizationId || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
      !Number.isSafeInteger(requestedPage) || requestedPage < 1) return null;

  return prisma.$transaction(async tx => {
    const databaseStartedAt = performance.now();

    // One tenant scan and one grouping CTE provide total count, current page,
    // filter dropdown values, and cross-period collision counts.
    const pageRows = await tx.$queryRaw<GroupPageRow[]>`
      WITH receipt_group_rows AS MATERIALIZED (
        SELECT
          "academicYear",
          "term",
          UPPER(REGEXP_REPLACE(BTRIM("orNumber"), '-P[0-9]+$', '', 'i')) AS base,
          MAX("timestamp") AS latest_timestamp,
          COUNT(*)::bigint AS allocation_count,
          ARRAY_REMOVE(ARRAY_AGG(DISTINCT "category"), NULL) AS categories,
          ARRAY_REMOVE(ARRAY_AGG(DISTINCT "paymentType"), NULL) AS payment_types
        FROM "Collection"
        WHERE "organizationId" = ${organizationId}
        GROUP BY
          "academicYear",
          "term",
          UPPER(REGEXP_REPLACE(BTRIM("orNumber"), '-P[0-9]+$', '', 'i'))
      ),
      tenant_receipt_groups AS MATERIALIZED (
        SELECT
          receipt_group_rows.*,
          COUNT(*) OVER (PARTITION BY base)::bigint AS period_count
        FROM receipt_group_rows
      ),
      filtered_groups AS MATERIALIZED (
        SELECT *
        FROM tenant_receipt_groups
        WHERE (${ay} = '' OR "academicYear" = ${ay})
          AND (${term} = '' OR "term" = ${term})
      ),
      facets AS (
        SELECT
          COALESCE(ARRAY(
            SELECT DISTINCT category_values.value
            FROM filtered_groups AS fg
            CROSS JOIN LATERAL unnest(fg.categories) AS category_values(value)
            WHERE category_values.value IS NOT NULL
            ORDER BY category_values.value
          ), ARRAY[]::text[]) AS categories,
          COALESCE(ARRAY(
            SELECT DISTINCT payment_values.value
            FROM filtered_groups AS fg
            CROSS JOIN LATERAL unnest(fg.payment_types) AS payment_values(value)
            WHERE payment_values.value IS NOT NULL
            ORDER BY payment_values.value
          ), ARRAY[]::text[]) AS payment_types
      ),
      totals AS (
        SELECT COUNT(*)::bigint AS total FROM filtered_groups
      ),
      page_info AS (
        SELECT
          total,
          GREATEST(1::bigint, CEIL(total::numeric / ${pageSize})::bigint) AS max_page,
          LEAST(
            ${requestedPage}::bigint,
            GREATEST(1::bigint, CEIL(total::numeric / ${pageSize})::bigint)
          ) AS page
        FROM totals
      ),
      paged_groups AS (
        SELECT
          "academicYear",
          "term",
          base,
          allocation_count,
          period_count,
          latest_timestamp
        FROM filtered_groups
        ORDER BY latest_timestamp DESC NULLS LAST,
          "academicYear" DESC,
          "term" DESC,
          base ASC
        LIMIT ${pageSize}
        OFFSET ((SELECT page FROM page_info) - 1) * ${pageSize}
      )
      SELECT
        page_info.total,
        page_info.page,
        page_info.max_page,
        paged_groups."academicYear",
        paged_groups."term",
        paged_groups.base,
        paged_groups.allocation_count,
        paged_groups.period_count,
        facets.categories,
        facets.payment_types
      FROM page_info
      CROSS JOIN facets
      LEFT JOIN paged_groups ON TRUE
      ORDER BY paged_groups.latest_timestamp DESC NULLS LAST,
        paged_groups."academicYear" DESC,
        paged_groups."term" DESC,
        paged_groups.base ASC
    `;

    if (!pageRows.length) return null;
    const first = pageRows[0];
    const total = safeInteger(first.total);
    const page = safeInteger(first.page);
    const maxPage = safeInteger(first.max_page);
    if (total === null || page === null || maxPage === null || maxPage < 1 || page < 1) return null;

    const groups = pageRows.filter((row): row is GroupPageRow & {
      academicYear: string;
      term: string;
      base: string;
      allocation_count: bigint | number;
      period_count: bigint | number;
    } => row.base !== null && row.academicYear !== null && row.term !== null &&
      row.allocation_count !== null && row.period_count !== null);

    const expectedGroups = Math.min(pageSize, Math.max(0, total - ((page - 1) * pageSize)));
    if (groups.length !== expectedGroups) return null;

    const expectedAllocationCounts = new Map<string, number>();
    for (const group of groups) {
      const count = safeInteger(group.allocation_count);
      const key = receiptGroupKey(group.academicYear, group.term, group.base);
      if (count === null || count < 1 || expectedAllocationCounts.has(key)) return null;
      expectedAllocationCounts.set(key, count);
    }

    const allocationLines = groups.length ? await tx.collection.findMany({
      where: {
        organizationId,
        OR: groups.map(group => ({
          academicYear: group.academicYear,
          term: group.term,
          OR: [
            { orNumber: { equals: group.base, mode: "insensitive" as const } },
            { orNumber: { startsWith: group.base + "-P", mode: "insensitive" as const } },
          ],
        })),
      },
      orderBy: [{ timestamp: "desc" }, { id: "desc" }],
      select: {
        id: true, orNumber: true, studentId: true, studentName: true,
        student: { select: { studentId: true } },
        academicYear: true, term: true, date: true, timestamp: true,
        encodedBy: true, category: true, itemDescription: true,
        paymentType: true, status: true, amountPaid: true,
      },
    }) : [];
    const dbDurationMs = performance.now() - databaseStartedAt;

    // The prefix lookup can also find malformed values such as -PXYZ. Keep
    // only exact canonical group keys and require the allocation count from
    // SQL to match what Prisma returned. Any mismatch falls back to the
    // unchanged canonical full-history path instead of showing partial money.
    const wantedKeys = new Set(expectedAllocationCounts.keys());
    const exactLines = allocationLines.filter(line =>
      wantedKeys.has(receiptGroupKey(line.academicYear, line.term,
        baseOfficialReceiptNumber(line.orNumber))));
    const actualAllocationCounts = new Map<string, number>();
    for (const line of exactLines) {
      const key = receiptGroupKey(line.academicYear, line.term,
        baseOfficialReceiptNumber(line.orNumber));
      actualAllocationCounts.set(key, (actualAllocationCounts.get(key) ?? 0) + 1);
    }
    for (const [key, expected] of expectedAllocationCounts) {
      if (actualAllocationCounts.get(key) !== expected) return null;
    }

    const groupingStartedAt = performance.now();
    const grouped = buildIssuedReceipts(exactLines);
    const byKey = new Map<string, IssuedReceipt>(grouped.map(receipt => [receipt.key, receipt] as const));
    const ordered = groups.map(group =>
      byKey.get(receiptGroupKey(group.academicYear, group.term, group.base))
    );
    if (ordered.some(receipt => !receipt) || ordered.length !== groups.length) return null;

    const reusedBases = groups
      .filter(group => Number(group.period_count) > 1)
      .map(group => group.base);
    const receipts = markCrossPeriodReceiptReuse(ordered as IssuedReceipt[], reusedBases);
    const groupingDurationMs = performance.now() - groupingStartedAt;

    return {
      receipts,
      categories: first.categories ?? [],
      paymentTypes: first.payment_types ?? [],
      page,
      maxPage,
      total,
      allocationCount: exactLines.length,
      receiptGroupCount: receipts.length,
      dbDurationMs,
      groupingDurationMs,
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    maxWait: 5000,
    timeout: 15000,
  });
}
