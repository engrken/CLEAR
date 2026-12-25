import { isBootstrapAdminEnabled } from '@/lib/bootstrap-admin-policy';
import { updateGlobalAdminStatus, renewGlobalAdminInvitation } from './super-admin-actions';
import GlobalAdminInviteForm from './GlobalAdminInviteForm';

type Account = {
  id: string; email: string; fullName: string; status: string; invitedBy: string;
  invitationExpiresAt: Date; lastLoginAt: Date | null; activatedAt: Date | null;
  createdAt: Date;
};
export function GlobalAdminManager({ accounts, actorEmail }: {
  accounts: Account[]; actorEmail: string;
}) {
  const bootstrapEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() || '';
  const bootstrapConfigured = Boolean(bootstrapEmail);
  const bootstrapEnabled = bootstrapConfigured &&
    isBootstrapAdminEnabled(process.env.BOOTSTRAP_SUPER_ADMIN_ENABLED);
  const bootstrapStatus = !bootstrapConfigured
    ? 'Not configured'
    : bootstrapEnabled
      ? 'Enabled in this deployment'
      : 'Disabled in this deployment';
  const bootstrapStatusClass = !bootstrapConfigured
    ? 'badge bg-secondary'
    : bootstrapEnabled
      ? 'badge bg-warning text-dark'
      : 'badge bg-success';

  return <section className="card bg-dark border-info border-opacity-50 p-4 mt-4" aria-label="Global Administrator accounts">
    <h2 className="h5 text-info mb-2">Global Administrator Accounts</h2>
    <p className="small text-secondary">
      The original SUPER_ADMIN_EMAIL remains the protected bootstrap identity.
      Each additional administrator has an independent verified email, audit identity and revocable access.
    </p>
    <div className="small border border-secondary rounded p-3 mb-3" aria-label="Bootstrap administrator status">
      <div className="d-flex align-items-center flex-wrap gap-2">
        <strong>Bootstrap administrator:</strong>
        <span>{bootstrapEmail || 'Not configured'}</span>
        <span className={bootstrapStatusClass}>{bootstrapStatus}</span>
      </div>
      <p className="small text-secondary mb-0 mt-2">
        This status reflects the environment setting loaded by this deployment. It does not change the
        setting or verify another deployment. Database-backed Global Super Admin accounts remain independent.
      </p>
    </div>
    <GlobalAdminInviteForm />
    <p className="small text-secondary">
      Invitation expires after 7 days. The invited administrator activates their account by
      opening the main dashboard, choosing Global Administrator Access and completing their first email OTP.
      No access is granted before the OTP is verified.
    </p>
    <div className="table-responsive">
      <table className="table table-dark table-hover align-middle">
        <thead><tr><th>Administrator</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead>
        <tbody>{accounts.map(account => <tr key={account.id}>
          <td><strong>{account.fullName}</strong><div className="small text-secondary">{account.email}</div>
            <div className="small text-muted">Invited by {account.invitedBy}</div></td>
          <td><span className="badge bg-secondary">{account.status}</span>
            {account.status === 'Pending' && <div className="small text-muted">Expires {account.invitationExpiresAt.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} PHT</div>}</td>
          <td className="small">{account.lastLoginAt
            ? account.lastLoginAt.toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' PHT' : 'Not yet signed in'}</td>
          <td>
            {account.email !== actorEmail && account.status !== 'Revoked' && <div className="d-flex gap-2 flex-wrap">
              {['Active','Pending'].includes(account.status) && <form action={updateGlobalAdminStatus}>
                <input type="hidden" name="id" value={account.id}/><input type="hidden" name="command" value="disable"/>
                <button className="btn btn-outline-warning btn-sm" type="submit">Disable</button></form>}
              {account.status === 'Pending' && <form action={renewGlobalAdminInvitation}>
                <input type="hidden" name="id" value={account.id}/>
                <button className="btn btn-outline-info btn-sm" type="submit">Renew invitation</button></form>}
              {account.status === 'Disabled' && <form action={updateGlobalAdminStatus}>
                <input type="hidden" name="id" value={account.id}/><input type="hidden" name="command" value="enable"/>
                <button className="btn btn-outline-success btn-sm" type="submit">Enable</button></form>}
              <details className="small"><summary className="text-danger" role="button">Revoke account…</summary>
                <p className="small text-warning mb-1 mt-2">This permanently disables access and expires existing sessions.</p>
                <form action={updateGlobalAdminStatus}>
                  <input type="hidden" name="id" value={account.id}/>
                  <input type="hidden" name="command" value="revoke"/>
                  <button className="btn btn-danger btn-sm" type="submit">Confirm permanent revocation</button>
                </form>
              </details>
            </div>}
          </td>
        </tr>)}
        {!accounts.length && <tr><td colSpan={4} className="text-center text-secondary">No additional global administrators yet.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}
