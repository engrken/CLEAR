export type DeferredSourceBalance = { name: string; cents: number };
export type DeferredFundMapping = { sourceFund: string; destinationFund: string };
export type DeferredDestinationGroup = {
  destinationFund: string;
  amountCents: number;
  splits: { name: string; cents: number }[];
};

/**
 * Pure, deterministic allocation mapper used by deferred semester close-out.
 * Every positive source pool must appear exactly once. Multiple source pools
 * may be consolidated into one existing destination pool.
 */
export function groupDeferredRolloverPools(
  sourceBalances: DeferredSourceBalance[],
  mappings: DeferredFundMapping[],
): { totalCents: number; destinations: DeferredDestinationGroup[] } {
  if (!Array.isArray(sourceBalances) || !Array.isArray(mappings)) {
    throw new Error("Source balances and fund mappings must be valid arrays.");
  }
  if (sourceBalances.length === 0 && mappings.length === 0) {
    return { totalCents: 0, destinations: [] };
  }
  if (mappings.length === 0) {
    throw new Error("Every positive source fund must be mapped to a destination pool.");
  }

  const sourceByName = new Map<string, number>();
  for (const source of sourceBalances) {
    const name = String(source?.name ?? "").trim();
    if (!name || !Number.isSafeInteger(source.cents) || source.cents <= 0 || sourceByName.has(name)) {
      throw new Error("Source fund balances must have unique names and positive whole-cent amounts.");
    }
    sourceByName.set(name, source.cents);
  }

  const seenSources = new Set<string>();
  const grouped = new Map<string, DeferredDestinationGroup>();
  for (const row of mappings) {
    const sourceFund = String(row?.sourceFund ?? "").trim();
    const destinationFund = String(row?.destinationFund ?? "").trim();
    if (!sourceFund || !destinationFund || !sourceByName.has(sourceFund)) {
      throw new Error("A source or destination pool mapping is invalid.");
    }
    if (seenSources.has(sourceFund)) throw new Error(`Source pool ${sourceFund} is mapped more than once.`);
    seenSources.add(sourceFund);

    const cents = sourceByName.get(sourceFund)!;
    const group = grouped.get(destinationFund) || {
      destinationFund, amountCents: 0, splits: [],
    };
    group.amountCents += cents;
    if (!Number.isSafeInteger(group.amountCents)) throw new Error("Destination allocation exceeds the supported money range.");
    group.splits.push({ name: sourceFund, cents });
    grouped.set(destinationFund, group);
  }

  if (seenSources.size !== sourceByName.size ||
      [...sourceByName.keys()].some(name => !seenSources.has(name))) {
    throw new Error("Map every positive source fund exactly once before closing the period.");
  }

  const destinations = [...grouped.values()]
    .sort((a, b) => a.destinationFund.localeCompare(b.destinationFund))
    .map(group => ({
      ...group,
      splits: [...group.splits].sort((a, b) => a.name.localeCompare(b.name)),
    }));
  const totalCents = destinations.reduce((sum, group) => sum + group.amountCents, 0);
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new Error("The total deferred rollover amount must be a valid non-negative centavo amount.");
  }
  return { totalCents, destinations };
}

export type DeferredFundDestinationPlan = {
  fallbackFundName: string;
  fallbackRequired: boolean;
  fallbackSources: string[];
  mappings: DeferredFundMapping[];
};

/**
 * One fallback General Fund per closed source period. Including the AY avoids
 * merging identically named semesters from different academic years.
 */
export function deferredGeneralFundPoolName(sourceTerm: string, sourceAY: string): string {
  const term = String(sourceTerm ?? "").trim();
  const ay = String(sourceAY ?? "").trim();
  if (!term || !ay) throw new Error("A source term and academic year are required for the fallback General Fund.");
  return `General Fund (${term}, ${ay})`;
}

/**
 * Resolve every source fund deterministically. Matching active-term pools retain their identity;
 * all unmatched funds share one source-period General Fund.
 * Zero-balance pools participate in fallback creation so historical arrears
 * still have a valid destination even when no cash was left in that pool.
 */
export function resolveDeferredFundDestinations(
  sourceFundNames: string[],
  positiveBalances: DeferredSourceBalance[],
  configuredDestinationNames: string[],
  fallbackName: string,
): DeferredFundDestinationPlan {
  if (!Array.isArray(sourceFundNames)) {
    throw new Error("Source fund pools are required to resolve deferred destinations.");
  }
  const destinations = new Map<string, string>();
  for (const value of configuredDestinationNames) {
    const name = String(value ?? "").trim();
    const key = name.toLowerCase();
    if (!name) continue;
    if (destinations.has(key)) throw new Error(`Duplicate destination fund name: ${name}.`);
    destinations.set(key, name);
  }
  const seen = new Set<string>();
  for (const value of sourceFundNames) {
    const name = String(value ?? "").trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) throw new Error("Source fund names must be non-empty and unique.");
    seen.add(key);
  }
  const canonicalFallback = destinations.get(String(fallbackName ?? "").trim().toLowerCase()) ||
    String(fallbackName ?? "").trim();
  if (!canonicalFallback) throw new Error("The fallback General Fund name is invalid.");
  const fallbackSources = sourceFundNames
    .map(name => String(name).trim())
    .filter(name => !destinations.has(name.toLowerCase()));
  const mappings = positiveBalances.map(source => {
    const name = String(source?.name ?? "").trim();
    const cents = source?.cents;
    if (!seen.has(name.toLowerCase()) || !Number.isSafeInteger(cents) || cents <= 0) {
      throw new Error("Positive source balances must match a configured source pool and use whole centavos.");
    }
    return {
      sourceFund: name,
      destinationFund: destinations.get(name.toLowerCase()) || canonicalFallback,
    };
  });
  if (new Set(mappings.map(row => row.sourceFund.toLowerCase())).size !== mappings.length) {
    throw new Error("A positive source fund is mapped more than once.");
  }
  return {
    fallbackFundName: canonicalFallback,
    fallbackRequired: fallbackSources.length > 0,
    fallbackSources,
    mappings,
  };
}
