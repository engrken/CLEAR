'use client';

import { useActionState } from 'react';
import {
  revokeBootstrapAdminAction,
  type BootstrapRevocationState,
} from './super-admin-actions';

const initialState: BootstrapRevocationState = {
  status: 'idle',
  message: '',
};

export function BootstrapAdminRevocationPanel({
  bootstrapEmail,
  revokedAt,
  revokedByEmail,
  reason,
  canRevoke,
}: {
  bootstrapEmail: string;
  revokedAt: Date | null;
  revokedByEmail: string | null;
  reason: string | null;
  canRevoke: boolean;
}) {
  const [state, formAction, pending] = useActionState(revokeBootstrapAdminAction, initialState);

  if (revokedAt) {
    return (
      <div className="border border-danger rounded p-3 mt-3" role="status">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
          <strong className="text-danger">Bootstrap administrator permanently revoked</strong>
          <span className="badge bg-danger">Revoked</span>
        </div>
        <p className="small text-secondary mb-1">
          {bootstrapEmail} no longer has platform administrator access.
        </p>
        <p className="small text-secondary mb-1">
          Revoked by {revokedByEmail || 'unknown'} on{' '}
          {revokedAt.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} PHT.
        </p>
        {reason && <p className="small text-secondary mb-0">Reason: {reason}</p>}
      </div>
    );
  }

  return (
    <div className="border border-warning rounded p-3 mt-3">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
        <strong className="text-warning">Bootstrap break-glass administrator</strong>
        <span className="badge bg-warning text-dark">Environment-configured break-glass identity</span>
      </div>
      <p className="small text-secondary mt-2 mb-2">
        {bootstrapEmail || 'No SUPER_ADMIN_EMAIL is configured'}.
        This fallback remains reserved until a separate database-backed administrator
        permanently revokes it. Revocation is one-way and is checked during OTP,
        web-session and privileged transaction authorization.
      </p>
      {!canRevoke ? (
        <p className="small text-warning mb-0">
          Sign in with an active database-backed Global Super Admin to revoke the bootstrap identity.
        </p>
      ) : (
        <details>
          <summary className="text-danger" role="button">Permanently revoke bootstrap access…</summary>
          <div className="small text-warning mt-2">
            This cannot be undone through the application. Confirm that the replacement
            database-backed administrator can sign in and manage the platform before proceeding.
          </div>
          <form action={formAction} className="mt-3">
            <label className="form-label small" htmlFor="bootstrap-revocation-email">
              Type the exact bootstrap email to confirm
            </label>
            <input
              id="bootstrap-revocation-email"
              className="form-control form-control-sm mb-2"
              type="email"
              name="confirmation"
              autoComplete="off"
              required
            />
            <label className="form-label small" htmlFor="bootstrap-revocation-phrase">
              Type REVOKE BOOTSTRAP ADMIN
            </label>
            <input
              id="bootstrap-revocation-phrase"
              className="form-control form-control-sm mb-2"
              type="text"
              name="confirmationPhrase"
              autoComplete="off"
              required
            />
            <label className="form-label small" htmlFor="bootstrap-revocation-reason">
              Reason for revocation (10–500 characters)
            </label>
            <textarea
              id="bootstrap-revocation-reason"
              className="form-control form-control-sm mb-3"
              name="reason"
              minLength={10}
              maxLength={500}
              rows={3}
              required
            />
            <button className="btn btn-danger btn-sm" type="submit" disabled={pending || !bootstrapEmail}>
              {pending ? 'Revoking…' : 'Confirm permanent revocation'}
            </button>
          </form>
          {state.message && (
            <p className={`small mt-3 mb-0 ${state.status === 'success' ? 'text-success' : 'text-danger'}`} role="status">
              {state.message}
            </p>
          )}
        </details>
      )}
    </div>
  );
}
