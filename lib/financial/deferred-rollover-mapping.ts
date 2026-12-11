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
  if (!Array.isArray(sourceBalances) || !Array.isArray(mappings) || mappings.length === 0) {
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
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error("The total deferred rollover amount must be a positive valid centavo amount.");
  }
  return { totalCents, destinations };
}
