import { prisma } from "@/lib/prisma";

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

export type StudentPenaltyHistoryTransaction = {
  date: string;
  type: "cash_payment" | "cash_reversal" | "community_service";
  amountCentavos: number;
  minutesRendered: number;
  status: "recorded" | "reversed" | "voided" | "historical";
  academicYear: string;
  term: string;
};

export type StudentPenaltyHistoryItem = {
  label: string;
  hoursLate?: number;
  assessedDate: string;
  academicYear: string;
  term: string;
  transactions: StudentPenaltyHistoryTransaction[];
};

function receiptStatus(status: unknown, paymentType: unknown): "recorded" | "voided" {
  return /VOID|CANCEL/i.test(`${String(status || "")} ${String(paymentType || "")}`)
    ? "voided"
    : "recorded";
}

function studentType(method: string): StudentPenaltyHistoryTransaction["type"] {
  if (/COMMUNITY_SERVICE|SERVICE/i.test(method)) return "community_service";
  if (/REVERSAL/i.test(method)) return "cash_reversal";
  return "cash_payment";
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
): Promise<PenaltyClearanceHistory> {
  const penalties = await prisma.penalty.findMany({
    where: {
      organizationId,
      studentId: { equals: studentId, mode: "insensitive" },
    },
    select: {
      id: true, penaltyId: true, activity: true, penaltyType: true,
      date: true, assessedAmount: true, hoursLate: true, ratePerHour: true,
      academicYear: true, term: true, status: true,
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });

  if (!penalties.length) return { penalties: [], unlinkedReceipts: [] };

  const penaltyIds = penalties.map(p => p.id);
  const references = penalties.map(p => p.penaltyId);
  const penaltyById = new Map(penalties.map(p => [p.id, p]));
  const penaltyByReference = new Map(penalties.map(p => [p.penaltyId.toLowerCase(), p]));

  const [events, receiptRows, arrearLinks, serviceLogs, unlinkedRows] = await Promise.all([
    prisma.penaltySettlementEvent.findMany({
      where: { organizationId, penaltyRecordId: { in: penaltyIds } },
      include: { receipt: { select: { orNumber: true, status: true, paymentType: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.collection.findMany({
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
    prisma.arrearPaymentLink.findMany({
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
    prisma.systemLog.findMany({
      where: {
        organizationId,
        action: "SETTLE_PENALTY_SERVICE",
        OR: references.map(reference => ({ details: { contains: reference } })),
      },
      orderBy: [{ timestamp: "asc" }, { id: "asc" }],
      select: { id: true, timestamp: true, details: true, user: true },
    }),
    prisma.collection.findMany({
      where: {
        organizationId,
        studentId: studentDbId,
        penaltySettlementEvents: { none: {} },
        arrearPaymentLinks: { none: {} },
        OR: [
          { category: { contains: "penalty", mode: "insensitive" } },
          { itemDescription: { contains: "penalty", mode: "insensitive" } },
          { itemDescription: { contains: "fine", mode: "insensitive" } },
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
  // Structured payments own their receipt line. A separate reversal entry is
  // retained as its own transaction, so the original payment remains visible.
  const eventReceiptIds = new Set(
    events.filter(e => e.method === "CASH_PAYMENT").map(e => e.receiptId).filter(Boolean),
  );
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
    if (event.receiptId) usedReceiptIds.add(event.receiptId);
  }

  for (const receipt of receiptRows) {
    if (eventReceiptIds.has(receipt.id) || usedReceiptIds.has(receipt.id)) continue;
    const match = receipt.itemDescription.match(/^Penalty Fine\s*\[([^\]]+)\]:/i);
    const penalty = match ? penaltyByReference.get(match[1].toLowerCase()) : undefined;
    if (!penalty) continue;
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
    usedReceiptIds.add(receipt.id);
  }

  for (const link of arrearLinks) {
    if (usedReceiptIds.has(link.receiptId)) continue;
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

  const explicitlyLinkedReceiptIds = new Set([
    ...usedReceiptIds,
    ...receiptRows.map(r => r.id),
  ]);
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

/** A limited, safe projection for the student's own OTP-verified history view. */
export function toStudentPenaltyHistory(
  items: PenaltyClearanceHistoryItem[],
): StudentPenaltyHistoryItem[] {
  return items.map(item => ({
    label: item.label,
    ...(item.hoursLate !== undefined ? { hoursLate: item.hoursLate } : {}),
    assessedDate: item.assessedDate,
    academicYear: item.academicYear,
    term: item.term,
    transactions: item.transactions.map(transaction => ({
      date: transaction.date,
      type: studentType(transaction.method),
      amountCentavos: Math.round(transaction.amount * 100),
      minutesRendered: transaction.minutesRendered,
      status: transaction.status,
      academicYear: transaction.accountingAY,
      term: transaction.accountingTerm,
    })),
  }));
}
