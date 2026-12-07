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

type PenaltyHistoryProjectionSource = {
  label: string;
  hoursLate?: number;
  assessedDate: string;
  academicYear: string;
  term: string;
  transactions: {
    date: string;
    method: string;
    amount: number;
    minutesRendered: number;
    status: "recorded" | "reversed" | "voided" | "historical";
    accountingAY: string;
    accountingTerm: string;
  }[];
};

function studentType(method: string): StudentPenaltyHistoryTransaction["type"] {
  if (/COMMUNITY_SERVICE|SERVICE/i.test(method)) return "community_service";
  if (/REVERSAL/i.test(method)) return "cash_reversal";
  return "cash_payment";
}

/**
 * Remove receipt numbers, penalty record IDs, balance snapshots, officer names,
 * and internal notes before a student's OTP-verified history is serialized.
 */
export function toStudentPenaltyHistory(
  items: readonly PenaltyHistoryProjectionSource[],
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
