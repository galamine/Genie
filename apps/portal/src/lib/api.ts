import type { LetterTemplate } from '@genie/profile';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

// ---- Session. In sessionStorage, so it is gone when the tab closes. ----
const TOKEN = 'genie-admin-token', WHO = 'genie-admin-user';
interface Me { name: string | null; email: string; role: Role; org: string | null; ledger?: boolean }
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const signedIn = () => sessionStorage.getItem(TOKEN) !== null && me() !== null;
export const useSignedIn = () => useSyncExternalStore(subscribe, signedIn);
const me = (): Me | null => { try { return JSON.parse(sessionStorage.getItem(WHO) ?? 'null'); } catch { return null; } };
export const whoAmI = () => me()?.name || me()?.email || 'Admin';
export const myCompany = () => me()?.org ?? null;
/** What to show. The server checks every request by itself. */
export const isStaff = () => me()?.role === 'genie_admin';
export const isCompanyAdmin = () => me()?.role === 'org_admin';
/** Whether the company has agency accounts. */
export const hasAccounts = () => !!me()?.ledger;
export function signOut() { sessionStorage.removeItem(TOKEN); sessionStorage.removeItem(WHO); changed(); }
export const setToken = (token: string) => sessionStorage.setItem(TOKEN, token);

export class ApiError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = sessionStorage.getItem(TOKEN);
  let res: Response;
  try {
    res = await fetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) } });
  } catch { throw new ApiError('Cannot reach Genie. Check your internet connection.'); }
  const data = await res.json().catch(() => ({}));
  // Only if this is still the current token: a slow reply must not end a newer session.
  if (res.status === 401 && token && token === sessionStorage.getItem(TOKEN)) signOut();
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong. Try again.', res.status);
  return data as T;
}

export async function signIn(email: string, password: string) {
  const r = await api<{ token: string; user: Me }>('/api/auth/login', 'POST', { email, password });
  // A company admin can always manage staff here.
  if (r.user.role === 'operator' && !r.user.ledger) throw new ApiError('Agency accounts are not turned on for your company. Ask Galamane, or use the Genie extension.');
  setToken(r.token);
  sessionStorage.setItem(WHO, JSON.stringify(r.user));
  changed();
}

// ---- Data ----
export interface Company {
  id: string; name: string; active: boolean; ledger: boolean; monthlyCap: number | null; createdAt: string; country: string | null; contactName: string | null;
  /** When the sponsor letter was last changed. Null = no letter. */
  letterAt: string | null;
  phone: string | null; email: string | null; licenceNo: string | null; users: number; readsThisMonth: number; failedThisMonth: number; lastRead: string | null;
}
export type Role = 'genie_admin' | 'org_admin' | 'operator';
export interface Person { id: string; orgId: string | null; name: string | null; email: string; role: Role; active: boolean; createdAt: string; readsThisMonth: number; lastRead: string | null }
export interface Invite { id: string; hint: string; orgId: string | null; company: string | null; maxUses: number; uses: number; expiresAt: string; revokedAt: string | null; createdAt: string }

export type Days = 7 | 30 | 90;
interface Totals { reads: number; failed: number; medianMs: number | null; companies: number; people: number }
export interface DayCount { day: string; ok: number; failed: number }
export type Attention =
  | { kind: 'limit'; id: string; name: string; used: number; cap: number }
  | { kind: 'failures'; failed: number; total: number; reason: string }
  | { kind: 'quiet'; id: string; name: string; lastRead: string }
  | { kind: 'autofill'; portal: string; field: string; failed: number; total: number };
export interface Stats {
  days: Days; current: Totals; previous: Totals; series: DayCount[]; reasons: { code: string; n: number }[];
  top: { id: string; name: string; reads: number; failed: number }[]; attention: Attention[];
}
export interface Read {
  id: string; createdAt: string; ok: boolean; ref: string | null; code: string | null; detail: string | null; durationMs: number; verified: number; review: number; flagged: number;
  portal: string; orgId: string | null; company: string | null; person: string | null; email: string;
}
export interface Change {
  id: string; createdAt: string; action: 'company.limit' | 'company.active' | 'company.ledger' | 'company.letter' | 'user.role' | 'user.active' | 'user.reset' | 'invite.create' | 'invite.cancel';
  subject: string; before: unknown; after: unknown; orgId: string | null; company: string | null; actor: string | null; actorEmail: string;
}
interface Paged<T> { rows: T[]; total: number; pageSize: number }

type Params = Record<string, string | number | undefined>;
const query = (params: Params) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();

export const useCompanies = () => useQuery({ queryKey: ['companies'], queryFn: () => api<{ companies: Company[] }>('/api/admin/companies'), select: (d) => d.companies });
/** Signed and stamped, so it is loaded only when opened and not kept after that. */
export const useLetter = (company: string, enabled: boolean) =>
  useQuery({ queryKey: ['letter', company], queryFn: () => api<{ letter: LetterTemplate | null }>(`/api/admin/companies?letter=${company}`), enabled, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
export const usePeople = () => useQuery({ queryKey: ['users'], queryFn: () => api<{ users: Person[] }>('/api/admin/users'), select: (d) => d.users });
export const useInvites = () => useQuery({ queryKey: ['invites'], queryFn: () => api<{ invites: Invite[] }>('/api/admin/invites'), select: (d) => d.invites });
/** Refreshes itself every minute while the tab is open. */
export const useStats = (days: Days, org?: string) => useQuery({
  queryKey: ['stats', days, org], queryFn: () => api<Stats>(`/api/admin/stats?${query({ days, org })}`), refetchInterval: 60_000,
  placeholderData: (old, q) => (q?.queryKey[2] === org ? old : undefined), // keep the page still while the period changes
});
export const useLog = <T,>(list: 'reads' | 'changes', params: Params) => useQuery({
  queryKey: ['logs', list, params], queryFn: () => api<Paged<T>>(`/api/admin/logs?${query({ list, ...params })}`), placeholderData: (old) => old,
});

/** Runs a change, says how it went, and refreshes every list. */
export function useChange() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await work(); toast.success(done); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
    if (signedIn()) await client.invalidateQueries();
  };
  /** For a change that was already made somewhere else, such as in a dialog that shows its own errors. */
  const refresh = async (done: string) => { toast.success(done); await client.invalidateQueries(); };
  return { run, busy, refresh };
}
