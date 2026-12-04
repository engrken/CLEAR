"use client";

import { useMemo, useState } from "react";
import { generateArrearsReconciliationReport } from "./arrears-reconciliation-actions";

type PeriodOption = { ay: string; term: string; label: string };
type ReportRow = {
  key: string;
  studentId: string;
  fullName: string;
  yearLevel: string;
  obligationType: "Penalty" | "Collectible";
  originAY: string;
  originTerm: string;
  category: string;
  itemDescription: string;
  assessmentDate: string | null;
  assessedAmount: number | null;
  settledAmount: number | null;
  balanceDue: number;
  basisStatus: "VERIFIED" | "REVIEW" | "INCOMPLETE";
  status: string;
  note: string | null;
};
type ReportResult = {
  organizationName: string;
  asOfAY: string;
  asOfTerm: string;
  generatedAt: string;
  generatedBy: string;
  rows: ReportRow[];
  totals: {
    obligationCount: number;
    studentCount: number;
    penaltyCount: number;
    collectibleCount: number;
    penaltyOutstanding: number;
    collectibleOutstanding: number;
    totalOutstanding: number;
    knownAssessedTotal: number;
    knownSettledTotal: number;
    incompleteCount: number;
  };
};

const PRINT_CSS = "@media print { " +
  "body.clear-print-arrears * { visibility: hidden !important; } " +
  "body.clear-print-arrears .clear-arrears-print-root, " +
  "body.clear-print-arrears .clear-arrears-print-root * { visibility: visible !important; } " +
  "body.clear-print-arrears .clear-arrears-print-root { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; margin: 0 !important; padding: 0.2in !important; background: #fff !important; color: #000 !important; } " +
  "body.clear-print-arrears .table { font-size: 8pt !important; } " +
  "body.clear-print-arrears .table td, body.clear-print-arrears .table th { padding: 0.22rem !important; } " +
  "}";

function pesos(value: number | null): string {
  if (value === null) return "Not established";
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(value);
}

function periodLabel(ay: string, term: string): string {
  return term + " (" + ay + ")";
}

function generatedLabel(value: string): string {
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(new Date(value));
}

