import { useSearchParams } from 'react-router';

/**
 * A page's filters, kept in the address so a reload, Back or a shared link shows the same list.
 * Typed searches stay out of it: they can be a passenger's name.
 */
export function useFilters<K extends string>(...keys: K[]) {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])) as Record<K, string>;
  const change = (next: Record<string, string | undefined>) => setParams((old) => {
    const p = new URLSearchParams(old);
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v); else p.delete(k);
    return p;
  }, { replace: true });
  return {
    values,
    /** Any change goes back to the first page. */
    set: (next: Partial<Record<K, string>>) => change({ ...next, page: '' }),
    clear: () => change(Object.fromEntries([...keys, 'page'].map((k) => [k, '']))),
    active: keys.some((k) => values[k]),
    page: Math.max(0, Math.trunc(Number(params.get('page'))) || 0),
    setPage: (page: number) => change({ page: page ? String(page) : '' }),
  };
}

/** The open tab of a page. The first one is the default and adds nothing to the address. */
export function useTab<T extends string>(tabs: readonly T[]): T {
  const [params] = useSearchParams();
  return tabs.find((t) => t === params.get('tab')) ?? tabs[0];
}
