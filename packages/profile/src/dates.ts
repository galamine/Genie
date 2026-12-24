// Zod-free helpers (safe to import from the content script).
/** YYYY-MM-DD → DD-MM-YYYY (null-safe). */
export const isoToDmy = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : '');
/** DD-MM-YYYY → YYYY-MM-DD, or null if not that format. */
export const dmyToIso = (dmy: string) => (/^\d{2}-\d{2}-\d{4}$/.test(dmy.trim()) ? dmy.trim().split('-').reverse().join('-') : null);

/** Whole months between two ISO dates (b - a). */
export function monthsBetween(aIso: string, bIso: string): number {
  const a = new Date(aIso + 'T00:00:00Z'), b = new Date(bIso + 'T00:00:00Z');
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) m -= 1;
  return m;
}
