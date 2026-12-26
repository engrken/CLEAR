import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export type PenaltyClearanceTransaction = {
  date: string;
  method: string;
  amount: number;
  minutesRendered: number;
  status: "recorded" | "reversed" | "voided" | "historical";
  accountingAY: string;
  accountingTerm: string;
  receiptNumber?: string;
  balanceBefore?: number;
  balanceAfter?: number;
};

export type PenaltyClearanceHistoryItem = {
  penaltyId: string;
  label: string;
  penaltyType: string;
  assessedDate: string;
  assessedAmount: number;
  hoursLate?: number;
  academicYear: string;
  term: string;
  currentStatus: string;
  transactions: PenaltyClearanceTransaction[];
};

export type UnlinkedPenaltyReceipt = {
  date: string;
  receiptNumber: string;
  amount: number;
  description: string;
  category: string;
  status: "recorded" | "voided";
  accountingAY: string;
  accountingTerm: string;
};

export type PenaltyClearanceHistory = {
  penalties: PenaltyClearanceHistoryItem[];
  /** Receipts categorized as penalty/fine but not explicitly linked to a penalty. */
  unlinkedReceipts: UnlinkedPenaltyReceipt[];
};

function receiptStatus(status: unknown, paymentType: unknown): "recorded" | "voided" {
  return /VOID|CANCEL/i.test(`${String(status || "")} ${String(paymentType || "")}`)
    ? "voided"
    : "recorded";
}

/**
 * Read-only, tenant- and student-scoped history of actual penalty settlements.
 * Cash history is matched by structured event/receipt links or the established
 * machine-readable legacy penalty reference. Ambiguous receipts stay unlinked.
 */
