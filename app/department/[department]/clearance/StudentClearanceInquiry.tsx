'use client';

import { useEffect, useRef, useState } from 'react';
import FirstPartyClearanceQr from './FirstPartyClearanceQr';
import { formatPenaltyDuration } from '@/lib/penalty-clearance-status';

type Stage = 'identity' | 'code' | 'result';
type HoldReason = {
  kind: 'enrollment' | 'package' | 'penalty' | 'collectible' | 'previous_period' | 'cash_advance' | 'assessment';
  label: string;
  amountCentavos: number | null;
  hoursLate?: number;
  academicYear?: string;
  term?: string;
};

type StudentPenaltyHistoryTransaction = {
  date: string;
  type: 'cash_payment' | 'cash_reversal' | 'community_service';
  amountCentavos: number;
  minutesRendered: number;
  status: 'recorded' | 'reversed' | 'voided' | 'historical';
  academicYear: string;
  term: string;
};

type StudentPenaltyHistoryItem = {
  label: string;
  hoursLate?: number;
  assessedDate: string;
  academicYear: string;
  term: string;
  transactions: StudentPenaltyHistoryTransaction[];
};

type StudentClearance = {
  status: 'cleared' | 'hold' | 'not_enrolled';
  ay: string;
  term: string;
  studentName: null;
  studentId: null;
  outstandingCentavos: null;
  unpaidItems: null;
  holdReasons: HoldReason[];
  penaltyHistory?: StudentPenaltyHistoryItem[];
  qrToken: string | null;
};

