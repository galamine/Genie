import { ERRORS, isErrorCode } from '@genie/profile/errors';

/** Postgres can send "2026-12-27 06:00:00.12+00", which is not a standard date. */
const parse = (s: string) => new Date(s.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
export const time = (s: string | null) => (s ? parse(s).getTime() : 0);

export const date = (s: string | null) => (s ? parse(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
export const dateTime = (s: string) => parse(s).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Chart days are UTC calendar days: never shifted to the reader's time zone. */
export const chartDay = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function ago(s: string | null): string {
  if (!s) return 'Never';
  const min = (parse(s).getTime() - Date.now()) / 60_000;
  if (min > -1) return 'Just now';
  if (min > -60) return relative.format(Math.round(min), 'minute');
  if (min > -1440) return relative.format(Math.round(min / 60), 'hour');
  return min > -43_200 ? relative.format(Math.round(min / 1440), 'day') : date(s);
}

export const num = (n: number) => n.toLocaleString();
export const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : '–');
export const seconds = (ms: number | null) => (ms === null ? '–' : `${(ms / 1000).toFixed(1)} s`);
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const reason = (code: string) => (isErrorCode(code) ? ERRORS[code].title : code);

/** True when every word typed is somewhere in the fields. */
export const matches = (search: string, ...fields: (string | null)[]) => {
  const text = fields.join(' ').toLowerCase();
  return search.toLowerCase().split(/\s+/).every((w) => text.includes(w));
};
