import { updateGlobalAdminStatus, renewGlobalAdminInvitation } from './super-admin-actions';
import { BootstrapAdminRevocationPanel } from './BootstrapAdminRevocationPanel';
import GlobalAdminInviteForm from './GlobalAdminInviteForm';

type Account = {
  id: string; email: string; fullName: string; status: string; invitedBy: string;
  invitationExpiresAt: Date; lastLoginAt: Date | null; activatedAt: Date | null;
  createdAt: Date;
};
export function GlobalAdminManager({ accounts, actorEmail, bootstrapEmail, bootstrapRevocation, canRevokeBootstrap }: {
  accounts: Account[];
  actorEmail: string;
  bootstrapEmail: string;
  bootstrapRevocation: { revokedAt: Date; revokedByEmail: string; reason: string } | null;
  canRevokeBootstrap: boolean;
}) {
  return <section className="card bg-dark border-info border-opacity-50 p-4 mt-4" aria-label="Global Administrator accounts">
    <h2 className="h5 text-info mb-2">Global Administrator Accounts</h2>
    <p className="small text-secondary">
      The configured bootstrap email remains permanently reserved; a separate active database-backed administrator can retire its sign-in access.
      Each additional administrator has an independent verified email, audit identity and revocable access.
    </p>
    <div className="small border border-secondary rounded p-3 mb-3">
      <strong>Bootstrap administrator:</strong> {bootstrapEmail || 'Not configured'}
      <span className={`badge ms-2 ${bootstrapRevocation ? 'bg-danger' : 'bg-info text-dark'}`}>
        {bootstrapRevocation ? 'Revoked' : 'Protected'}
      </span>
    </div>
    {bootstrapEmail && <BootstrapAdminRevocationPanel
      bootstrapEmail={bootstrapEmail}
      revokedAt={bootstrapRevocation?.revokedAt ?? null}
      revokedByEmail={bootstrapRevocation?.revokedByEmail ?? null}
      reason={bootstrapRevocation?.reason ?? null}
      canRevoke={canRevokeBootstrap}
    />}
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
