/** A company's own agency accounts. The API is apps/api/lib/ledger.ts. */
import { countryLabel, type Currency, money } from '@genie/profile';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface Agency { id: string; name: string; active: boolean; visas: number; opening: number; charged: number; paid: number; balance: number }
export interface Passenger {
  id: string; createdAt: string; name: string | null; passportNumber: string | null; nationality: string | null; readBy: string;
  status: 'billed' | 'free' | 'unbilled'; agencyId: string | null; agency: string | null; amount: number | null;
}
export interface Entry {
  id: string; kind: 'opening' | 'charge' | 'payment'; date: string; name: string | null; passportNumber: string | null; nationality: string | null;
  mode: string | null; note: string | null; addedBy: string; cancelReason: string | null; debit: number; credit: number; balance: number;
}
export interface Header { company: string; phone: string | null; email: string | null; currency: Currency; address: string | null; bankDetails: string | null; logo: string | null }
export interface Statement {
  agency: { id: string; name: string; active: boolean }; opening: { id: string; amount: number; date: string }; header: Header;
  from: string | null; to: string | null; broughtForward: number; rows: Entry[]; totals: { debit: number; credit: number; balance: number };
}
type Values = Partial<{ kind: string; agency: string; active: boolean; amount: number; date: string; name: string | null; passportNumber: string | null; nationality: string | null; mode: string | null; note: string | null; reason: string }>;
export interface Correction { id: string; action: 'correct' | 'cancel' | 'agency'; before: Values; after: Values; createdAt: string; by: string }

const get = <T,>(ledger: string, params: Record<string, string | number | undefined> = {}) => {
  const given = Object.entries({ ledger, ...params }).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]);
  return () => api<T>(`/api/company?${new URLSearchParams(given)}`);
};
export const useAgencies = () => useQuery({ queryKey: ['agencies'], queryFn: get<{ currency: Currency; unbilled: number; agencies: Agency[] }>('agencies') });
export const usePassengers = (params: { page: number; status: string; search: string }) =>
  useQuery({ queryKey: ['passengers', params], queryFn: get<{ rows: Passenger[]; total: number; pageSize: number; currency: Currency }>('passengers', params), placeholderData: (old) => old });
export const useStatement = (agency: string, from: string, to: string) =>
  useQuery({ queryKey: ['statement', agency, from, to], queryFn: get<Statement>('statement', { agency, from, to }), placeholderData: (old) => (old?.agency.id === agency ? old : undefined) });
export const useCorrections = (agency: string) => useQuery({ queryKey: ['corrections', agency], queryFn: get<{ rows: Correction[]; currency: Currency }>('changes', { agency }) });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: get<Header>('settings') });

/** Whether Galamane has added the company's sponsor letter. */
export const useHasLetter = () => useQuery({ queryKey: ['company'], queryFn: () => api<{ hasLetter: boolean }>('/api/company'), select: (d) => d.hasLetter });

export interface Repeat { date: string; agency: string }
export const change = (body: { do: string } & Record<string, unknown>) => api<{ saved: boolean; repeat?: Repeat }>('/api/company', 'POST', body);

/** "2026-12-18" → "18 Dec 2026". A calendar day: never shifted to the reader's time zone. */
export const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** What an entry is called on the screen, in the PDF and in the Excel file. */
export function describe(e: Entry): [title: string, detail: string] {
  if (e.kind === 'opening') return ['Opening balance', ''];
  if (e.kind === 'payment') return [`Payment received: ${e.mode}`, e.note ?? ''];
  return [`Visa: ${e.name}`, `${e.passportNumber} · ${countryLabel(e.nationality)}`];
}
/** What the agency owes, or the advance it has paid. */
export const owed = (balance: number, currency: Currency) => (balance < 0 ? `${money(-balance, currency)} advance` : money(balance, currency));
export const period = (s: Pick<Statement, 'from' | 'to'>) =>
  s.from && s.to ? `${dayText(s.from)} to ${dayText(s.to)}` : s.from ? `From ${dayText(s.from)}` : s.to ? `Up to ${dayText(s.to)}` : 'All entries';
