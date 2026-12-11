"use client";

import { useMemo, useState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { fmt } from "@/lib/utils";
import { confirmCommittedChange } from '@/lib/clear-dialogs';
import { deferredGeneralFundPoolName, resolveDeferredFundDestinations } from "@/lib/financial/deferred-rollover-mapping";
import { PENALTY_FUND_NAME } from "@/lib/penalty-fund";
import { transferFunds, carryOverPreviousPeriod } from "./actions";

interface Fund { name: string; balance: number }
interface Period { ay: string; term: string }
interface ActiveRollover {
  id: string;
  destinationAY: string;
  destinationTerm: string;
  amount: number;
  legacy: boolean;
}
interface RealignProps {
  department: string;
  ay: string;
  term: string;
  funds: Fund[];
  totalRemaining: number;
  unliquidated: number;
  cashierBalance: number;
  negativeFunds: Fund[];
  nextPeriod: Period;
  destinationFunds: Fund[];
  selectedPeriodIsActive: boolean;
  deferredRolloverAvailable: boolean;
  activeRollover: ActiveRollover | null;
}

type Preview =
  | {
      kind: "transfer";
      amount: number;
      fromFund: string;
      toFund: string;
      reason: string;
      sourceBalance: number;
      targetBalance: number;
    }
  | {
      kind: "deferred";
      amount: number;
      reason: string;
      sourceFunds: Fund[];
      mappings: { sourceFund: string; destinationFund: string; amount: number; destinationBalance: number }[];
      destinationGroups: { destinationFund: string; sourceFunds: string[]; amount: number; destinationBalance: number; usesFallback: boolean; willCreate: boolean; zeroValueMarker: boolean }[];
    };

const pesos = (amount: number) => fmt(amount);
const toCents = (n: number) => Math.round(n * 100);

export default function RealignManager({
  department,
  ay,
  term,
  funds,
  totalRemaining,
  unliquidated,
  cashierBalance,
  negativeFunds,
  nextPeriod,
  destinationFunds,
  selectedPeriodIsActive,
  deferredRolloverAvailable,
  activeRollover,
}: RealignProps) {
  const router = useRouter();
  const [fromFund, setFromFund] = useState(funds[0]?.name ?? "");
  const [toFund, setToFund] = useState(funds[1]?.name ?? "");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [deferredReason, setDeferredReason] = useState(
    `Close ${term} (${ay}) and carry verified balances into active ${nextPeriod.term} (${nextPeriod.ay})`
  );
  const [sourceReportPrepared, setSourceReportPrepared] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; success: boolean } | null>(null);

  useEffect(() => {
    if (!funds.some(f => f.name === fromFund)) setFromFund(funds[0]?.name ?? "");
    if (!funds.some(f => f.name === toFund)) setToFund(funds.find(f => f.name !== fromFund)?.name ?? "");
  }, [funds, fromFund, toFund]);

  const from = funds.find(f => f.name === fromFund);
  const positiveFunds = useMemo(() => funds.filter(f => toCents(f.balance) > 0), [funds]);
  // The server creates the dedicated Penalty Fund if a legacy tenant has a
  // source Penalty Fund but the next term has not created its system pool yet.
  // Include that zero-opening counterpart in the browser's preview plan too,
  // so the submitted mapping exactly matches the server's transactional plan.
  const effectiveDestinationFunds = useMemo(() => {
    const configured = [...destinationFunds];
    const hasSourcePenaltyFund = funds.some(fund =>
      fund.name.trim().toLowerCase() === PENALTY_FUND_NAME.toLowerCase()
    );
    const hasDestinationPenaltyFund = configured.some(fund =>
      fund.name.trim().toLowerCase() === PENALTY_FUND_NAME.toLowerCase()
    );
    if (hasSourcePenaltyFund && !hasDestinationPenaltyFund) {
      configured.push({ name: PENALTY_FUND_NAME, balance: 0 });
    }
    return configured;
  }, [destinationFunds, funds]);
  const destinationPlan = useMemo(() => resolveDeferredFundDestinations(
    funds.map(fund => fund.name),
    positiveFunds.map(fund => ({ name: fund.name, cents: toCents(fund.balance) })),
    effectiveDestinationFunds.map(fund => fund.name),
    deferredGeneralFundPoolName(term, ay),
  ), [funds, positiveFunds, effectiveDestinationFunds, term, ay]);
  const fallbackDestinationExists = destinationFunds.some(fund =>
    fund.name.trim().toLowerCase() === destinationPlan.fallbackFundName.trim().toLowerCase()
  );
  const fallbackWillBeCreated = destinationPlan.fallbackRequired && !fallbackDestinationExists;

  function destinationForSource(sourceFund: string): string {
    return destinationPlan.mappings.find(mapping =>
      mapping.sourceFund.trim().toLowerCase() === sourceFund.trim().toLowerCase()
    )?.destinationFund ||
      effectiveDestinationFunds.find(destination =>
        destination.name.trim().toLowerCase() === sourceFund.trim().toLowerCase()
      )?.name || (
        destinationPlan.fallbackSources.some(name => name.trim().toLowerCase() === sourceFund.trim().toLowerCase())
          ? destinationPlan.fallbackFundName
          : ""
      );
  }

  function openTransferPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    const n = Number(transferAmount);
    const reason = transferReason.trim();
    const destination = funds.find(f => f.name === toFund);
    if (!from || !destination) return setFeedback({ message: "Select both fund pools.", success: false });
    if (fromFund === toFund) return setFeedback({ message: "Select two different fund pools.", success: false });
    if (!Number.isFinite(n) || toCents(n) <= 0) return setFeedback({ message: "Enter a positive transfer amount.", success: false });
    if (Math.abs(n * 100 - Math.round(n * 100)) > 0.000001) return setFeedback({ message: "Use only two decimal places.", success: false });
    if (toCents(n) > toCents(from.balance)) return setFeedback({ message: `Insufficient balance in ${fromFund}.`, success: false });
    if (!reason) return setFeedback({ message: "Enter a transfer reason.", success: false });
    setPreview({
      kind: "transfer", amount: Math.round(n * 100) / 100,
      fromFund, toFund, reason, sourceBalance: from.balance, targetBalance: destination.balance,
    });
  }

  function openDeferredPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    if (!deferredRolloverAvailable) return;
    if (activeRollover) return setFeedback({ message: "This source period already has an active rollover.", success: false });
    if (unliquidated > 0 || Math.abs(cashierBalance) > 0.005 || negativeFunds.length > 0) {
      return setFeedback({ message: "Resolve source-period advances, cashier custody and negative balances before previewing the close-out.", success: false });
    }
    if (funds.length === 0) {
      return setFeedback({ message: "At least one source-period fund pool is required before the term can be closed.", success: false });
    }
    if (!sourceReportPrepared) {
      return setFeedback({ message: "Generate and save the previous-period summary report from Reports before closing the term.", success: false });
    }
    const reason = deferredReason.trim();
    if (!reason) return setFeedback({ message: "Enter a close-out reason.", success: false });
    const mappings = destinationPlan.mappings.map(mapping => {
      const source = positiveFunds.find(fund => fund.name === mapping.sourceFund);
      const destination = effectiveDestinationFunds.find(row =>
        row.name.trim().toLowerCase() === mapping.destinationFund.trim().toLowerCase()
      );
      return source ? {
        sourceFund: source.name,
        destinationFund: mapping.destinationFund,
        amount: source.balance,
        destinationBalance: destination?.balance ?? 0,
        usesFallback: destinationPlan.fallbackSources.some(name => name.toLowerCase() === source.name.toLowerCase()),
        willCreate: !destination && mapping.destinationFund.toLowerCase() === destinationPlan.fallbackFundName.toLowerCase(),
      } : null;
    });
    if (mappings.length !== positiveFunds.length || mappings.some(row => !row)) {
      return setFeedback({ message: "The automatic destination plan could not resolve every positive source fund. Refresh and retry.", success: false });
    }
    const total = positiveFunds.reduce((sum, fund) => sum + toCents(fund.balance), 0);
    if (!Number.isSafeInteger(total) || total < 0) {
      return setFeedback({ message: "The source-period balance is invalid.", success: false });
    }
    const destinationGroups = new Map<string, {
      destinationFund: string; sourceFunds: string[]; amountCents: number;
      destinationBalance: number; usesFallback: boolean; willCreate: boolean; zeroValueMarker: boolean;
    }>();
    for (const row of mappings as NonNullable<(typeof mappings)[number]>[]) {
      const group = destinationGroups.get(row.destinationFund) || {
        destinationFund: row.destinationFund, sourceFunds: [], amountCents: 0,
        destinationBalance: row.destinationBalance,
        usesFallback: row.usesFallback,
        willCreate: row.willCreate,
        zeroValueMarker: false,
      };
      group.sourceFunds.push(row.sourceFund);
      group.amountCents += toCents(row.amount);
      destinationGroups.set(row.destinationFund, group);
    }
    if (destinationGroups.size === 0) {
      const markerSource = funds[0].name;
      const markerDestination = destinationPlan.fallbackRequired
        ? destinationPlan.fallbackFundName
        : effectiveDestinationFunds.find(destination =>
            destination.name.trim().toLowerCase() === markerSource.trim().toLowerCase()
          )?.name;
      const target = effectiveDestinationFunds.find(destination =>
        destination.name.trim().toLowerCase() === String(markerDestination || "").trim().toLowerCase()
      );
      const fallbackWillBeCreatedForMarker = destinationPlan.fallbackRequired && !target;
      if (!markerDestination || (!target && !fallbackWillBeCreatedForMarker)) {
        return setFeedback({ message: "A matching destination or the automatic General Fund fallback is required to record the zero-value close-out marker.", success: false });
      }
      destinationGroups.set(markerDestination, {
        destinationFund: markerDestination,
        sourceFunds: funds.map(fund => fund.name),
        amountCents: 0,
        destinationBalance: target?.balance ?? 0,
        usesFallback: destinationPlan.fallbackRequired,
        willCreate: fallbackWillBeCreatedForMarker || !destinationFunds.some(fund =>
          fund.name.trim().toLowerCase() === markerDestination.trim().toLowerCase()
        ),
        zeroValueMarker: true,
      });
    }
    setPreview({
      kind: "deferred", amount: total / 100, reason,
      sourceFunds: positiveFunds,
      mappings: mappings as { sourceFund: string; destinationFund: string; amount: number; destinationBalance: number }[],
      destinationGroups: [...destinationGroups.values()]
        .sort((left, right) => left.destinationFund.localeCompare(right.destinationFund))
        .map(group => ({
          destinationFund: group.destinationFund,
          sourceFunds: group.sourceFunds,
          amount: group.amountCents / 100,
          destinationBalance: group.destinationBalance,
          usesFallback: group.usesFallback,
          willCreate: group.willCreate,
          zeroValueMarker: group.zeroValueMarker,
        })),
    });
  }

  async function execute() {
    if (!preview || saving) return;
    if (preview.kind === "deferred" && !await confirmCommittedChange({
      action: "Confirm previous-period close-out",
      target: `${ay} ${term} → active ${nextPeriod.ay} ${nextPeriod.term} · ${pesos(preview.amount)}`,
      consequence: "The previous period will be closed. Matching funds retain their names; unmatched balances are carried into a source-period General Fund pool, created automatically with ₱0.00 opening allocation when needed. The officer may reallocate that pool afterward. Current-period activity and fee setup remain in place. Reversal is allowed only while each destination retains the carried amount above its pre-rollover balance.",
      destructive: true,
      confirmText: "Close Previous Period",
    })) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (preview.kind === "transfer") {
        await transferFunds(department, {
          fromFund: preview.fromFund, toFund: preview.toFund,
          amount: preview.amount, reason: preview.reason, ay, term,
        });
        setTransferAmount("");
        setTransferReason("");
        setFeedback({ message: `${pesos(preview.amount)} transferred successfully. Balances have been updated.`, success: true });
      } else {
        const result = await carryOverPreviousPeriod(department, {
          sourceAY: ay, sourceTerm: term,
          destAY: nextPeriod.ay, destTerm: nextPeriod.term,
          amount: preview.amount,
          mappings: preview.mappings.map(row => ({ sourceFund: row.sourceFund, destinationFund: row.destinationFund })),
          reason: preview.reason,
          reportPrepared: sourceReportPrepared,
        });
        setFeedback({
          message: `Closed previous period ${term} (${ay}). ${pesos(result.amount)} was carried into ${result.destinationTerm} (${result.destinationAY}) across ${result.mappedPools} destination pool(s).${result.fallbackFundName ? ` Unmatched funds use ${result.fallbackFundName}${result.fallbackPoolCreated ? " (automatically created with ₱0.00 opening allocation)" : ""}; ${result.fallbackSourceCount} unmatched source pool(s).` : ""} The active period and existing collection setup were preserved.`,
          success: true,
        });
        router.push(`/department/${encodeURIComponent(department)}/realign?ay=${encodeURIComponent(result.destinationAY)}&term=${encodeURIComponent(result.destinationTerm)}`);
      }
      setPreview(null);
      router.refresh();
    } catch (error: unknown) {
      setPreview(null);
      setFeedback({ message: error instanceof Error ? error.message : "Transaction failed.", success: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="row g-3 mb-4">
        <div className="col-sm-6 col-lg-3">
          <div className="card bg-body-secondary border-secondary p-3 h-100">
            <span className="small text-muted">Current Accounting Period</span>
            <strong className="mt-1">{term}</strong>
            <span className="small">{ay}</span>
          </div>
        </div>
        <div className="col-sm-6 col-lg-3">
          <div className="card bg-body-secondary border-secondary p-3 h-100">
            <span className="small text-muted">Available to Carry Over</span>
            <strong className={`fs-5 mt-1 ${totalRemaining < 0 ? "text-danger" : "text-success"}`}>
              {pesos(totalRemaining)}
            </strong>
            <small className="text-muted">After payments, audits &amp; pending advances</small>
          </div>
        </div>
        <div className="col-sm-6 col-lg-3">
          <div className="card bg-body-secondary border-secondary p-3 h-100">
            <span className="small text-muted">Outstanding Pending Advances</span>
            <strong className="fs-5 mt-1">{pesos(unliquidated)}</strong>
            <small className="text-muted">Already excluded from available balance</small>
          </div>
        </div>
        <div className="col-sm-6 col-lg-3">
          <div className="card bg-body-secondary border-secondary p-3 h-100">
            <span className="small text-muted">Next Accounting Period</span>
            <strong className="mt-1">{nextPeriod.term}</strong>
            <span className="small">{nextPeriod.ay}</span>
          </div>
        </div>
      </div>

      {feedback && (
        <div role="alert" className={`alert ${feedback.success ? "alert-success" : "alert-danger"} d-flex justify-content-between align-items-start`}>
          <span>{feedback.message}</span>
          <button type="button" className="btn-close ms-2" aria-label="Dismiss" onClick={() => setFeedback(null)} />
        </div>
      )}

      {deferredRolloverAvailable && (
        <div className="card p-3 p-md-4 mb-4 border-warning shadow-sm">
          <h6 className="fw-bold text-warning mb-2">
            <i className="bi bi-calendar2-check me-2" />Close Previous Period &amp; Carry Into Active Term
          </h6>
          <p className="small text-muted mb-3">
            {term} ({ay}) can now be closed while {nextPeriod.term} ({nextPeriod.ay}) remains active.
            Matching source pools retain their names. Any unmatched source fund balance is carried into a separate previous-term General Fund pool. Existing active-term
            receipts, expenses, opening balances and collection fees are preserved; the active term is not changed.
          </p>
          {activeRollover ? (
            <div className="alert alert-info small">This previous period already has an active rollover. Reverse it from Setup before attempting another close-out.</div>
          ) : unliquidated > 0 ? (
            <div className="alert alert-warning small">Resolve source-period unliquidated advances ({pesos(unliquidated)}) first.</div>
          ) : Math.abs(cashierBalance) > 0.005 ? (
            <div className="alert alert-warning small">Settle source-period University Cashier custody ({pesos(cashierBalance)}) first.</div>
          ) : negativeFunds.length > 0 ? (
            <div className="alert alert-warning small">Resolve all negative source pools before close-out: {negativeFunds.map(f => `${f.name} (${pesos(f.balance)})`).join(", ")}.</div>
          ) : null}
          {destinationFunds.length === 0 && (
            <div className="alert alert-danger small">No destination fund pools are configured for the active term. Configure its zero-opening fund pools first.</div>
          )}
          {destinationPlan.fallbackRequired && (
            <div className="alert alert-info small">
              No same-named active-term pool exists for: <strong>{destinationPlan.fallbackSources.join(", ")}</strong>.
              {fallbackWillBeCreated
                ? <> CLEAR will automatically create <strong>{destinationPlan.fallbackFundName}</strong> with ₱0.00 opening allocation, then consolidate all positive balances from these unmatched pools into it.</>
                : <> CLEAR will use the existing <strong>{destinationPlan.fallbackFundName}</strong> pool and preserve its current balance.</>}
              The source-fund breakdown remains recorded in the rollover audit metadata. Officers may later reallocate the fallback balance through Inter-Fund Realignment.
            </div>
          )}
          <p className="small text-muted mb-2">A same-named succeeding-term pool always retains its designated balance (for example, Emergency/Calamity Fund). Only source pools without a matching destination are consolidated into the separate source-period General Fund fallback.</p>
          <form onSubmit={openDeferredPreview}>
            <div className="table-responsive mb-3">
              <table className="table table-sm table-bordered align-middle mb-0">
                <thead>
                  <tr><th>Previous-Term Pool</th><th className="text-end">Available</th><th>Active-Term Destination Pool</th><th className="text-end">Current Balance</th></tr>
                </thead>
                <tbody>
                  {funds.map(fund => {
                    const selectedDestination = destinationForSource(fund.name);
                    const target = effectiveDestinationFunds.find(destination => destination.name === selectedDestination);
                    const usesFallback = destinationPlan.fallbackSources.some(name =>
                      name.trim().toLowerCase() === fund.name.trim().toLowerCase()
                    );
                    return (
                      <tr key={fund.name}>
                        <td className="fw-semibold">{fund.name}</td>
                        <td className="text-end">{pesos(fund.balance)}</td>
                        <td>
                          {target && !usesFallback ? (
                            <span className="fw-semibold text-success">{target.name} <span className="small text-muted">(matching designated fund)</span></span>
                          ) : (
                            <span className="fw-semibold text-info">{selectedDestination}
                              <span className="small text-muted"> (previous-term General Fund fallback{target ? " · existing pool" : fallbackWillBeCreated ? " · will be created" : ""})</span>
                            </span>
                          )}
                        </td>
                        <td className="text-end">{pesos(target?.balance ?? 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="fw-bold">
                    <td>Total from previous term</td>
                    <td className="text-end">{pesos(positiveFunds.reduce((sum, f) => sum + f.balance, 0))}</td>
                    <td colSpan={2}>Mapped destination pools retain their current balances and receive the amounts above.</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="form-check mb-3">
              <input id="source-report-prepared" className="form-check-input" type="checkbox"
                checked={sourceReportPrepared} onChange={event => setSourceReportPrepared(event.target.checked)}
                disabled={saving} />
              <label htmlFor="source-report-prepared" className="form-check-label small">
                I confirm that I manually generated and saved the {term} ({ay}) summary report from Reports and reconciled it before this carry-over.
              </label>
              <div className="small mt-1">
                <a className="link-info" href={`/department/${encodeURIComponent(department)}/reports?ay=${encodeURIComponent(ay)}&term=${encodeURIComponent(term)}`}>
                  Open Reports for this previous term
                </a>
              </div>
            </div>
            <label className="form-label small fw-semibold">Close-Out Reason / Authorization Reference</label>
            <input className="form-control mb-3" maxLength={500} value={deferredReason}
              onChange={event => setDeferredReason(event.target.value)} disabled={saving} required />
            <button type="submit" className="btn btn-warning fw-bold w-100"
              disabled={saving || !!activeRollover || unliquidated > 0 || Math.abs(cashierBalance) > 0.005 ||
                negativeFunds.length > 0 || funds.length === 0 ||
                positiveFunds.some(fund => !destinationForSource(fund.name))}>
              <i className="bi bi-eye me-2" />Preview Deferred Close-Out
            </button>
          </form>
        </div>
      )}

      <div className="row g-4">
        <div className="col-12 col-lg-6">
          <div className="card p-3 border-secondary shadow-sm h-100">
            <h6 className="fw-bold text-info mb-2">
              <i className="bi bi-arrow-left-right me-2" />Inter-Fund Realignment
            </h6>
            <p className="small text-muted">
              Move an amount from one existing fund pool to another in {term} ({ay}).
              The total term balance remains unchanged.
            </p>
            {activeRollover && <div className="alert alert-info small">This source term is closed by an active rollover. Reverse it in Setup to reopen inter-fund realignments.</div>}
            <form onSubmit={openTransferPreview}>
              <div className="mb-3">
                <label className="form-label small fw-semibold">Source Fund Pool</label>
                <select className="form-select" value={fromFund} onChange={e => setFromFund(e.target.value)} disabled={saving || !!activeRollover || funds.length === 0} required>
                  <option value="" disabled>Select source fund</option>
                  {funds.map(f => <option key={f.name} value={f.name}>{f.name} — {pesos(f.balance)}</option>)}
                </select>
                <div className="form-text">Available: {pesos(from?.balance ?? 0)}</div>
              </div>
              <div className="mb-3">
                <label className="form-label small fw-semibold">Destination Fund Pool</label>
                <select className="form-select" value={toFund} onChange={e => setToFund(e.target.value)} disabled={saving || !!activeRollover || funds.length === 0} required>
                  <option value="" disabled>Select destination fund</option>
                  {funds.map(f => <option key={f.name} value={f.name}>{f.name} — {pesos(f.balance)}</option>)}
                </select>
              </div>
              <div className="mb-3">
                <label className="form-label small fw-semibold">Amount (₱)</label>
                <input className="form-control" type="number" min="0.01" step="0.01" max={from ? Math.max(0, from.balance) : undefined}
                  value={transferAmount} onChange={e => setTransferAmount(e.target.value)} placeholder="0.00" disabled={saving || !!activeRollover} required />
              </div>
              <div className="mb-3">
                <label className="form-label small fw-semibold">Reason / Justification</label>
                <input className="form-control" maxLength={500} value={transferReason} onChange={e => setTransferReason(e.target.value)}
                  placeholder="e.g. Approved reallocation for activity expenses" disabled={saving || !!activeRollover} required />
              </div>
              <button type="submit" className="btn btn-info fw-bold w-100" disabled={saving || !!activeRollover || funds.length < 2}>
                <i className="bi bi-eye me-2" />Preview Inter-Fund Transfer
              </button>
            </form>
          </div>
        </div>

        <div className="col-12 col-lg-6">
          <div className="card p-3 border-info shadow-sm h-100">
            <h6 className="fw-bold text-info mb-2">
              <i className="bi bi-calendar2-range me-2" />Dual-Term Collection Workflow
            </h6>
            {selectedPeriodIsActive ? (
              <>
                <p className="small text-muted mb-2">
                  Keep {term} ({ay}) open for its own collections. First prepare the next term&apos;s
                  zero-opening funds and fee schedule, then use <strong>Activate Next Period — Keep Current Period Open</strong>
                  above. Activation does not close this term or transfer any balance.
                </p>
                <div className="alert alert-info small mb-0">
                  After the next term is active, return to this previous term in Realignment.
                  The separate deferred close-out panel will let the authorized officer generate
                  the report, reconcile, map funds, and close it only when ready.
                </div>
              </>
            ) : deferredRolloverAvailable ? (
              <>
                <p className="small text-muted mb-2">
                  This previous term remains open. Use the <strong>Close Previous Period &amp; Carry Into Active Term</strong>
                  panel above only after its manual report has been generated and its accounts reconciled.
                </p>
                <div className="alert alert-warning small mb-0">
                  Do not use a direct General-Fund-only rollover. The close-out panel preserves each
                  designated fund and requires explicit, audited mapping.
                </div>
              </>
            ) : (
              <div className="alert alert-secondary small mb-0">
                This historical period is not the immediate predecessor of the active term.
                Do not post collections or initiate a term carry-over from this page.
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card border-secondary mt-4">
        <div className="card-header bg-body-secondary fw-semibold"><i className="bi bi-wallet2 me-2" />Current Fund Pool Balances</div>
        <div className="table-responsive">
          <table className="table table-sm table-hover align-middle mb-0">
            <thead><tr><th>Fund Pool</th><th className="text-end">Available Balance</th></tr></thead>
            <tbody>
              {funds.length === 0 ? <tr><td colSpan={2} className="text-center text-muted py-3">No fund records for this period.</td></tr> :
                funds.map(f => <tr key={f.name}><td>{f.name}</td><td className={`text-end fw-semibold ${f.balance < 0 ? "text-danger" : ""}`}>{pesos(f.balance)}</td></tr>)}
            </tbody>
            <tfoot><tr className="fw-bold"><td>Total Remaining</td><td className="text-end">{pesos(totalRemaining)}</td></tr></tfoot>
          </table>
        </div>
      </div>

      {preview && (
        <div className="modal fade show d-block" role="dialog" aria-modal="true" aria-label="Confirm fund transaction"
          style={{ backgroundColor: "rgba(0,0,0,.65)" }}>
          <div className="modal-dialog modal-dialog-centered modal-lg">
            <div className="modal-content bg-body text-body border-secondary shadow-lg clear-theme-modal">
              <div className="modal-header border-secondary">
                <h5 className="modal-title fw-bold"><i className="bi bi-shield-check me-2" />{preview.kind === "transfer" ? "Confirm Fund Realignment" : "Confirm Deferred Period Close-Out"}</h5>
                <button type="button" className="btn-close" disabled={saving} onClick={() => setPreview(null)} aria-label="Close" />
              </div>
              <div className="modal-body">
                <p className="small text-muted">
                  This preview uses the currently displayed balances. The server will verify all
                  balances again before saving the transaction.
                </p>
                {preview.kind === "transfer" ? (
                  <table className="table table-bordered table-sm">
                    <thead><tr><th>Fund Pool</th><th className="text-end">Before</th><th className="text-end">Change</th><th className="text-end">After</th></tr></thead>
                    <tbody>
                      <tr><td>{preview.fromFund}</td><td className="text-end">{pesos(preview.sourceBalance)}</td><td className="text-end text-danger">-{pesos(preview.amount)}</td><td className="text-end fw-bold">{pesos(preview.sourceBalance - preview.amount)}</td></tr>
                      <tr><td>{preview.toFund}</td><td className="text-end">{pesos(preview.targetBalance)}</td><td className="text-end text-success">+{pesos(preview.amount)}</td><td className="text-end fw-bold">{pesos(preview.targetBalance + preview.amount)}</td></tr>
                    </tbody>
                  </table>
                ) : (
                  <>
                    <div className="mb-2"><strong>Previous period:</strong> {term} ({ay}) — will be closed.</div>
                    <div className="mb-3"><strong>Active destination:</strong> {nextPeriod.term} ({nextPeriod.ay}) — remains active and open.</div>
                    <div className="table-responsive">
                      <table className="table table-sm table-bordered">
                        <thead><tr><th>Destination Pool</th><th>Source Pools Included</th><th className="text-end">Current Balance</th><th className="text-end">Total Incoming</th><th className="text-end">After Transfer</th></tr></thead>
                        <tbody>
                          {preview.destinationGroups.map(group => (
                            <tr key={group.destinationFund}>
                              <td>
                                <span className="fw-semibold">{group.destinationFund}</span>
                                {group.usesFallback && (
                                  <small className="d-block text-info">Previous-term General Fund fallback{group.willCreate ? " · will be created at ₱0.00 opening" : " · existing pool preserved"}</small>
                                )}
                                {group.zeroValueMarker && <small className="d-block text-muted">Zero-value close-out marker · no cash transferred</small>}
                                {!group.usesFallback && !group.zeroValueMarker && <small className="d-block text-muted">Matching designated fund</small>}
                              </td>
                              <td>{group.sourceFunds.join(", ")}</td>
                              <td className="text-end">{pesos(group.destinationBalance)}</td>
                              <td className="text-end text-success">+{pesos(group.amount)}</td>
                              <td className="text-end fw-semibold">{pesos(group.destinationBalance + group.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot><tr className="fw-bold"><td colSpan={3}>Total forwarded</td><td className="text-end">{pesos(preview.amount)}</td><td /></tr></tfoot>
                      </table>
                    </div>
                    <p className="small mb-0">Existing destination fee configuration, collections, expenses and opening balances are not replaced. After closing, the officer may reallocate the previous-term General Fund fallback through Inter-Fund Realignment. Original source-fund splits remain in the audit record.</p>
                  </>
                )}
                <div className="small text-muted mt-3"><strong>Reason:</strong> {preview.reason}</div>
              </div>
              <div className="modal-footer border-secondary">
                <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setPreview(null)}>Cancel</button>
                <button type="button" className="btn btn-info fw-bold" disabled={saving} onClick={execute}>
                  {saving ? "Verifying & Saving..." : "Confirm & Execute"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
