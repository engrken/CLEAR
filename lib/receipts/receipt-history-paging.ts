/**
 * Shared guards and integrity helpers for read-only receipt-group pagination.
 * All filtered audit searches retain the canonical full-group path.
 */
export type ReceiptHistoryFilters = {
  ay: string; term: string; q: string; exactOr: string; status: string;
  category: string; description: string; paymentType: string;
  from: string; to: string; inconsistentOnly: boolean;
};

export function canPageDefaultReceiptHistory(filters: ReceiptHistoryFilters): boolean {
  return filters.status === "all" &&
    !filters.q && !filters.exactOr &&
    !filters.category && !filters.description && !filters.paymentType &&
    !filters.from && !filters.to && !filters.inconsistentOnly;
}

export function normalizeReceiptBase(value: string): string {
  return value.trim().toUpperCase().replace(/-P\d+$/i, "");
}

export function receiptGroupKey(academicYear: string, term: string, baseOr: string): string {
  return JSON.stringify([academicYear, term, normalizeReceiptBase(baseOr)]);
}

type ReceiptWithAuditStatus = {
  orNumber: string;
  status: "Valid" | "Voided" | "Inconsistent";
  inconsistencyReason: string;
};

/** Apply tenant-wide OR reuse results, including duplicates outside this page. */
export function markCrossPeriodReceiptReuse<T extends ReceiptWithAuditStatus>(
  receipts: T[],
  reusedBases: Iterable<string>,
): T[] {
  const reused = new Set([...reusedBases].map(normalizeReceiptBase));
  if (!reused.size) return receipts;
  const reason = "Official receipt number is reused across academic periods";
  return receipts.map(receipt => {
    if (!reused.has(normalizeReceiptBase(receipt.orNumber)) ||
        receipt.inconsistencyReason.includes(reason)) return receipt;
    return {
      ...receipt,
      status: "Inconsistent" as T["status"],
      inconsistencyReason: [receipt.inconsistencyReason, reason].filter(Boolean).join("; "),
    };
  });
}
