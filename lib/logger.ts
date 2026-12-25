import 'server-only';
import { withOrganizationContextTransaction } from '@/lib/tenant-context';

/** For security/financial actions which must fail if the audit trail cannot be saved.
 * organizationId must come from a server-verified tenant or worker context.
 */
export async function logSystemActionStrict(
  organizationId: string, user: string, action: string, details = '',
) {
  const normalizedOrganizationId = String(organizationId || '').trim();
  const normalizedAction = String(action || '').trim();
  if (!normalizedOrganizationId || !normalizedAction) {
    throw new Error('Audit log organization and action are required.');
  }
  await withOrganizationContextTransaction(normalizedOrganizationId, tx =>
    tx.systemLog.create({
      data: {
        organizationId: normalizedOrganizationId,
        user: user || 'System',
        action: normalizedAction,
        details,
      },
    })
  );
}

/** Backward-compatible non-blocking logger for non-financial events. */
export async function logSystemAction(
  organizationId: string, user: string, action: string, details = '',
) {
  try {
    await logSystemActionStrict(organizationId, user, action, details);
  } catch (error) {
    console.error('System audit logging failed:', error);
  }
}
