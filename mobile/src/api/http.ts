// Fetch client for the CLEAR mobile REST API (see the web app's app/api/mobile/**).

import { Platform } from 'react-native';

import { API_URL, MOBILE_BUSINESS_WRITES_ENABLED, PAYMENT_WRITES_ENABLED, REMITTANCE_WRITES_ENABLED, STUDENT_ROSTER_WRITES_ENABLED } from './config';
import { fallbackMessage } from './errors';
import { normalizeMobilePayment } from './financial-validation';
import { ApiError, type ClearApi, type GlobalSession, type Session } from './types';

let onUnauthorized: (() => void) | null = null;

/** The session layer registers this to sign out when the server rejects a token. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

type Options = { method?: string; token?: string | null; json?: unknown; form?: FormData; idempotencyKey?: string; query?: Record<string, string | number | undefined> };

async function request<T>(path: string, { method = 'GET', token, json, form, idempotencyKey, query }: Options = {}): Promise<T> {
  const qs = query
    ? '?' + Object.entries(query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')
    : '';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}${qs === '?' ? '' : qs}`, {
      method,
      headers,
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
    });
  } catch {
    throw new ApiError('Can’t reach the CLEAR server. Check your connection and try again.', 'network');
  }

  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    // Usually { error: { code, message } }; also accept { error: 'message', code }.
    const err = typeof body?.error === 'string' ? { message: body.error, code: body?.code } : body?.error;
    const code: string = err?.code || (res.status === 429 ? 'rate_limited' : 'server_error');
    const e = new ApiError(err?.message || fallbackMessage(code, res.status), code, res.status);
    // A rejected token on an officer call ends the session everywhere.
    // A student clearance OTP token is independent from an officer/global login.
    // Its expiry must not sign an unrelated officer out of the application.
    if (res.status === 401 && token && !token.startsWith('clrs_')) onUnauthorized?.();
    throw e;
  }
  return body as T;
}

const org = (slug: string) => `/orgs/${encodeURIComponent(slug)}`;
const as = (s: Session) => ({ token: s.token });

async function proofForm(p: Parameters<ClearApi['submitProof']>[1]) {
  const form = new FormData();
  form.append('studentId', p.studentId.trim());
  form.append('paymentChannel', p.paymentChannel);
  form.append('referenceNumber', p.referenceNumber.trim());
  form.append('amountCentavos', String(p.amountCentavos));
  form.append('itemDescription', p.itemDescription);
  if (Platform.OS === 'web') {
    // On web the picker returns a blob: or data: URI; send real bytes.
    const blob = await (await fetch(p.file.uri)).blob();
    form.append('proof', blob, p.file.name);
  } else {
    // React Native's FormData streams the file from its URI.
    form.append('proof', { uri: p.file.uri, name: p.file.name, type: p.file.mimeType } as unknown as Blob);
  }
  return form;
}

export const httpApi: ClearApi = {
  mode: 'http',

  listOrganizations: () => request('/orgs'),
  getOrganization: (slug) => request(org(slug)),
  lookupClearance: (slug, q, session) =>
    request(`${org(slug)}/clearance`, { query: { q: q.trim() }, token: session?.org.subdomain === slug ? session.token : null }),
  requestStudentClearanceCode: (slug, studentId, email) =>
    request(`${org(slug)}/clearance/auth/request-code`, {
      method: 'POST', json: { studentId: studentId.trim(), email: email.trim().toLowerCase() },
    }),
  verifyStudentClearanceCode: (slug, studentId, email, code) =>
    request(`${org(slug)}/clearance/auth/verify-code`, {
      method: 'POST', json: { studentId: studentId.trim(), email: email.trim().toLowerCase(), code: code.trim() },
    }),
  getOwnClearance: (slug, studentToken) =>
    request(`${org(slug)}/clearance`, { token: studentToken }),
  revokeStudentClearance: async (slug, studentToken) => {
    try {
      await request(`${org(slug)}/clearance/auth/session`, { method: 'DELETE', token: studentToken });
    } catch {
      // A short-lived student token is also discarded locally on exit.
    }
  },
  listFeeItems: (slug) => request(`${org(slug)}/fees`),
  submitProof: async (slug, p) => MOBILE_BUSINESS_WRITES_ENABLED ?
    request(`${org(slug)}/proofs`, { method: 'POST', form: await proofForm(p) }) :
    Promise.reject(new ApiError('Receipt submissions are unavailable in the read-only viewer.', 'read_only')),

  requestCode: (slug, email) => request(`${org(slug)}/auth/request-code`, { method: 'POST', json: { email: email.trim().toLowerCase() } }),
  verifyCode: (slug, email, code) =>
    request(`${org(slug)}/auth/verify-code`, { method: 'POST', json: { email: email.trim().toLowerCase(), code } }),
  restoreSession: async (slug, token) => {
    const s = await request<Omit<Session, 'token'>>(`${org(slug)}/auth/session`, { token });
    return { ...s, token };
  },
  signOut: async (s) => {
    try {
      await request(`${org(s.org.subdomain)}/auth/session`, { method: 'DELETE', ...as(s) });
    } catch {
      // Signing out locally still works when the server can't be reached.
    }
  },

  requestOfficerEmailChangeCurrentCode: (s) =>
    request(`${org(s.org.subdomain)}/profile/email/request-current`, { method: 'POST', ...as(s) }),
  verifyOfficerEmailChangeCurrentCode: (s, code) =>
    request(`${org(s.org.subdomain)}/profile/email/verify-current`, { method: 'POST', ...as(s), json: { code } }),
  requestOfficerEmailChangeNewCode: (s, newEmail) =>
    request(`${org(s.org.subdomain)}/profile/email/request-new`, { method: 'POST', ...as(s), json: { newEmail } }),
  confirmOfficerEmailChange: (s, newEmail, code) =>
    request(`${org(s.org.subdomain)}/profile/email/confirm`, { method: 'POST', ...as(s), json: { newEmail, code } }),

  requestGlobalCode: (email) => request('/global/auth/request-code', {
    method: 'POST', json: { email: email.trim().toLowerCase() },
  }),
  verifyGlobalCode: (email, code) => request('/global/auth/verify-code', {
    method: 'POST', json: { email: email.trim().toLowerCase(), code },
  }),
  restoreGlobalSession: async (token) => {
    const session = await request<Omit<GlobalSession, 'token'>>('/global/auth/session', { token });
    return { ...session, token };
  },
  signOutGlobal: async (session) => {
    try {
      await request('/global/auth/session', { token: session.token, method: 'DELETE' });
    } catch {
      // Local sign-out still clears the secure-store token while offline.
    }
  },
  requestGlobalWebHandoff: (session) => request('/global/auth/web-handoff', { method: 'POST', token: session.token }),
  requestGlobalModuleWebHandoff: (session, destination) => request('/global/auth/web-handoff', { method: 'POST', token: session.token, json: { destination } }),
  getGlobalOverview: (session) => request('/global/overview', { token: session.token }),
  getGlobalManagementCapabilities: (session) => request('/global/write-capabilities', { token: session.token }),
  getGlobalMaintenance: (session) => request('/global/maintenance', { token: session.token }),
  changeGlobalMaintenance: (session, change) => request('/global/maintenance', { token: session.token, method: 'POST', json: change }),
  listManagedTenants: (session) => request('/global/provisions', { token: session.token }),
  provisionTenant: (session, payload) =>
    request('/global/provisions', { token: session.token, method: 'POST', json: payload }),
  manageTenant: (session, payload) =>
    request('/global/provisions/manage', { token: session.token, method: 'POST', json: payload }),
  getGlobalTenantDashboard: (s, slug) => request(`/global/orgs/${encodeURIComponent(slug)}/dashboard`, { token: s.token }),
  listGlobalTenantStudents: (s, slug, q) => request(`/global/orgs/${encodeURIComponent(slug)}/students`, { token: s.token, query: { q } }),
  listGlobalTenantLedger: (s, slug) => request(`/global/orgs/${encodeURIComponent(slug)}/ledger`, { token: s.token }),
  listGlobalTenantLedgerPage: (s, slug, cursor) => request(`/global/orgs/${encodeURIComponent(slug)}/ledger/page`, {
    token: s.token, query: { scope: 'all', limit: 50, cursor },
  }),
  listGlobalTenantRemittances: (s, slug) => request(`/global/orgs/${encodeURIComponent(slug)}/remittances`, { token: s.token }),

  requestOfficerWebHandoff: (s) => request(`${org(s.org.subdomain)}/auth/web-handoff`, { method: 'POST', ...as(s) }),
  requestOfficerModuleWebHandoff: (s, webPath) => request(`${org(s.org.subdomain)}/auth/web-handoff`, { method: 'POST', ...as(s), json: { webPath } }),
  getWriteCapabilities: (s) => request(`${org(s.org.subdomain)}/write-capabilities`, as(s)),
  getOfficerOnboarding: (s) => request(`${org(s.org.subdomain)}/onboarding`, as(s)),
  completeOfficerOnboarding: (s) => request(`${org(s.org.subdomain)}/onboarding`, { method: 'POST', ...as(s) }),
  pulseOfficerPresence: (s, page, tabId) => request(`${org(s.org.subdomain)}/presence`, { method: 'POST', ...as(s), json: { page, tabId } }),
  leaveOfficerPresence: (s, tabId) => request(`${org(s.org.subdomain)}/presence`, { method: 'DELETE', ...as(s), json: { tabId } }),
  getTenantPortal: (s) => request(`${org(s.org.subdomain)}/portal`, as(s)),
  getAcademicCalendar: (s) => request(`${org(s.org.subdomain)}/academic-calendar`, as(s)),
  getSetupReview: (s) => request(`${org(s.org.subdomain)}/setup-review`,as(s)),
  getFinanceSnapshot: (s) => request(`${org(s.org.subdomain)}/reports`, as(s)),
  getReportSignatories: (s) => request(`${org(s.org.subdomain)}/report-signatories`,as(s)),
  saveReportSignatories: (s,input) => request(`${org(s.org.subdomain)}/report-signatories`,{...as(s),method:'POST',json:input}),
  getRealignmentReview: (s,cursor,scope='active') => request(`${org(s.org.subdomain)}/realign-review`,{...as(s),query:{scope,cursor,limit:25}}),
  updateAcademicCalendar: (s, change) => request(`${org(s.org.subdomain)}/academic-calendar`, { ...as(s), method: 'POST', json: change }),
  listCollectibles: (s, cursor) => request(`${org(s.org.subdomain)}/collectibles`, {
    ...as(s), query: { cursor, limit: 30 },
  }),
  listTenantUsers: (s, search, cursor) => request(`${org(s.org.subdomain)}/users`, {
    ...as(s), query: { q: search, cursor },
  }),
  updateTenantUserStatus: (s, input) => request(`${org(s.org.subdomain)}/users`, {
    ...as(s), method: 'POST', json: input,
  }),
  manageTenantUser: (s, input) => request(`${org(s.org.subdomain)}/users/manage`, {
    ...as(s), method: 'POST', json: input,
  }),
  getDashboard: (s) => request(`${org(s.org.subdomain)}/dashboard`, as(s)),
  listLedger: (s, f) => request(`${org(s.org.subdomain)}/ledger`, { ...as(s), query: { status: f?.status, limit: f?.limit } }),
  getFinanceReview: (s, kind, limit = 20, cursor) => request(`${org(s.org.subdomain)}/finance-review`, {
    ...as(s), query: { kind, limit, cursor },
  }),
  listLedgerPage: (s, cursor, scope = 'active') => request(`${org(s.org.subdomain)}/ledger/page`, {
    ...as(s), query: { scope, limit: 50, cursor },
  }),
  listVoidAudit: (s, cursor) => request(`${org(s.org.subdomain)}/void-audit`, {
    ...as(s), query: { limit: 30, cursor },
  }),
  searchReceiptReferences: (s, q) => request(`${org(s.org.subdomain)}/reference-search`, {
    ...as(s), query: { kind: 'receipts', q: q.trim() },
  }),
  searchVoidReferences: (s, q) => request(`${org(s.org.subdomain)}/reference-search`, {
    ...as(s), query: { kind: 'void', q: q.trim() },
  }),
  listPendingRemittances: (s) => request(`${org(s.org.subdomain)}/remittances/pending`, as(s)),
  listStudents: (s, q, missingEmailOnly) => request(`${org(s.org.subdomain)}/students`, {
    ...as(s), query: { q, ...(missingEmailOnly ? { email: 'missing' } : {}) },
  }),
  updateStudentRoster: (s, change) => STUDENT_ROSTER_WRITES_ENABLED ?
    request(`${org(s.org.subdomain)}/students/manage`, { method: 'POST', ...as(s), json: change }) :
    Promise.reject(new ApiError('Student roster editing is not enabled for this Android build.', 'read_only')),
  recordPayment: (s, p) => {
    if (!PAYMENT_WRITES_ENABLED) return Promise.reject(new ApiError('Payment posting is disabled until Android financial parity is verified.', 'unavailable'));
    // Validation is local defense-in-depth. The canonical server must independently
    // enforce authorization, receipt uniqueness, idempotency and atomic posting.
    let payment;
    try { payment = normalizeMobilePayment(p); }
    catch { return Promise.reject(new ApiError('A valid integer-centavo amount, student, fee and retry key are required.', 'invalid')); }
    return request(`${org(s.org.subdomain)}/payments`, { method: 'POST', ...as(s), idempotencyKey: payment.idempotencyKey,
      json: { studentId: payment.studentId, feeId: payment.feeId, amountCentavos: payment.amountCentavos } });
  },
  getRemittance: (s, id) => request(`${org(s.org.subdomain)}/remittances/${encodeURIComponent(id)}`, as(s)),
  verifyRemittance: (s, id, p) => REMITTANCE_WRITES_ENABLED ?
    request(`${org(s.org.subdomain)}/remittances/${encodeURIComponent(id)}/verify`, { method: 'POST', ...as(s), json: { ...p, orNumber: p.orNumber.trim() } }) : Promise.reject(new ApiError('Remittance verification is disabled until Android financial parity is verified.', 'unavailable')),
  invalidateRemittance: (s, id) => REMITTANCE_WRITES_ENABLED ?
    request(`${org(s.org.subdomain)}/remittances/${encodeURIComponent(id)}/invalidate`, { method: 'POST', ...as(s) }) : Promise.reject(new ApiError('Remittance invalidation is disabled until Android financial parity is verified.', 'unavailable')),
};
