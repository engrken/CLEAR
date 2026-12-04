export type ArrearsBasisStatus = "VERIFIED" | "REVIEW" | "INCOMPLETE";

export type ArrearsAmountBasis = {
  assessedAmount: number | null;
  settledAmount: number | null;
  outstandingAmount: number;
  basisStatus: ArrearsBasisStatus;
  note: string | null;
};

function toCentavos(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || Math.abs(amount) > Number.MAX_SAFE_INTEGER / 100) return null;
  const scaled = amount * 100;
  const cents = Math.round(scaled);
  if (!Number.isSafeInteger(cents) || Math.abs(scaled - cents) > 0.0001) return null;
  return cents;
}

function pesos(cents: number): number {
  return cents / 100;
}

function incomplete(outstandingCents: number, note: string): ArrearsAmountBasis {
  return {
    assessedAmount: null,
    settledAmount: null,
    outstandingAmount: pesos(outstandingCents),
    basisStatus: "INCOMPLETE",
    note,
  };
}

/**
 * Resolve the amount basis for a penalty without changing its ledger row.
 * Prefer the stored assessment. Legacy records may use append-only settlement
 * events, then hours multiplied by the rate. A flat late fee without evidence
 * is deliberately not estimated.
 */
export function resolvePenaltyArrearsAmounts(input: {
  assessedAmount: unknown;
  fineAmount: unknown;
  hoursLate: unknown;
  ratePerHour: unknown;
  settlementAmounts?: unknown[];
}): ArrearsAmountBasis {
  const outstanding = toCentavos(input.fineAmount);
  if (outstanding === null || outstanding < 0) {
    return incomplete(0, "The current fine balance is not a valid centavo amount.");
  }

  const events = Array.isArray(input.settlementAmounts) ? input.settlementAmounts : [];
  let netEventCents = 0;
  let eventEvidenceValid = true;

  for (const eventAmount of events) {
    const eventCents = toCentavos(eventAmount);
    if (eventCents === null) {
      eventEvidenceValid = false;
      break;
    }
    netEventCents += eventCents;
    if (!Number.isSafeInteger(netEventCents)) {
      eventEvidenceValid = false;
      break;
    }
  }

  let assessed = toCentavos(input.assessedAmount);
  if (assessed === null) {
    if (events.length > 0) {
      if (!eventEvidenceValid) {
        return incomplete(outstanding, "Penalty settlement history contains an invalid amount.");
      }
      assessed = outstanding + netEventCents;
    } else {
      const hours = Number(input.hoursLate);
      const rate = Number(input.ratePerHour);
      if (Number.isFinite(hours) && Number.isFinite(rate) && hours > 0 && rate > 0) {
        const reconstructed = Math.round(hours * rate * 100);
        assessed = Number.isSafeInteger(reconstructed) ? reconstructed : null;
      }
    }
  }

  if (assessed === null || !Number.isSafeInteger(assessed) || assessed < outstanding || assessed < 0) {
    return incomplete(
      outstanding,
      "The original penalty assessment cannot be reconstructed safely. Review the assessment and settlement history."
    );
  }

  const settled = assessed - outstanding;
  if (events.length > 0 && !eventEvidenceValid) {
    return {
      assessedAmount: pesos(assessed),
      settledAmount: pesos(settled),
      outstandingAmount: pesos(outstanding),
      basisStatus: "REVIEW",
      note: "One or more settlement events contains an invalid amount. Review the penalty event history.",
    };
  }
  if (events.length > 0 && eventEvidenceValid && Math.abs(netEventCents - settled) > 1) {
    return {
      assessedAmount: pesos(assessed),
      settledAmount: pesos(settled),
      outstandingAmount: pesos(outstanding),
      basisStatus: "REVIEW",
      note: "The net settlement-event total does not agree with the assessed amount less the live balance. Review the penalty event history.",
    };
  }

  return {
    assessedAmount: pesos(assessed),
    settledAmount: pesos(settled),
    outstandingAmount: pesos(outstanding),
    basisStatus: "VERIFIED",
    note: null,
  };
}

/**
 * A student collectible is assessed from one matching non-package CollectionSetup
 * item in its originating period. Missing, ambiguous or inconsistent fee setup
 * is flagged rather than guessed.
 */
export function resolveCollectibleArrearsAmounts(
  configuredFeeAmount: unknown,
  currentBalanceDue: unknown,
): ArrearsAmountBasis {
  const outstanding = toCentavos(currentBalanceDue);
  if (outstanding === null || outstanding < 0) {
    return incomplete(0, "The collectible balance is not a valid centavo amount.");
  }

  const assessed = toCentavos(configuredFeeAmount);
  if (assessed === null || assessed <= 0) {
    return incomplete(
      outstanding,
      "The original standalone fee configuration is missing or ambiguous. The outstanding balance is shown, but assessed and settled totals require accounting review."
    );
  }

  if (assessed < outstanding) {
    return incomplete(
      outstanding,
      "The live collectible balance exceeds its matching configured fee. Review the assessment and payment history."
    );
  }

  return {
    assessedAmount: pesos(assessed),
    settledAmount: pesos(assessed - outstanding),
    outstandingAmount: pesos(outstanding),
    basisStatus: "VERIFIED",
    note: null,
  };
}
