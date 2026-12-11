"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmCommittedChange, ThemedAlert } from "@/lib/clear-dialogs";
import { activateNextPeriodForCollections } from "./actions";

export default function ActivateNextPeriodButton({
  department, sourceAY, sourceTerm, destinationAY, destinationTerm, ready,
}: {
  department: string; sourceAY: string; sourceTerm: string;
  destinationAY: string; destinationTerm: string; ready: boolean;
}) {
  const router = useRouter();
  const [reason, setReason] = useState(`Activate ${destinationTerm} (${destinationAY}) while keeping ${sourceTerm} (${sourceAY}) open for collections`);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function activate() {
    if (busy || !ready) return;
    if (!await confirmCommittedChange({
      action: "Activate the next academic period and keep the current period open",
      target: `${sourceTerm} (${sourceAY}) → ${destinationTerm} (${destinationAY})`,
      consequence: `The new period becomes active for new assessments and payments. ${sourceTerm} remains open for its own regular collections. No balances are transferred and no period is closed. The officer will perform a separate manual carry-over when ready.`,
      confirmText: "Activate Next Period",
    })) return;
    setBusy(true);
    setFeedback("");
    try {
      const result = await activateNextPeriodForCollections(department, { sourceAY, sourceTerm, reason });
      await ThemedAlert.fire({
        icon: "success",
        title: "Next Period Activated",
        text: `${result.term} (${result.academicYear}) is now active. ${sourceTerm} (${sourceAY}) remains open for collections.`,
      });
      router.push(`/department/${encodeURIComponent(department)}/realign?ay=${encodeURIComponent(result.academicYear)}&term=${encodeURIComponent(result.term)}`);
      router.refresh();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "The next period could not be activated.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card border-info shadow-sm p-3 mb-4">
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
        <div>
          <h6 className="fw-bold text-info mb-1">Activate Next Period — Keep Current Period Open</h6>
          <p className="small text-muted mb-2">
            Activate {destinationTerm} ({destinationAY}) for new payments without closing {sourceTerm} ({sourceAY}).
            Both periods retain separate fee schedules, receipts and fund ledgers until you manually carry over the previous balance.
          </p>
        </div>
        <span className={`badge ${ready ? "text-bg-success" : "text-bg-secondary"}`}>{ready ? "Ready for activation" : "Preparation required"}</span>
      </div>
      {!ready && <div className="alert alert-warning small mb-2">
        Configure the next period&apos;s zero-opening fund pools and fee schedule first. The destination must have no financial transactions or previous rollover.
      </div>}
      <label className="form-label small fw-semibold" htmlFor="activate-next-period-reason">Activation reason / authorization reference</label>
      <input id="activate-next-period-reason" className="form-control mb-2" maxLength={500}
        value={reason} onChange={event => setReason(event.target.value)} disabled={busy} />
      {feedback && <div className="alert alert-danger small mb-2" role="alert">{feedback}</div>}
      <button type="button" className="btn btn-info fw-bold" onClick={activate}
        disabled={!ready || busy || !reason.trim()}>
        {busy ? "Activating…" : `Activate ${destinationTerm} and Keep ${sourceTerm} Open`}
      </button>
    </section>
  );
}
