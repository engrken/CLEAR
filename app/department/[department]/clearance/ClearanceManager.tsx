// /app/department/[department]/clearance/ClearanceManager.tsx

"use client";
import { clearAlert, clearConfirm, clearPrompt } from "@/lib/clear-dialogs";


import { useRef, useState } from "react";
import { fmt } from "@/lib/utils";
import { formatPenaltyDuration } from "@/lib/penalty-clearance-status";
import type { PenaltyClearanceHistory } from "@/lib/penalty-clearance-history";
import { getClearancePenaltySettlementHistory } from "./actions";
import { submitOnlineRemittance } from "../(protected)/remittances/actions";

interface StudentClearance {
  studentId: string;
  fullName: string;
  email: string | null;
  isCleared: boolean;
  isEnrolled: boolean;
  unpaidItems: any[];
}

export default function ClearanceManager({
  department,
  ay,
  term,
  students,
  feeOptions,
  packageRate,
  closed = false
}: {
  department: string;
  ay: string;
  term: string;
  students: StudentClearance[];
  feeOptions: { name: string; amount: number }[]; // <-- UPGRADED
  packageRate: number;
  closed?: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeStudent, setActiveStudent] = useState<StudentClearance | null>(null);
  const [penaltyHistory, setPenaltyHistory] = useState<PenaltyClearanceHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const historyRequestRef = useRef(0);

  const [showProofModal, setShowProofModal] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [channel, setChannel] = useState("GCash");
  const [referenceNo, setReferenceNo] = useState("");
  
  // DYNAMIC COLLECTION LOGIC
  const [collectionType, setCollectionType] = useState(feeOptions[0]?.name || "Departmental Fee (Full Package)");
  const [customCollectionType, setCustomCollectionType] = useState("");
  
  const [paymentMode, setPaymentMode] = useState("Full Payment");
  const [amount, setAmount] = useState<string>((feeOptions[0]?.amount || packageRate).toFixed(2));
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // AUTO-UPDATES AMOUNT WHEN DROPDOWN CHANGES
  const handleCollectionChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setCollectionType(val);
    if (val === "Other" || val === "Penalty Arrears") {
      setAmount("");
    } else {
      const matched = feeOptions.find(f => f.name === val);
      if (matched) setAmount(matched.amount.toFixed(2));
    }
  };

  const handlePaymentModeChange = (mode: string) => {
    setPaymentMode(mode);
    if (mode === "Full Payment") {
      const matched = feeOptions.find(f => f.name === collectionType);
      setAmount((matched?.amount ?? packageRate).toFixed(2));
    } else {
      setAmount("");
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const requestId = ++historyRequestRef.current;
    setActiveStudent(null);
    setPenaltyHistory(null);
    setHistoryError("");
    setHistoryLoading(false);

    const match = students.find(s =>
      s.studentId.toLowerCase() === searchQuery.toLowerCase() ||
      (s.email && s.email.toLowerCase() === searchQuery.toLowerCase())
    );
    if (!match) {
      void clearAlert("Student record not found in clearance roster.");
      return;
    }

    setActiveStudent(match);
    setStudentId(match.studentId);
    setFullName(match.fullName);
    setEmail(match.email || "");
    setPenaltyHistory(null);
    setHistoryError("");
    setHistoryLoading(true);
    try {
      const history = await getClearancePenaltySettlementHistory(department, match.studentId);
      if (historyRequestRef.current === requestId) setPenaltyHistory(history);
    } catch (error) {
      if (historyRequestRef.current === requestId) {
        setHistoryError(error instanceof Error ? error.message : "Penalty settlement history is unavailable.");
      }
    } finally {
      if (historyRequestRef.current === requestId) setHistoryLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        void clearAlert("Receipt must be a PNG, JPEG or WebP image under 5MB.");
        setProofFile(null);
        return;
      }
      setProofFile(file);
    }
  };

  const handleProofSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (closed) return void clearAlert("Online payment submissions are closed for this term.");
    const amountValue = Number(amount);
    if (!studentId || !referenceNo || !proofFile || amount.trim() === "" || !Number.isFinite(amountValue) || amountValue <= 0) {
      return void clearAlert("Please complete all required fields and upload a valid receipt file.");
    }

    const finalParticulars = collectionType === "Other" ? customCollectionType.trim() : collectionType;
    if (!finalParticulars) {
      return void clearAlert("Please specify what this payment is for.");
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("studentId", studentId);
      formData.append("studentName", fullName);
      formData.append("email", email);
      formData.append("paymentChannel", channel);
      formData.append("referenceNo", referenceNo);
      formData.append("particulars", finalParticulars);
      formData.append("amount", amountValue.toFixed(2));
      formData.append("ay", ay);
      formData.append("term", term);
      formData.append("paymentMode", paymentMode);
      formData.append("receipt", proofFile);

      await submitOnlineRemittance(department, formData);

      void clearAlert("Payment proof submitted successfully! Pending officer verification in Remittance Queue.");
      setShowProofModal(false);
      setReferenceNo("");
      setProofFile(null);
      setCustomCollectionType("");
    } catch (err: any) {
      void clearAlert("Error: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <div className="card p-3 border-secondary bg-body-secondary mb-4 shadow-sm text-body">
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-3">
          <form onSubmit={handleSearch} className="d-flex gap-2 flex-grow-1" style={{ maxWidth: '500px' }}>
            <input 
              type="text" 
              className="form-control bg-body text-body border-secondary" 
              placeholder="Enter student ID or email..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-info fw-bold text-dark px-3 d-flex align-items-center gap-1">
              <i className="bi bi-search"></i> Check Clearance
            </button>
          </form>

          <button className="btn btn-success fw-bold text-dark d-flex align-items-center gap-2 px-3 py-2" onClick={() => setShowProofModal(true)} disabled={closed}>
            <i className="bi bi-upload"></i> Submit Payment Proof
          </button>
        </div>
      </div>

      {activeStudent ? (
        <div className="card p-4 border-secondary bg-body shadow-sm text-body">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <div>
              <h5 className="fw-bold mb-1">{activeStudent.fullName}</h5>
              <p className="text-muted small mb-0 font-monospace">ID: {activeStudent.studentId} | Email: {activeStudent.email || 'N/A'}</p>
            </div>
            <div>
              <span className={`badge fs-6 px-3 py-2 ${!activeStudent.isEnrolled ? 'bg-secondary text-white' : activeStudent.isCleared ? 'bg-success text-white' : 'bg-danger text-white'}`}>
                {!activeStudent.isEnrolled ? 'NOT ENROLLED' : activeStudent.isCleared ? 'CLEAR' : 'HOLD / UNPAID DUES'}
              </span>
            </div>
          </div>

          <h6 className="text-muted small fw-semibold mb-2">Unpaid Obligations / Dues</h6>
          {activeStudent.unpaidItems.length === 0 ? (
            <p className="text-success small fw-semibold">{activeStudent.isEnrolled ? `No outstanding obligations. Student is fully cleared for ${term} (${ay}).` : `Not enrolled for ${term} (${ay}). No automatic mandatory-package fee applies, and no clearance certificate is issued.`}</p>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm align-middle text-body border-secondary">
                <thead>
                  <tr className="text-muted small border-bottom border-secondary">
                    <th>Category</th><th>Description</th><th className="text-end">Hours Late</th><th className="text-end">Balance Due</th>
                  </tr>
                </thead>
                <tbody>
                  {activeStudent.unpaidItems.map((item, idx) => (
                    <tr key={idx}>
                      <td>{item.category}</td>
                      <td>{item.itemDescription}</td>
                      <td className="text-end">{formatPenaltyDuration(item.hoursLate) || "—"}</td>
                      <td className="text-end text-danger fw-bold">{fmt(item.balanceDue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <section className="mt-4" aria-label="Penalty payment and community service history">
            <h6 className="text-muted small fw-semibold mb-2">Penalty Settlement History</h6>
            {historyLoading ? (
              <p className="small text-muted mb-0">Loading recorded payments and community-service transactions…</p>
            ) : historyError ? (
              <p className="small text-danger mb-0">{historyError}</p>
            ) : (
              <>
                {penaltyHistory?.penalties.length ? penaltyHistory.penalties.map(penalty => (
                  <div key={penalty.penaltyId} className="border rounded p-3 mb-3">
                    <div className="d-flex justify-content-between flex-wrap gap-2 mb-2">
                      <div>
                        <strong>{penalty.label}</strong>
                        <div className="small text-muted">
                          {penalty.penaltyId} · Assessed {new Date(penalty.assessedDate).toLocaleDateString("en-PH")} · {penalty.term}, {penalty.academicYear}
                        </div>
                        {penalty.hoursLate !== undefined ? (
                          <div className="small text-muted">Original duration: {formatPenaltyDuration(penalty.hoursLate)} late</div>
                        ) : null}
                      </div>
                      <div className="small text-muted text-end">
                        <div>Original assessment: <strong>{fmt(penalty.assessedAmount)}</strong></div>
                        <div>Current penalty status: {penalty.currentStatus}</div>
                      </div>
                    </div>
                    <div className="table-responsive">
                      <table className="table table-sm align-middle mb-0 text-body">
                        <thead>
                          <tr className="text-muted small">
                            <th>Date</th><th>Transaction</th><th>Official Receipt</th>
                            <th className="text-end">Payment / Credit</th><th>Service Rendered</th>
                            <th className="text-end">Balance Before</th><th className="text-end">Balance After</th><th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {penalty.transactions.map((transaction, index) => {
                            const method = transaction.method.toUpperCase();
                            const service = /COMMUNITY_SERVICE|SERVICE/.test(method);
                            const reversal = /REVERSAL/.test(method);
                            const methodLabel = service
                              ? "Community service rendered"
                              : reversal ? "Cash payment reversal" : /LEGACY/.test(method) ? "Historical cash receipt" : "Cash payment";
                            const minutes = transaction.minutesRendered || 0;
                            return (
                              <tr key={index}>
                                <td className="small">{new Date(transaction.date).toLocaleString("en-PH")}</td>
                                <td>{methodLabel}</td>
                                <td className="font-monospace small">{transaction.receiptNumber || "—"}</td>
                                <td className="text-end fw-semibold">
                                  {transaction.amount < 0 ? "−" : ""}{fmt(Math.abs(transaction.amount))}
                                </td>
                                <td>{minutes > 0 ? formatPenaltyDuration(minutes / 60) : "—"}</td>
                                <td className="text-end">{transaction.balanceBefore === undefined ? "—" : fmt(transaction.balanceBefore)}</td>
                                <td className="text-end">{transaction.balanceAfter === undefined ? "—" : fmt(transaction.balanceAfter)}</td>
                                <td>
                                  <span className={`badge ${transaction.status === "voided" || transaction.status === "reversed" ? "bg-warning text-dark" : "bg-success"}`}>
                                    {transaction.status === "voided" ? "Voided" : transaction.status === "reversed" ? "Reversed" : transaction.status === "historical" ? "Historical" : "Recorded"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )) : (
                  <p className="small text-muted">No linked payment or community-service transactions are recorded for this student’s penalties.</p>
                )}
                {penaltyHistory?.unlinkedReceipts.length ? (
                  <div className="border border-warning rounded p-3 mt-3">
                    <h6 className="small fw-semibold text-warning-emphasis">Unlinked penalty / fine receipts</h6>
                    <p className="small text-muted">These receipts belong to the student but do not identify a specific penalty. They are shown as evidence only and are not treated as settlement of an individual fine.</p>
                    <div className="table-responsive">
                      <table className="table table-sm align-middle mb-0 text-body">
                        <thead><tr><th>Date</th><th>Receipt</th><th>Description</th><th className="text-end">Amount</th><th>Status</th></tr></thead>
                        <tbody>
                          {penaltyHistory.unlinkedReceipts.map((receipt, index) => (
                            <tr key={index}>
                              <td>{new Date(receipt.date).toLocaleDateString("en-PH")}</td>
                              <td className="font-monospace">{receipt.receiptNumber}</td>
                              <td>{receipt.description}</td>
                              <td className="text-end">{fmt(receipt.amount)}</td>
                              <td>{receipt.status === "voided" ? "Voided" : "Not linked"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : (
        <div className="text-center text-muted py-5">
          <i className="bi bi-person-check display-4 mb-2 opacity-50"></i>
          <p className="small">Search for a student above to inspect clearance status or click <strong>Submit Payment Proof</strong> to submit e-wallet receipts.</p>
        </div>
      )}

      {/* PROOF MODAL */}
      {showProofModal && (
        <div className="modal fade show d-block" tabIndex={-1} style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <div className="modal-dialog modal-dialog-centered modal-lg">
            <div className="modal-content card border-secondary bg-body text-body shadow-lg clear-theme-modal">
              <div className="modal-header border-secondary">
                <h5 className="modal-title fw-bold text-success"><i className="bi bi-shield-lock-fill me-2"></i>Submit Payment Proof</h5>
                <button type="button" className="btn-close" onClick={() => setShowProofModal(false)}></button>
              </div>
              <form onSubmit={handleProofSubmit}>
                <div className="modal-body">
                  <div className="row g-2 mb-3">
                    <div className="col-md-6">
                      <label className="form-label text-muted small fw-semibold">Student ID</label>
                      <input type="text" className="form-control bg-body text-body border-secondary font-monospace" placeholder="e.g. 22-CECE1-001" value={studentId} onChange={e => setStudentId(e.target.value)} required />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label text-muted small fw-semibold">Full Name</label>
                      <input type="text" className="form-control bg-body text-body border-secondary" placeholder="SURNAME, FIRSTNAME" value={fullName} onChange={e => setFullName(e.target.value)} required />
                    </div>
                  </div>

                  <div className="mb-3">
                    <label className="form-label text-muted small fw-semibold">Receipt Notification Email</label>
                    <input type="email" className="form-control bg-body text-body border-secondary" placeholder="student@example.com" value={email} onChange={e => setEmail(e.target.value)} required />
                  </div>

                  <div className="row g-2 mb-3">
                    <div className="col-md-6">
                      <label className="form-label text-muted small fw-semibold">Channel</label>
                      <select className="form-select bg-body text-body border-secondary" value={channel} onChange={e => setChannel(e.target.value)}>
                        <option value="GCash">GCash</option>
                        <option value="Maya">Maya</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                      </select>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label text-muted small fw-semibold">Reference Number</label>
                      <input type="text" className="form-control bg-body text-body border-secondary font-monospace" placeholder="Ref #" value={referenceNo} onChange={e => setReferenceNo(e.target.value)} required />
                    </div>
                  </div>

                  <div className="row g-2 mb-3">
                    <div className="col-md-6">
                      <label className="form-label text-muted small fw-semibold">Collection Type / Particulars</label>
                      <select className="form-select bg-body text-body border-secondary mb-2" value={collectionType} onChange={handleCollectionChange}>
                        {feeOptions.map((fee, idx) => (
                          <option key={idx} value={fee.name}>{fee.name}</option>
                        ))}
                        <option value="Penalty Arrears">Penalty Arrears</option>
                        <option value="Other">Other (Please specify...)</option>
                      </select>
                      {/* CONDITIONAL RENDER FOR 'OTHER' */}
                      {collectionType === "Other" && (
                        <input type="text" className="form-control bg-body-secondary text-body border-secondary" placeholder="Type specific payment reason..." value={customCollectionType} onChange={e => setCustomCollectionType(e.target.value)} required autoFocus />
                      )}
                    </div>
                    <div className="col-md-6">
                      <label className="form-label text-muted small fw-semibold">Payment Mode & Amount</label>
                      <div className="input-group">
                        <select className="form-select bg-body-secondary text-body border-secondary" style={{ maxWidth: '130px' }} value={paymentMode} onChange={e => handlePaymentModeChange(e.target.value)}>
                          <option value="Full Payment">Full</option>
                          <option value="Installment">Initial Payment / Installment</option>
                        </select>
                        <input type="number" min="0.01" step="0.01" inputMode="decimal" placeholder={paymentMode === "Full Payment" ? "Full package amount" : "Enter initial amount"} className="form-control bg-body text-body border-secondary fw-bold" value={amount} onChange={e => setAmount(e.target.value)} required />
                      </div>
                    </div>
                  </div>

                  <div className="alert border-warning bg-warning bg-opacity-10 text-warning py-2 small mb-3 shadow-sm">
                    <i className="bi bi-shield-exclamation me-2"></i>
                    <strong>Privacy Notice:</strong> Please blur or black out your personal phone number and remaining wallet balance before uploading.
                  </div>

                  <div className="mb-3">
                    <label className="form-label text-muted small fw-semibold">Screenshot / Photo of Receipt</label>
                    <input type="file" className="form-control bg-body text-body border-secondary" accept="image/png,image/jpeg,image/webp" onChange={handleFileChange} required />
                  </div>
                </div>

                <div className="modal-footer border-secondary bg-body-secondary">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowProofModal(false)}>Cancel</button>
                  <button type="submit" className="btn btn-success btn-sm fw-bold px-4 text-dark" disabled={isSubmitting || closed}>
                    {isSubmitting ? "Submitting Proof..." : "Submit Payment Proof"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}