export default function ArrearsReconciliationReport({
  department,
  orgName,
  defaultAy,
  defaultTerm,
  periodOptions,
}: {
  department: string;
  orgName: string;
  defaultAy: string;
  defaultTerm: string;
  periodOptions: PeriodOption[];
}) {
  const defaultKey = defaultAy + "|" + defaultTerm;
  const [selectedPeriod, setSelectedPeriod] = useState(
    periodOptions.some((option) => option.ay + "|" + option.term === defaultKey)
      ? defaultKey
      : periodOptions.length
        ? periodOptions[periodOptions.length - 1].ay + "|" + periodOptions[periodOptions.length - 1].term
        : defaultKey
  );
  const [report, setReport] = useState<ReportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [originFilter, setOriginFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");

  const selected = selectedPeriod.split("|");
  const selectedAY = selected[0] || defaultAy;
  const selectedTerm = selected[1] || defaultTerm;

  const originOptions = useMemo(() => {
    if (!report) return [];
    const values = new Map<string, string>();
    for (const row of report.rows) {
      const key = row.originAY + "|" + row.originTerm;
      values.set(key, periodLabel(row.originAY, row.originTerm));
    }
    return Array.from(values.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [report]);

  const visibleRows = useMemo(() => {
    if (!report) return [];
    const search = query.trim().toLowerCase();
    return report.rows.filter((row) => {
      if (originFilter !== "all" && row.originAY + "|" + row.originTerm !== originFilter) return false;
      if (typeFilter !== "all" && row.obligationType.toLowerCase() !== typeFilter) return false;
      if (!search) return true;
      return [
        row.studentId, row.fullName, row.yearLevel, row.category, row.itemDescription,
        row.originAY, row.originTerm, row.status, row.note || "",
      ].join(" ").toLowerCase().includes(search);
    });
  }, [report, query, originFilter, typeFilter]);

  async function generate() {
    if (busy) return;
    setBusy(true);
    setError("");
    setReport(null);
    setOriginFilter("all");
    setQuery("");
    try {
      const result = await generateArrearsReconciliationReport(department, selectedAY, selectedTerm);
      setReport(result as ReportResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate the arrears reconciliation report.");
    } finally {
      setBusy(false);
    }
  }

  async function exportExcel() {
    if (!report || visibleRows.length === 0) return;
    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.utils.book_new();
      const summary = [
        ["CLEAR System — Arrears Reconciliation Report"],
        ["Organization", report.organizationName || orgName],
        ["Reporting period", periodLabel(report.asOfAY, report.asOfTerm)],
        ["Generated (PHT)", generatedLabel(report.generatedAt)],
        ["Generated by", report.generatedBy],
        [],
        ["Metric", "Value"],
        ["Students with arrears", report.totals.studentCount],
        ["Outstanding penalties", report.totals.penaltyOutstanding],
        ["Outstanding collectibles", report.totals.collectibleOutstanding],
        ["Total outstanding arrears", report.totals.totalOutstanding],
        ["Known assessed total", report.totals.knownAssessedTotal],
        ["Known paid / credited for listed open obligations", report.totals.knownSettledTotal],
        ["Rows requiring reconciliation", report.totals.incompleteCount],
        ["Detail filter", "Type: " + typeFilter + "; Origin: " + originFilter + "; Search: " + (query || "none")],
        [],
        ["Note", "Only recognized student-linked, unpaid assessments from the selected period and earlier periods are included. Incomplete amount bases are not guessed."],
      ];
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(summary), "Summary");

      const detail = visibleRows.map((row) => ({
        "Student ID": row.studentId,
        "Student Name": row.fullName,
        "Year Level": row.yearLevel,
        "Origin Academic Year": row.originAY,
        "Origin Period": row.originTerm,
        "Obligation Type": row.obligationType,
        "Category": row.category,
        "Particulars": row.itemDescription,
        "Assessment Date": row.assessmentDate || "",
        "Original Assessed (PHP)": row.assessedAmount,
        "Paid / Credited (PHP)": row.settledAmount,
        "Outstanding (PHP)": row.balanceDue,
        "Status": row.status,
        "Basis Status": row.basisStatus,
        "Review Note": row.note || "",
      }));
      const detailSheet = XLSX.utils.json_to_sheet(detail);
      detailSheet["!cols"] = [
        { wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 20 }, { wch: 16 },
        { wch: 16 }, { wch: 22 }, { wch: 36 }, { wch: 16 }, { wch: 20 },
        { wch: 20 }, { wch: 20 }, { wch: 24 }, { wch: 16 }, { wch: 64 },
      ];
      XLSX.utils.book_append_sheet(workbook, detailSheet, "Outstanding Arrears");

      const safeAY = report.asOfAY.replace(/[^A-Za-z0-9]+/g, "-");
      const safeTerm = report.asOfTerm.replace(/[^A-Za-z0-9]+/g, "-");
      XLSX.writeFile(workbook, "CLEAR-Arrears-" + safeAY + "-" + safeTerm + ".xlsx");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Excel export failed.");
    }
  }

  function printToPdf() {
    if (!report) return;
    const cleanup = () => {
      document.body.classList.remove("clear-print-arrears");
      window.removeEventListener("afterprint", cleanup);
    };
    document.body.classList.add("clear-print-arrears");
    window.addEventListener("afterprint", cleanup);
    window.print();
  }

  return (
    <section className="card p-3 p-md-4 border-secondary shadow-sm mb-4" aria-labelledby="arrears-report-heading">
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h5 id="arrears-report-heading" className="fw-bold text-info mb-1">
            <i className="bi bi-clipboard-data me-2" />Arrears Reconciliation Report
          </h5>
          <p className="small text-muted mb-0">
            Automatically consolidate recognized outstanding student penalties and collectibles from the selected reporting period and all earlier periods.
          </p>
        </div>
        <span className="badge text-bg-light border">Read-only financial report</span>
      </div>

      <div className="row g-2 align-items-end d-print-none mb-3">
        <div className="col-12 col-md-7">
          <label className="form-label fw-semibold" htmlFor="arrears-as-of-period">Reporting period</label>
          <select
            id="arrears-as-of-period"
            className="form-select"
            value={selectedPeriod}
            onChange={(event) => {
              setSelectedPeriod(event.target.value);
              setReport(null);
              setError("");
            }}
            disabled={busy}
          >
            {periodOptions.map((option) => (
              <option key={option.ay + "|" + option.term} value={option.ay + "|" + option.term}>{option.label}</option>
            ))}
          </select>
          <div className="form-text">Select the semester being reconciled. The report lists recognized student-linked obligations from that semester and all earlier periods that remain unpaid at generation time. Balances are live, not an archived snapshot of a past date.</div>
        </div>
        <div className="col-12 col-md-5 d-grid">
          <button type="button" className="btn btn-info fw-bold" disabled={busy || periodOptions.length === 0} onClick={generate}>
            {busy
              ? <><span className="spinner-border spinner-border-sm me-2" />Generating report…</>
              : <><i className="bi bi-file-earmark-bar-graph me-2" />Generate Arrears Report</>}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      {!report && !error && (
        <div className="border rounded p-3 text-center text-muted">
          <i className="bi bi-file-earmark-spreadsheet fs-3 d-block mb-2" />
          Select a reporting period and generate the report. No financial balances are changed.
        </div>
      )}

      {report && (
        <>
          <div className="clear-arrears-print-root">
            <div className="mb-3">
              <h4 className="fw-bold text-center mb-1">ARREARS RECONCILIATION REPORT</h4>
              <div className="text-center fw-semibold">{report.organizationName || orgName}</div>
              <div className="text-center small">Reporting period: {periodLabel(report.asOfAY, report.asOfTerm)}</div>
              <div className="text-center text-muted small">Generated {generatedLabel(report.generatedAt)} by {report.generatedBy}</div>
              <div className="text-center text-muted small">Balances shown are current at generation time; this is not an archived historical snapshot.</div>
            </div>

            <div className="row g-2 mb-3">
              <div className="col-6 col-lg-3">
                <div className="border rounded p-2 h-100">
                  <div className="small text-muted">Students with arrears</div>
                  <div className="fs-5 fw-bold">{report.totals.studentCount}</div>
                </div>
              </div>
              <div className="col-6 col-lg-3">
                <div className="border rounded p-2 h-100">
                  <div className="small text-muted">Outstanding penalties</div>
                  <div className="fw-bold">{pesos(report.totals.penaltyOutstanding)}</div>
                </div>
              </div>
              <div className="col-6 col-lg-3">
                <div className="border rounded p-2 h-100">
                  <div className="small text-muted">Outstanding collectibles</div>
                  <div className="fw-bold">{pesos(report.totals.collectibleOutstanding)}</div>
                </div>
              </div>
              <div className="col-6 col-lg-3">
                <div className="border rounded p-2 h-100">
                  <div className="small text-muted">Total outstanding arrears</div>
                  <div className="fs-5 fw-bold text-danger">{pesos(report.totals.totalOutstanding)}</div>
                </div>
              </div>
            </div>

            <div className="row g-2 mb-3 small">
              <div className="col-12 col-md-4"><strong>Known assessed total:</strong> {pesos(report.totals.knownAssessedTotal)}</div>
              <div className="col-12 col-md-4"><strong>Known paid / credited for listed open obligations:</strong> {pesos(report.totals.knownSettledTotal)}</div>
              <div className="col-12 col-md-4"><strong>Rows requiring review:</strong> {report.totals.incompleteCount}</div>
            </div>

            <div className="d-flex flex-wrap align-items-end justify-content-between gap-2 mb-2 d-print-none">
              <div className="small text-muted">
                Showing {visibleRows.length.toLocaleString()} of {report.rows.length.toLocaleString()} outstanding obligation(s).
              </div>
              <div className="d-flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline-success btn-sm" onClick={exportExcel} disabled={visibleRows.length === 0}>
                  <i className="bi bi-file-earmark-excel me-1" />Export Excel
                </button>
                <button type="button" className="btn btn-outline-primary btn-sm" onClick={printToPdf}>
                  <i className="bi bi-file-earmark-pdf me-1" />Print / Save PDF
                </button>
              </div>
            </div>

            <div className="row g-2 mb-3 d-print-none">
              <div className="col-12 col-md-5">
                <label className="form-label small fw-semibold" htmlFor="arrears-search">Search students or obligations</label>
                <input id="arrears-search" className="form-control form-control-sm" value={query}
                  onChange={(event) => setQuery(event.target.value)} placeholder="Student ID, name, item, category…" />
              </div>
              <div className="col-12 col-md-4">
                <label className="form-label small fw-semibold" htmlFor="arrears-origin-filter">Origin period</label>
                <select id="arrears-origin-filter" className="form-select form-select-sm" value={originFilter}
                  onChange={(event) => setOriginFilter(event.target.value)}>
                  <option value="all">All included periods</option>
                  {originOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
              <div className="col-12 col-md-3">
                <label className="form-label small fw-semibold" htmlFor="arrears-type-filter">Obligation type</label>
                <select id="arrears-type-filter" className="form-select form-select-sm" value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value)}>
                  <option value="all">All types</option>
                  <option value="penalty">Penalties</option>
                  <option value="collectible">Collectibles</option>
                </select>
              </div>
            </div>

            {report.rows.length === 0 ? (
              <div className="alert alert-success">No recognized student-linked penalties or collectibles from the selected reporting period or earlier periods are outstanding.</div>
            ) : visibleRows.length === 0 ? (
              <div className="alert alert-info">No rows match the current report filters.</div>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm table-bordered align-middle">
                  <thead className="table-light">
                    <tr>
                      <th>Student ID</th>
                      <th>Student</th>
                      <th>Origin period</th>
                      <th>Type / category</th>
                      <th>Particulars</th>
                      <th className="text-end">Assessed</th>
                      <th className="text-end">Paid / credited</th>
                      <th className="text-end">Outstanding</th>
                      <th>Basis</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr key={row.key}>
                        <td className="text-nowrap">{row.studentId}</td>
                        <td>{row.fullName}<div className="small text-muted">{row.yearLevel}</div></td>
                        <td className="text-nowrap">{row.originTerm}<div className="small text-muted">{row.originAY}</div></td>
                        <td>{row.obligationType}<div className="small text-muted">{row.category}</div></td>
                        <td>{row.itemDescription}
                          {row.assessmentDate ? <div className="small text-muted">Assessed {row.assessmentDate}</div> : null}
                          {row.note ? <div className="small text-danger mt-1">{row.note}</div> : null}
                        </td>
                        <td className="text-end text-nowrap">{pesos(row.assessedAmount)}</td>
                        <td className="text-end text-nowrap">{pesos(row.settledAmount)}</td>
                        <td className="text-end text-nowrap fw-semibold">{pesos(row.balanceDue)}</td>
                        <td>
                          {row.basisStatus === "VERIFIED"
                            ? <span className="badge text-bg-success">Verified</span>
                            : row.basisStatus === "REVIEW"
                              ? <span className="badge text-bg-warning">Review</span>
                              : <span className="badge text-bg-danger">Incomplete</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="fw-bold">
                      <td colSpan={7}>Outstanding total for displayed rows</td>
                      <td className="text-end">{pesos(visibleRows.reduce((sum, row) => sum + row.balanceDue, 0))}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            <div className="small text-muted mt-3">
              <strong>Reconciliation basis:</strong> The report lists only recognized student-linked historical obligations that remain outstanding. Penalty assessment amounts use the stored assessment or settlement history where available. Collectible assessment amounts use the matching original standalone fee setup. Unlinked organization dues and unassessed package fees are excluded. Incomplete bases are flagged, not estimated.
            </div>
            <div className="row g-4 mt-4 d-none d-print-flex">
              <div className="col-6 text-center"><div className="border-top pt-2">Prepared by</div></div>
              <div className="col-6 text-center"><div className="border-top pt-2">Reviewed / Approved by</div></div>
            </div>
          </div>
          <div className="small text-muted mt-3 d-print-none">
            Report generation is recorded in the tenant system log. Exporting or printing does not post payments or modify assessments.
          </div>
        </>
      )}

      <style>{PRINT_CSS}</style>
    </section>
  );
}
