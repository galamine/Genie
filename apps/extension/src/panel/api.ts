import type { ExtractResponse } from '@genie/profile';
import { fromResponse, GenieError } from './errors';
import type { Auth } from './store';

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

export async function extract(apiUrl: string, token: string, front: string, last: string, portal: string) {
  const form = new FormData();
  form.append('front', await (await fetch(front)).blob(), 'front.jpg');
  form.append('last', await (await fetch(last)).blob(), 'last.jpg');
  return call<ExtractResponse>(apiUrl, `/api/extract?portal=${encodeURIComponent(portal)}`, { method: 'POST', body: form, token });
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