const moneyLabel = (cents: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(cents / 100);

const requiredAction: Record<HoldReason['kind'], string> = {
  enrollment: 'Ask your department administrator to confirm your enrollment for this term.',
  package: 'Review your departmental package payment with the authorized treasurer.',
  penalty: 'Contact your assigned officer to confirm fine settlement or approved community-service credit.',
  collectible: 'Ask the authorized treasury officer how to settle or correct this assessment.',
  previous_period: 'This obligation is from an earlier term. Request previous-period arrears assistance.',
  cash_advance: 'Submit the required liquidation records to the responsible officer. This is not a payment balance.',
  assessment: 'Check the assessment with your department treasurer or authorized officer.',
};

function validReasons(value: unknown): value is HoldReason[] {
  return Array.isArray(value) && value.length <= 500 && value.every(reason => {
    if (!reason || typeof reason !== 'object') return false;
    const r = reason as Record<string, unknown>;
    return Object.hasOwn(requiredAction, r.kind as string) &&
      typeof r.label === 'string' && r.label.length > 0 && r.label.length <= 110 &&
      (r.amountCentavos === null ||
        (typeof r.amountCentavos === 'number' && Number.isSafeInteger(r.amountCentavos) && r.amountCentavos >= 0)) &&
      (r.hoursLate === undefined || (typeof r.hoursLate === 'number' && Number.isFinite(r.hoursLate) && r.hoursLate > 0 && r.hoursLate <= 100000)) &&
      (r.academicYear === undefined || (typeof r.academicYear === 'string' && r.academicYear.length <= 110)) &&
      (r.term === undefined || (typeof r.term === 'string' && r.term.length <= 110)) &&
      (r.kind !== 'cash_advance' || r.amountCentavos === null) &&
      (r.kind !== 'enrollment' || r.amountCentavos === null);
  });
}

function validPenaltyHistory(value: unknown): value is StudentPenaltyHistoryItem[] {
  return Array.isArray(value) && value.length <= 1000 && value.every(item => {
    if (!item || typeof item !== 'object') return false;
    const row = item as Record<string, unknown>;
    if (['penaltyId', 'assessedAmountCentavos', 'currentStatus', 'receiptNumber', 'balanceBefore', 'balanceAfter', 'recordedBy', 'note']
      .some(key => Object.hasOwn(row, key))) return false;
    const dateIsValid = (date: unknown) =>
      typeof date === 'string' && date.length <= 40 && Number.isFinite(Date.parse(date));
    const hoursValid = row.hoursLate === undefined ||
      (typeof row.hoursLate === 'number' && Number.isFinite(row.hoursLate) && row.hoursLate > 0 && row.hoursLate <= 100000);
    if (typeof row.label !== 'string' || row.label.length < 1 || row.label.length > 200 ||
        !dateIsValid(row.assessedDate) || typeof row.academicYear !== 'string' ||
        row.academicYear.length > 110 || typeof row.term !== 'string' || row.term.length > 110 ||
        !hoursValid || !Array.isArray(row.transactions) || row.transactions.length > 500) return false;
    return row.transactions.every(transaction => {
      if (!transaction || typeof transaction !== 'object') return false;
      const tx = transaction as Record<string, unknown>;
      if (['method', 'receiptNumber', 'balanceBeforeCentavos', 'balanceAfterCentavos', 'recordedBy', 'note', 'penaltyId']
        .some(key => Object.hasOwn(tx, key))) return false;
      return dateIsValid(tx.date) &&
        ['cash_payment', 'cash_reversal', 'community_service'].includes(String(tx.type)) &&
        typeof tx.amountCentavos === 'number' && Number.isSafeInteger(tx.amountCentavos) &&
        Math.abs(tx.amountCentavos) <= Number.MAX_SAFE_INTEGER &&
        typeof tx.minutesRendered === 'number' && Number.isSafeInteger(tx.minutesRendered) &&
        tx.minutesRendered >= 0 && tx.minutesRendered <= 1000000 &&
        ['recorded', 'reversed', 'voided', 'historical'].includes(String(tx.status)) &&
        typeof tx.academicYear === 'string' && tx.academicYear.length <= 110 &&
        typeof tx.term === 'string' && tx.term.length <= 110;
    });
  });
}

const friendlyError = (status: number) =>
  status === 429
    ? 'Too many verification attempts. Please try again later.'
    : status === 400 || status === 401
      ? 'The code or registered student credentials could not be verified.'
      : 'Clearance verification is unavailable at the moment. Please try again later.';

/** Only render encrypted first-party certificate URLs returned by CLEAR. */
function validStudentQrUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1800) return false;
  try {
    const url = new URL(value);
    const trusted = url.origin === window.location.origin ||
      url.origin === 'https://clearsys.vercel.app';
    const secure = url.protocol === 'https:' ||
      (url.origin === window.location.origin && url.protocol === 'http:' &&
        (url.hostname === 'localhost' || url.hostname === '127.0.0.1'));
    return trusted && secure &&
      url.pathname === '/clearance/verify' && !url.hash &&
      url.searchParams.size === 1 &&
      /^v3\.[A-Za-z0-9_-]{60,900}$/.test(url.searchParams.get('token') || '');
  } catch { return false; }
}