export async function loadPenaltyClearanceHistory(
  organizationId: string,
  studentDbId: string,
  studentId: string,
  db: Pick<Prisma.TransactionClient, "penalty" | "penaltySettlementEvent" | "collection" | "arrearPaymentLink" | "systemLog"> = prisma,
): Promise<PenaltyClearanceHistory> {
  const penalties = await db.penalty.findMany({
    where: {
      organizationId,
      OR: [
        { studentId: { equals: studentId, mode: "insensitive" } },
        { studentId: studentDbId },
      ],
    },
    select: {
      id: true, penaltyId: true, activity: true, penaltyType: true,
      date: true, assessedAmount: true, hoursLate: true, ratePerHour: true,
      academicYear: true, term: true, status: true,
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });

  const penaltyIds = penalties.map(p => p.id);
  const references = penalties.map(p => p.penaltyId);
  const penaltyByReference = new Map(penalties.map(p => [p.penaltyId.toLowerCase(), p]));

  const [events, receiptRows, arrearLinks, serviceLogs, unlinkedRows] = await Promise.all([
    db.penaltySettlementEvent.findMany({
      where: { organizationId, penaltyRecordId: { in: penaltyIds } },
      include: { receipt: { select: { orNumber: true, status: true, paymentType: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.collection.findMany({
      where: {
        organizationId,
        OR: references.map(reference => ({
          itemDescription: { startsWith: `Penalty Fine [${reference}]:` },
        })),
      },
      select: {
        id: true, itemDescription: true, orNumber: true, amountPaid: true,
        date: true, status: true, paymentType: true, academicYear: true, term: true,
      },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),
    db.arrearPaymentLink.findMany({
      where: { organizationId, obligationType: "penalty", obligationId: { in: penaltyIds } },
      include: {
        receipt: {
          select: {
            id: true, orNumber: true, amountPaid: true, date: true,
            status: true, paymentType: true, academicYear: true, term: true,
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.systemLog.findMany({
      where: {
        organizationId,
        action: "SETTLE_PENALTY_SERVICE",
        OR: references.map(reference => ({ details: { contains: reference } })),
      },
      orderBy: [{ timestamp: "asc" }, { id: "asc" }],
      select: { id: true, timestamp: true, details: true },
    }),
    db.collection.findMany({
      where: {
        organizationId,
        AND: [
          {
            OR: [
              { studentId: studentDbId },
              { studentId: { equals: studentId, mode: "insensitive" } },
            ],
          },
          { penaltySettlementEvents: { none: {} } },
          { arrearPaymentLinks: { none: {} } },
          {
            OR: [
              { category: { contains: "penalty", mode: "insensitive" } },
              { itemDescription: { contains: "penalty", mode: "insensitive" } },
              { itemDescription: { contains: "fine", mode: "insensitive" } },
            ],
          },
        ],
      },
      select: {
        id: true, date: true, orNumber: true, amountPaid: true,
        itemDescription: true, category: true, status: true, paymentType: true,
        academicYear: true, term: true,
      },
      orderBy: [{ date: "desc" }, { id: "asc" }],
    }),
  ]);

  const transactionsByPenalty = new Map<string, PenaltyClearanceTransaction[]>(
    penaltyIds.map(id => [id, []]),
  );
  // Deduplicate by penalty+receipt, not receipt alone: one official receipt
  // may allocate payments to multiple previous-period penalties.
  const linkedPenaltyReceiptPairs = new Set<string>();
  const receiptPairKey = (penaltyRecordId: string, receiptId: string) =>
    `${penaltyRecordId}:${receiptId}`;
  const usedReceiptIds = new Set<string>();

  for (const event of events) {
    const rows = transactionsByPenalty.get(event.penaltyRecordId);
    if (!rows) continue;
    const method = String(event.method || "").toUpperCase();
    const receipt = event.receipt;
    const isReversal = /REVERSAL/.test(method);
    const status = isReversal
      ? "reversed"
      : receipt
        ? receiptStatus(receipt.status, receipt.paymentType)
        : "recorded";
    rows.push({
      date: event.createdAt.toISOString(),
      method,
      amount: Number(event.amount),
      minutesRendered: Number(event.minutesRendered || 0),
      status,
      accountingAY: event.accountingAY,
      accountingTerm: event.accountingTerm,
      ...(receipt?.orNumber ? { receiptNumber: receipt.orNumber } : {}),
      balanceBefore: Number(event.balanceBefore),
      balanceAfter: Number(event.balanceAfter),
    });
    if (event.receiptId) {
      usedReceiptIds.add(event.receiptId);
      linkedPenaltyReceiptPairs.add(receiptPairKey(event.penaltyRecordId, event.receiptId));
    }
  }

  for (const receipt of receiptRows) {
    const match = receipt.itemDescription.match(/^Penalty Fine\s*\[([^\]]+)\]:/i);
    const penalty = match ? penaltyByReference.get(match[1].toLowerCase()) : undefined;
    if (!penalty) continue;
    const pair = receiptPairKey(penalty.id, receipt.id);
    if (linkedPenaltyReceiptPairs.has(pair)) {
      usedReceiptIds.add(receipt.id);
      continue;
    }
    transactionsByPenalty.get(penalty.id)?.push({
      date: receipt.date.toISOString(),
      method: "LEGACY_CASH",
      amount: Number(receipt.amountPaid),
      minutesRendered: 0,
      status: receiptStatus(receipt.status, receipt.paymentType) === "voided" ? "voided" : "historical",
      accountingAY: receipt.academicYear,
      accountingTerm: receipt.term,
      receiptNumber: receipt.orNumber,
    });
    linkedPenaltyReceiptPairs.add(pair);
    usedReceiptIds.add(receipt.id);
  }

  for (const link of arrearLinks) {
    const pair = receiptPairKey(link.obligationId, link.receiptId);
    if (linkedPenaltyReceiptPairs.has(pair)) {
      usedReceiptIds.add(link.receiptId);
      continue;
    }
    const receipt = link.receipt;
    transactionsByPenalty.get(link.obligationId)?.push({
      date: receipt.date.toISOString(),
      method: "LEGACY_ARREAR_CASH",
      amount: Number(link.amount),
      minutesRendered: 0,
      status: receiptStatus(receipt.status, receipt.paymentType) === "voided" ? "voided" : "historical",
      accountingAY: receipt.academicYear,
      accountingTerm: receipt.term,
      receiptNumber: receipt.orNumber,
    });
    linkedPenaltyReceiptPairs.add(pair);
    usedReceiptIds.add(link.receiptId);
  }

  for (const log of serviceLogs) {
    const match = String(log.details || "").match(/^(PEN-[A-Fa-f0-9-]+):\s*(\d+) minutes rendered;.*?credit ₱([0-9,.]+)/);
    if (!match) continue;
    const penalty = penaltyByReference.get(match[1].toLowerCase());
    if (!penalty) continue;
    const credit = Number(match[3].replace(/,/g, ""));
    const alreadyStructured = events.some(event =>
      event.penaltyRecordId === penalty.id &&
      event.method === "COMMUNITY_SERVICE" &&
      Math.abs(Number(event.amount) - credit) < 0.005 &&
      Math.abs(event.createdAt.getTime() - log.timestamp.getTime()) < 120000,
    );
    if (alreadyStructured) continue;
    transactionsByPenalty.get(penalty.id)?.push({
      date: log.timestamp.toISOString(),
      method: "LEGACY_SERVICE",
      amount: credit,
      minutesRendered: Number(match[2]),
      status: "historical",
      accountingAY: penalty.academicYear,
      accountingTerm: penalty.term,
    });
  }

  const historyItems: PenaltyClearanceHistoryItem[] = [];
  for (const penalty of penalties) {
    const transactions = (transactionsByPenalty.get(penalty.id) || [])
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!transactions.length) continue;
    historyItems.push({
      penaltyId: penalty.penaltyId,
      label: penalty.activity,
      penaltyType: penalty.penaltyType,
      assessedDate: penalty.date.toISOString(),
      assessedAmount: Number(penalty.assessedAmount ?? (Number(penalty.hoursLate) * Number(penalty.ratePerHour))),
      ...(Number(penalty.hoursLate) > 0 ? { hoursLate: Number(penalty.hoursLate) } : {}),
      academicYear: penalty.academicYear,
      term: penalty.term,
      currentStatus: penalty.status,
      transactions,
    });
  }

  // Only receipts actually linked by a structured event or a resolved
  // penalty/reference pair are suppressed from the unlinked evidence list.
  const explicitlyLinkedReceiptIds = usedReceiptIds;
  const unlinkedReceipts: UnlinkedPenaltyReceipt[] = unlinkedRows
    .filter(row => !explicitlyLinkedReceiptIds.has(row.id))
    .map(row => ({
      date: row.date.toISOString(),
      receiptNumber: row.orNumber,
      amount: Number(row.amountPaid),
      description: row.itemDescription,
      category: row.category,
      status: receiptStatus(row.status, row.paymentType),
      accountingAY: row.academicYear,
      accountingTerm: row.term,
    }));

  return { penalties: historyItems, unlinkedReceipts };
}

export { toStudentPenaltyHistory } from "./penalty-clearance-history-view";
