/** A company's own agency accounts. The API is apps/api/lib/ledger.ts. */
import { countryLabel, type Currency, money } from '@genie/profile';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** An agency's usual visa price and credit limit. Null = not set. */
interface Terms { usualPrice: number | null; creditLimit: number | null }
export interface Agency extends Terms { id: string; name: string; active: boolean; visas: number; opening: number; charged: number; paid: number; balance: number }
export interface Passenger {
  id: string; createdAt: string; name: string | null; passportNumber: string | null; nationality: string | null; readBy: string;
  status: 'billed' | 'free' | 'read' | 'unbilled'; agencyId: string | null; agency: string | null; amount: number | null;
}
export interface Entry {
  id: string; kind: 'opening' | 'charge' | 'payment'; date: string; name: string | null; passportNumber: string | null; nationality: string | null;
  visaType: string | null; invoiceNumber: number | null; mode: string | null; note: string | null; addedBy: string; cancelReason: string | null; debit: number; credit: number; balance: number;
}
export interface Header { company: string; phone: string | null; email: string | null; currency: Currency; address: string | null; bankDetails: string | null; logo: string | null }
export interface Statement {
  agency: { id: string; name: string; active: boolean } & Terms; opening: { id: string; amount: number; date: string }; header: Header;
  from: string | null; to: string | null; broughtForward: number; rows: Entry[]; totals: { debit: number; credit: number; balance: number };
}
type Values = Partial<{ kind: string; agency: string; active: boolean; usualPrice: number | null; creditLimit: number | null; amount: number; date: string; name: string | null; passportNumber: string | null; nationality: string | null; visaType: string | null; mode: string | null; note: string | null; reason: string }>;
export interface Correction { id: string; action: 'correct' | 'cancel' | 'agency'; before: Values; after: Values; createdAt: string; by: string }

const get = <T,>(ledger: string, params: Record<string, string | number | undefined> = {}) => {
  const given = Object.entries({ ledger, ...params }).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]);
  return () => api<T>(`/api/company?${new URLSearchParams(given)}`);
};
export const useAgencies = (enabled = true) => useQuery({ enabled, queryKey: ['agencies'], queryFn: get<{ currency: Currency; unbilled: number; agencies: Agency[] }>('agencies') });
export const usePassengers = (params: { page: number; size: number; status: string; search: string }) =>
  useQuery({ queryKey: ['passengers', params], queryFn: get<{ rows: Passenger[]; total: number; currency: Currency }>('passengers', params), placeholderData: (old) => old });
export const useStatement = (agency: string, from: string, to: string) =>
  useQuery({ queryKey: ['statement', agency, from, to], queryFn: get<Statement>('statement', { agency, from, to }), placeholderData: (old) => (old?.agency.id === agency ? old : undefined) });
export const useCorrections = (agency: string) => useQuery({ queryKey: ['corrections', agency], queryFn: get<{ rows: Correction[]; currency: Currency }>('changes', { agency }) });
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: get<Header>('settings') });

export interface Aged { id: string; name: string; balance: number; d30: number; d60: number; d90: number; older: number }
export interface Monthly { id: string; name: string; visas: number; charged: number; paid: number }
export interface Ages { currency: Currency; on: string; rows: Aged[] }
export interface Month { currency: Currency; month: string; agencies: Monthly[]; people: Monthly[] }
export const useAges = (on: string) => useQuery({ queryKey: ['ages', on], queryFn: get<Ages>('ages', { on }), placeholderData: (old) => old });
export const useMonth = (month: string) => useQuery({ queryKey: ['month', month], queryFn: get<Month>('month', { month }), placeholderData: (old) => old });

/** Whether Galamane has added the company's sponsor letter. */
export const useHasLetter = () => useQuery({ queryKey: ['company'], queryFn: () => api<{ hasLetter: boolean }>('/api/company'), select: (d) => d.hasLetter });

export interface Repeat { date: string; agency: string }
export const change = (body: { do: string } & Record<string, unknown>) => api<{ saved: boolean; repeat?: Repeat }>('/api/company', 'POST', body);

/** "2026-12-18" → "18 Dec 2026". A calendar day: never shifted to the reader's time zone. */
export const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** What an entry is called on the screen, in the PDF and in the Excel file. */
export function describe(e: Entry): { title: string; name: string; detail: string } {
  if (e.kind === 'opening') return { title: 'Opening balance', name: '', detail: '' };
  if (e.kind === 'payment') return { title: `Payment received: ${e.mode}`, name: '', detail: e.note ?? '' };
  return { title: e.visaType ?? 'Visa', name: e.name ?? '', detail: `Passport ${e.passportNumber} · ${countryLabel(e.nationality)}` };
}
/** 7 → "INV-0007". Empty for an entry without a number, such as a payment. */
export const invoiceText = (n: number | null) => (n === null ? '' : `INV-${String(n).padStart(4, '0')}`);
/** What the agency owes, or the advance it has paid. */
export const owed = (balance: number, currency: Currency) => (balance < 0 ? `${money(-balance, currency)} advance` : money(balance, currency));
export const period = (s: Pick<Statement, 'from' | 'to'>) =>
  s.from && s.to ? `${dayText(s.from)} to ${dayText(s.to)}` : s.from ? `From ${dayText(s.from)}` : s.to ? `Up to ${dayText(s.to)}` : 'All entries';