/** OTP-gated student self-service with own-record hold reasons. Authorization is server-enforced. */
export default function StudentClearanceInquiry({
  department,
  organizationName,
  academicYear,
  term,
}: {
  department: string;
  organizationName: string;
  academicYear: string;
  term: string;
}) {
  const [studentId, setStudentId] = useState('');
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<Stage>('identity');
  const [result, setResult] = useState<StudentClearance | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Ephemeral local UI metrics only: no student identifiers, balances or OTP.
  const [lookupTiming, setLookupTiming] = useState<{ totalMs: number; clearanceMs: number | null } | null>(null);
  const tokenRef = useRef<string | null>(null);
  const api = '/api/mobile/orgs/' + encodeURIComponent(department);

  // Legacy bookmark URLs may contain a student ID/email in the query string.
  // Remove these from the address/history. Never transmit them as a GET query.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('q')) {
      url.searchParams.delete('q');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, []);

  useEffect(() => () => {
    const bearer = tokenRef.current;
    tokenRef.current = null;
    if (bearer) {
      void fetch(api + '/clearance/auth/session', {
        method: 'DELETE',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + bearer },
        keepalive: true,
      }).catch(() => {});
    }
  }, [api]);

  const postCode = async (path: string, payload: Record<string, string>) => {
    const response = await fetch(api + path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(friendlyError(response.status));
    return data;
  };

  const sendCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!studentId.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registeredEmail.trim())) {
      setError('Enter your student ID and registered email address.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await postCode('/clearance/auth/request-code', {
        studentId: studentId.trim(),
        email: registeredEmail.trim().toLowerCase(),
      });
      // Always show a generic success regardless of account existence.
      setNotice('If the student ID and registered email match, a verification code has been sent.');
      setStage('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request a code.');
    } finally {
      setBusy(false);
    }
  };

  const checkOwn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the six-digit verification code.');
      return;
    }
    setBusy(true);
    setError('');
    setLookupTiming(null);
    const startedAt = performance.now();
    try {
      const auth = await postCode('/clearance/auth/verify-code', {
        studentId: studentId.trim(),
        email: registeredEmail.trim().toLowerCase(),
        code,
      });
      if (typeof auth?.token !== 'string') throw new Error('Verification could not be completed.');
      tokenRef.current = auth.token;
      const response = await fetch(api + '/clearance', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + auth.token, Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(friendlyError(response.status));
      const privateResult: StudentClearance = await response.json();
      if (!['cleared', 'hold', 'not_enrolled'].includes(privateResult.status) ||
        privateResult.studentName !== null || privateResult.unpaidItems !== null ||
        privateResult.studentId !== null || privateResult.outstandingCentavos !== null ||
        !validReasons(privateResult.holdReasons) ||
        (privateResult.penaltyHistory !== undefined && !validPenaltyHistory(privateResult.penaltyHistory)) ||
        (privateResult.status === 'cleared' && privateResult.holdReasons.length !== 0) ||
        (privateResult.status !== 'cleared' && privateResult.holdReasons.length === 0) ||
        (privateResult.status === 'not_enrolled' &&
          !privateResult.holdReasons.some(r => r.kind === 'enrollment')) ||
        (privateResult.status !== 'cleared' && privateResult.qrToken !== null) ||
        (privateResult.qrToken !== null && !validStudentQrUrl(privateResult.qrToken)))
        throw new Error('Verification response could not be validated.');
      const timing = response.headers.get('Server-Timing') || '';
      const parsed = /(?:^|,)\s*clearance;dur=([0-9.]+)/.exec(timing);
      const clearanceMs = parsed ? Number(parsed[1]) : null;
      setLookupTiming({
        totalMs: Math.max(0, performance.now() - startedAt),
        clearanceMs: clearanceMs !== null && Number.isFinite(clearanceMs) ? clearanceMs : null,
      });
      setResult(privateResult);
      setCode('');
      setStage('result');
      setNotice('');
    } catch (err) {
      const bearer = tokenRef.current;
      tokenRef.current = null;
      if (bearer) void fetch(api + '/clearance/auth/session', {
        method: 'DELETE', credentials: 'same-origin', cache: 'no-store',
        headers: { Authorization: 'Bearer ' + bearer },
      }).catch(() => {});
      setError(err instanceof Error ? err.message : 'Unable to check clearance.');
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    const bearer = tokenRef.current;
    tokenRef.current = null;
    setCode('');
    setStudentId('');
    setRegisteredEmail('');
    setNotice('');
    setError('');
    setResult(null);
    setLookupTiming(null);
    setStage('identity');
    if (bearer) void fetch(api + '/clearance/auth/session', {
      method: 'DELETE', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + bearer },
    }).catch(() => {});
  };

  // On shared devices, clear any displayed status on tab switching or after
  // a short viewing window; this also revokes the in-memory student session.
  useEffect(() => {
    if (stage !== 'result') return;
    const timeout = window.setTimeout(() => void finish(), 2 * 60_000);
    const hide = () => {
      if (document.visibilityState === 'hidden') void finish();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [stage]);

  return (
    <section className="card border-secondary bg-body shadow-sm p-3 p-md-4">
      <h1 className="h4 text-info fw-bold">Private student clearance inquiry</h1>
      <p className="text-muted">
        {organizationName} · {term} ({academicYear}). Verify the email linked to your
        official student record to see your own live clearance status and pending requirements.
      </p>
      {notice && <div className="alert alert-info" role="status">{notice}</div>}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      {stage === 'identity' && (
        <form onSubmit={sendCode} autoComplete="off">
          <label className="form-label" htmlFor="student-clearance-school-id">Your student ID</label>
          <input id="student-clearance-school-id" className="form-control mb-3" autoComplete="off"
            maxLength={80} required value={studentId} onChange={e => setStudentId(e.target.value)} />
          <label className="form-label" htmlFor="student-clearance-email">Registered school email</label>
          <input id="student-clearance-email" className="form-control mb-3" type="email"
            maxLength={254} required autoComplete="email" value={registeredEmail}
            onChange={e => setRegisteredEmail(e.target.value)} />
          <button type="submit" disabled={busy} className="btn btn-primary w-100">
            {busy ? 'Requesting verification…' : 'Send verification code'}
          </button>
        </form>
      )}

      {stage === 'code' && (
        <form onSubmit={checkOwn} autoComplete="off">
          <label className="form-label" htmlFor="student-clearance-otp">Six-digit code</label>
          <input id="student-clearance-otp" className="form-control mb-3" type="text"
            inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
            pattern="[0-9]{6}" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <button type="submit" disabled={busy || code.length !== 6} className="btn btn-primary w-100">
            {busy ? 'Checking clearance…' : 'Verify and check my clearance'}
          </button>
          <button type="button" disabled={busy} className="btn btn-link mt-2" onClick={() => {
            setStage('identity'); setCode(''); setError(''); setNotice('');
          }}>
            Use another registered email
          </button>
        </form>
      )}

      {stage === 'result' && result && (
        <div role="status" aria-live="polite">
          <div className={'alert ' + (result.status === 'cleared' ? 'alert-success' : 'alert-warning')}>
            <strong>{result.status === 'cleared' ? 'CLEARED' : result.status === 'not_enrolled' ? 'NOT ENROLLED THIS TERM' : 'CLEARANCE ON HOLD'}</strong>
            <p className="mb-0">As of {result.term} ({result.ay}){result.status === 'not_enrolled' ? ' — no new mandatory package fee applies' : ''}</p>
          </div>
          {result.status === 'cleared' && result.qrToken ? (
            <div className="text-center my-3 p-3 rounded border border-success"
              aria-label="My clearance QR certificate">
              <h2 className="h6 text-success fw-bold">My clearance QR code</h2>
              <p className="small text-muted">
                Present this QR to your adviser or authorized clearance officer for scanning.
              </p>
              <FirstPartyClearanceQr url={result.qrToken} />
              <p className="small text-muted mt-2 mb-1">
                Verification checks your clearance live. The certificate expires in seven days
                or earlier if your enrollment or financial status changes.
              </p>
              <p className="small text-muted mb-0">
                A QR verifies status, not identity. Show your school ID too. Keep your QR private.
              </p>
            </div>
          ) : result.status === 'cleared' ? (
            <p className="small text-muted">
              QR unavailable for a closed academic period. Contact your clearance officer.
            </p>
          ) : (
            <>
              <section className="card border-secondary bg-body p-3 mb-3" aria-label="Reasons clearance cannot be signed">
                <h2 className="h6 fw-bold mb-2">Why your clearance is not ready for signing</h2>
                <p className="small text-muted">
                  These are your own recorded pending requirements as of this check.
                  Only your verified student session can see them.
                </p>
                <ul className="list-group list-group-flush">
                  {result.holdReasons.map((reason, index) => (
                    <li key={index} className="list-group-item bg-transparent px-0 py-3">
                      <div className="d-flex justify-content-between align-items-start gap-3 flex-wrap">
                        <strong>{reason.label}</strong>
                        {reason.amountCentavos !== null ? (
                          <span className="fw-bold text-danger">
                            {moneyLabel(reason.amountCentavos)}
                          </span>
                        ) : (
                          <span className="badge bg-warning text-dark">Action required</span>
                        )}
                      </div>
                      {reason.hoursLate !== undefined && formatPenaltyDuration(reason.hoursLate) && (
                        <p className="small text-muted mb-1">
                          Assessed duration: {formatPenaltyDuration(reason.hoursLate)} late
                        </p>
                      )}
                      {(reason.academicYear || reason.term) && (
                        <p className="small text-muted mb-1">
                          Previous period: {[reason.term, reason.academicYear].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <p className="small text-muted mb-0">{requiredAction[reason.kind]}</p>
                    </li>
                  ))}
                </ul>
                <p className="small text-muted mt-3 mb-0">
                  This is a live clearance explanation, not a receipt or payment instruction.
                  If you have already settled an item, ask the appropriate officer to verify
                  and update its official record. No QR can be issued until requirements are cleared.
                </p>
              </section>
            </>
          )}
          {result.penaltyHistory?.length ? (
            <section className="card border-secondary bg-body p-3 mb-3" aria-label="Penalty payment and community-service history">
              <h2 className="h6 fw-bold mb-2">Penalty settlement history</h2>
              <p className="small text-muted">
                Recorded payments and verified community service for your penalties, as available in CLEAR.
              </p>
              {result.penaltyHistory.map((penalty, index) => (
                <div key={index} className="border-top py-3">
                  <strong>{penalty.label}</strong>
                  <p className="small text-muted mb-2">
                    {[penalty.term, penalty.academicYear].filter(Boolean).join(' · ')}
                    {penalty.hoursLate !== undefined && formatPenaltyDuration(penalty.hoursLate)
                      ? ` · Originally ${formatPenaltyDuration(penalty.hoursLate)} late`
                      : ''}
                  </p>
                  <ul className="list-group list-group-flush">
                    {penalty.transactions.map((transaction, txIndex) => {
                      const methodLabel = transaction.type === 'community_service'
                        ? 'Community service rendered'
                        : transaction.type === 'cash_reversal' ? 'Cash payment reversal' : 'Cash payment';
                      const prefix = transaction.amountCentavos < 0 ? '−' : '';
                      const period = [transaction.term, transaction.academicYear].filter(Boolean).join(' · ');
                      return (
                        <li key={txIndex} className="list-group-item bg-transparent px-0 py-2">
                          <div className="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                            <strong className="small">{methodLabel}</strong>
                            <strong className="small">{prefix}{moneyLabel(Math.abs(transaction.amountCentavos))}</strong>
                          </div>
                          <p className="small text-muted mb-0">
                            {new Date(transaction.date).toLocaleString('en-PH')}
                            {period ? ` · ${period}` : ''}
                          </p>
                          {transaction.minutesRendered > 0 ? (
                            <p className="small text-muted mb-0">
                              Verified service rendered: {formatPenaltyDuration(transaction.minutesRendered / 60)}
                            </p>
                          ) : null}
                          {transaction.status !== 'recorded' ? (
                            <p className="small text-muted mb-0">
                              {transaction.status === 'voided' ? 'Receipt voided' : transaction.status === 'reversed' ? 'Reversal recorded' : 'Historical record'}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          ) : null}
          {lookupTiming && (
            <p className="small text-muted" aria-label="Clearance request loading time">
              Loaded in {(lookupTiming.totalMs / 1000).toFixed(2)} seconds
              {lookupTiming.clearanceMs !== null
                ? ` (clearance calculation: ${(lookupTiming.clearanceMs / 1000).toFixed(2)} s)`
                : ''}. Timing is shown only on your screen and is not stored.
            </p>
          )}
          <button type="button" onClick={finish} className="btn btn-outline-secondary w-100">
            Finish private inquiry
          </button>
        </div>
      )}

      <p className="small text-muted mt-3 mb-0">
        Your verification code expires after five minutes. Your temporary access expires
        after ten minutes. If your email is missing, contact your tenant administrator;
        knowing a student ID alone cannot authorize access.
      </p>
    </section>
  );
}
