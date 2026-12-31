import { useSyncExternalStore } from 'react';

/** How many rows a page of any list has. One choice for the whole portal, remembered in this browser. */
export const ROWS = [25, 50, 100] as const;
const KEY = 'genie-rows', listeners = new Set<() => void>();
let rows = ROWS.find((n) => String(n) === read()) ?? ROWS[0];

function read() { try { return localStorage.getItem(KEY); } catch { return null; } } // storage can be blocked
export function setRows(n: number) {
  rows = ROWS.find((r) => r === n) ?? ROWS[0];
  try { localStorage.setItem(KEY, String(rows)); } catch { /* then it lasts until a reload */ }
  listeners.forEach((f) => f());
}
export const useRows = (): number => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => rows);

/** The first, the last, and the pages around this one. null = a gap. */
export function pageList(page: number, pages: number): (number | null)[] {
  const from = Math.max(1, Math.min(page - 1, pages - 4)), to = Math.min(pages - 2, Math.max(page + 1, 3));
  const middle = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  return [0, ...(from > 1 ? [null] : []), ...middle, ...(to < pages - 2 ? [null] : []), ...(pages > 1 ? [pages - 1] : [])];
}
