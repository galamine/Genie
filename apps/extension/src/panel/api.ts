import type { Company, Currency, ExtractResponse, LetterTemplate } from '@genie/profile';
import { fromResponse, GenieError } from './errors';
import type { Auth, CompanyInfo } from './store';

async function call<T>(apiUrl: string, path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set('authorization', `Bearer ${init.token}`);
  let res: Response;
  try {
    res = await fetch(apiUrl.replace(/\/$/, '') + path, { signal: AbortSignal.timeout(120_000), ...init, headers });
  } catch (e) {
    // The server always answers within 60 s, so no reply by now means the connection.
    throw new GenieError((e as Error).name === 'TimeoutError' ? 'SLOW_CONNECTION' : 'OFFLINE');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw fromResponse(res.status, body ?? {});
  return body as T;
}

export const login = (apiUrl: string, email: string, password: string) =>
  call<Auth>(apiUrl, '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });

const sendJson = (method: string, body: unknown, token?: string) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), token });
/** The company an invite code belongs to, or null when it is for a new company. */
export const checkInvite = (apiUrl: string, code: string) => call<{ company: string | null }>(apiUrl, '/api/auth/signup', sendJson('POST', { code }));
export const signup = (apiUrl: string, body: { code: string; name: string; email: string; password: string; company?: { name: string } }) => call<Auth>(apiUrl, '/api/auth/signup', sendJson('POST', body));
export const changePassword = (apiUrl: string, token: string, current: string, next: string) => call<{ token: string }>(apiUrl, '/api/auth/password', sendJson('POST', { current, next }, token));
/** Sets a new password with a code from an admin. Returns whose it was. */
export const resetPassword = (apiUrl: string, code: string, next: string) => call<{ email: string }>(apiUrl, '/api/auth/password', sendJson('POST', { code, next }));
export const company = (apiUrl: string, token: string) => call<CompanyInfo>(apiUrl, '/api/company', { token }).then((info) => ({ limitReached: false, ...info }));
/** The company's sponsor letter, or null if it has none. */
export const letter = (apiUrl: string, token: string) => call<{ letter?: LetterTemplate | null }>(apiUrl, '/api/company?letter=1', { token }).then((r) => r.letter ?? null);
export const saveCompany = (apiUrl: string, token: string, body: Company) => call<CompanyInfo>(apiUrl, '/api/company', sendJson('PUT', body, token));

// Agency accounts (only when the company has them turned on)
export interface Agency { id: string; name: string; active: boolean; balance: number; usualPrice: number | null; creditLimit: number | null }
/** An earlier charge for the same passport number. */
export interface Repeat { date: string; agency: string }
interface Passenger { name: string; passportNumber: string; nationality: string }
export const agencies = (apiUrl: string, token: string) => call<{ currency: Currency; agencies: Agency[] }>(apiUrl, '/api/company?ledger=agencies', { token });
export const addCharge = (apiUrl: string, token: string, c: Passenger & { id: string; passengerId: string | null; agencyId: string; amount: number; date: string; visaType: string; repeatOk: boolean }) =>
  call<{ saved: true } | { saved: false; repeat: Repeat }>(apiUrl, '/api/company', sendJson('POST', { do: 'addCharge', ...c }, token));
/** Keeps the passport log in step with the operator's edits. Not worth an error: the charge carries the final details. */
export const updatePassenger = (apiUrl: string, token: string, id: string, p: Passenger) =>
  call(apiUrl, '/api/company', sendJson('POST', { do: 'updatePassenger', id, ...p }, token)).catch(() => {});

/** Moves the passenger from Read only to Not billed in the passport log. */
export const markFilled = (apiUrl: string, token: string, id: string) => call(apiUrl, '/api/company', sendJson('POST', { do: 'filled', id }, token));
/** Marks a passenger who will not be billed, such as a test. */
export const markNoCharge = (apiUrl: string, token: string, id: string) => call(apiUrl, '/api/company', sendJson('POST', { do: 'noCharge', id, on: true }, token));
/** The passport log in the company portal, showing one of its views. */
export const logUrl = (apiUrl: string, view: string) => `${apiUrl.replace(/\/$/, '')}/#/passports?status=${view}`;

export async function extract(apiUrl: string, token: string, front: string, last: string | null, portal: string) {
  const form = new FormData();
  form.append('front', await (await fetch(front)).blob(), 'front.jpg');
  if (last) form.append('last', await (await fetch(last)).blob(), 'last.jpg');
  return call<ExtractResponse>(apiUrl, `/api/extract?portal=${encodeURIComponent(portal)}&fills=1`, { method: 'POST', body: form, token });
}

export const health = (apiUrl: string) =>
  call<{ ok: boolean; minExtensionVersion: string; latestExtensionVersion: string }>(apiUrl, '/api/health');

export const telemetry = (apiUrl: string, token: string, body: unknown) =>
  call(apiUrl, '/api/telemetry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), token }).catch(() => {});

/** "0.10.2" vs "0.9.9" numeric compare. */
export const versionLt = (a: string, b: string) => {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  return false;
};
