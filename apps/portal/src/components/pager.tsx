import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { num } from '@/lib/format';
import { pageList, ROWS, setRows, useRows } from '@/lib/rows';

/** Under every list: which rows these are, how many to show, and the other pages. Pages count from 0. */
export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const size = useRows(), pages = Math.max(1, Math.ceil(total / size)), last = pages - 1;
  // The last rows of the last page can go away, for example after billing them.
  useEffect(() => { if (total && page > last) onPage(last); }, [total, page, last]);
  if (!total) return null;
  const at = Math.min(page, last);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2 text-xs text-muted-foreground tabular-nums">
      <span>{num(at * size + 1)}–{num(Math.min(total, (at + 1) * size))} of {num(total)}</span>
      {total > ROWS[0] && (
        <div className="flex items-center gap-2">
          <span aria-hidden>Rows</span>
          {/* Stays at the rows on the screen. */}
          <Select value={String(size)} onValueChange={(v) => { setRows(Number(v)); onPage(Math.floor((at * size) / Number(v))); }}>
            <SelectTrigger size="sm" aria-label="Rows per page" className="gap-1 rounded-lg bg-card px-2 text-xs text-foreground"><SelectValue /></SelectTrigger>
            <SelectContent position="popper">{ROWS.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Pages of this list" className="ml-auto flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" className="rounded-lg" aria-label="Previous page" disabled={!at} onClick={() => onPage(at - 1)}><ChevronLeft /></Button>
          <span className="px-1 sm:hidden">Page {num(at + 1)} of {num(pages)}</span>
          {pageList(at, pages).map((p, i) => (p === null
            ? <span key={`gap${i}`} className="px-1 max-sm:hidden" aria-hidden>…</span>
            : <Button key={p} size="sm" variant={p === at ? 'secondary' : 'ghost'} className="min-w-8 rounded-lg px-2 text-xs max-sm:hidden" aria-label={`Page ${p + 1}`} aria-current={p === at ? 'page' : undefined} onClick={() => onPage(p)}>{num(p + 1)}</Button>))}
          <Button size="icon-sm" variant="ghost" className="rounded-lg" aria-label="Next page" disabled={at === last} onClick={() => onPage(at + 1)}><ChevronRight /></Button>
        </nav>
      )}
    </div>
  );
}
