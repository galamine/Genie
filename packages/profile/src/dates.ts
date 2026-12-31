// Zod-free helpers (safe to import from the content script).
/** YYYY-MM-DD → DD-MM-YYYY (null-safe). */
export const isoToDmy = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : '');
/** DD-MM-YYYY → YYYY-MM-DD, or null if not that format or not a real date (31-02-2026). */
export function dmyToIso(dmy: string): string | null {
  if (!/^\d{2}-\d{2}-\d{4}$/.test(dmy.trim())) return null;
  const iso = dmy.trim().split('-').reverse().join('-');
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** The calendar day where the person is, as YYYY-MM-DD. Not UTC: early in the morning that is still yesterday. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Whole months between two ISO dates (b - a). */
export function monthsBetween(aIso: string, bIso: string): number {
  const a = new Date(aIso + 'T00:00:00Z'), b = new Date(bIso + 'T00:00:00Z');
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) m -= 1;
  return m;
}

export interface PassportDates { dateOfBirth: string | null; dateOfIssue: string | null; dateOfExpiry: string | null }

/** Sanity rules for passport dates. Used on extraction (API) and again on every operator edit (panel). */
export function dateProblem(key: keyof PassportDates, p: PassportDates, todayIso: string): string | null {
  const value = p[key];
  if (!value) return null;
  if (key === 'dateOfBirth') return value > todayIso ? 'Date of birth is in the future' : null;
  if (key === 'dateOfIssue') {
    if (value > todayIso) return 'Issue date is in the future';
    return p.dateOfExpiry && value >= p.dateOfExpiry ? 'Issue date is after expiry' : null;
  }
  if (value <= todayIso) return 'Passport has expired';
  const months = monthsBetween(todayIso, value);
  return months < 6 ? `Expires in ${months} month(s): Oman requires 6 months' validity` : null;
}
