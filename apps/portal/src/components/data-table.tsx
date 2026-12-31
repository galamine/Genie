import { type ColumnDef, createColumnHelper, createSortedRowModel, rowSortingFeature, type RowData, sortFn_alphanumeric, sortFn_text, tableFeatures, useTable } from '@tanstack/react-table';
import { cn } from 'cn';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import type { FilterBarProps } from '@/components/filters';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRows } from '@/lib/rows';

const features = tableFeatures({
  rowSortingFeature, sortedRowModel: createSortedRowModel(), sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
});
export const columnsFor = <T extends RowData>() => createColumnHelper<typeof features, T>();
/** `any`: every column has its own value type. */
export type Columns<T extends RowData> = ColumnDef<typeof features, T, any>[];

interface FrameProps { bar?: ReactNode; stale?: boolean; page: number; total: number; onPage: (page: number) => void; children: ReactNode }
/**
 * The frame of a list: its filter bar, the table, then its pages.
 * On a big screen a long table scrolls inside the frame, so its header and its pages stay in view.
 */
export function TableFrame({ bar, stale, page, total, onPage, children }: FrameProps) {
  const box = useRef<HTMLDivElement>(null), shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    box.current?.querySelector('[data-slot=table-container]')?.scrollTo({ top: 0 });
    if (box.current && box.current.getBoundingClientRect().top < 0) box.current.scrollIntoView({ block: 'start' });
  }, [page]);
  return (
    <div ref={box} className="scroll-mt-16 overflow-hidden rounded-2xl border bg-card lg:scroll-mt-2">
      {bar}
      <div aria-busy={stale} className={cn('transition-opacity lg:[&_[data-slot=table-container]]:max-h-[max(20rem,calc(100dvh-11rem))] [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card [&_th]:shadow-[inset_0_-1px_0_var(--border)]', stale && 'opacity-60')}>{children}</div>
      <Pager page={page} total={total} onPage={onPage} />
    </div>
  );
}

interface Props<T extends RowData> {
  columns: Columns<T>;
  data: T[] | undefined;
  empty: string;
  /** When it has filters to clear, an empty list offers that too. */
  bar?: ReactElement<FilterBarProps>;
  /** Ids of the columns with numbers: they line up on the right. */
  right?: string[];
  /** The server already sorted and cut the page. Without it, the table sorts and pages by itself. */
  server?: { page: number; total: number; onPage: (page: number) => void; stale: boolean };
}
const NONE: never[] = [];

export function DataTable<T extends { id: string }>({ columns, data, empty, bar, right = [], server }: Props<T>) {
  const table = useTable({
    features, columns, data: data ?? (NONE as T[]), getRowId: (r) => r.id,
    enableSorting: !server,
  });
  // Another filter or search starts at the first page again. A change to a row does not.
  const size = useRows(), filter = useLocation().search + (bar?.props.search?.value ?? '');
  const [at, setAt] = useState({ filter, page: 0 }), own = at.filter === filter ? at.page : 0;
  const onPage = server?.onPage ?? ((page: number) => setAt({ filter, page }));
  const { rows } = table.getRowModel(), clear = bar?.props.onClear;

  return (
    <TableFrame bar={bar} stale={server?.stale} page={server?.page ?? own} total={server?.total ?? rows.length} onPage={onPage}>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((g) => (
            <TableRow key={g.id} className="hover:bg-transparent">
              {g.headers.map((h) => {
                const sorted = h.column.getIsSorted();
                const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ChevronsUpDown;
                return (
                  <TableHead key={h.id} className={cn(right.includes(h.column.id) && 'text-right')} aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {h.column.getCanSort() ? (
                      <button type="button" className="-mx-1 inline-flex items-center gap-1 rounded px-1 outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => { h.column.toggleSorting(); onPage(0); }}>
                        <table.FlexRender header={h} /><Icon className={`size-3 ${sorted ? '' : 'opacity-40'}`} aria-hidden />
                      </button>
                    ) : <table.FlexRender header={h} />}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {!data && Array.from({ length: 5 }, (_, i) => <TableRow key={i}><TableCell colSpan={columns.length}><Skeleton className="h-5 w-full" /></TableCell></TableRow>)}
          {data && !data.length && <TableRow className="hover:bg-transparent"><TableCell colSpan={columns.length} className="py-10 text-center whitespace-normal text-muted-foreground"><p>{empty}</p>{clear && <Button size="sm" variant="outline" className="mt-3" onClick={clear}>Clear filters</Button>}</TableCell></TableRow>}
          {(server ? rows : rows.slice(own * size, (own + 1) * size)).map((r) => <TableRow key={r.id}>{r.getAllCells().map((c) => <TableCell key={c.id} className={cn(right.includes(c.column.id) && 'text-right tabular-nums')}><table.FlexRender cell={c} /></TableCell>)}</TableRow>)}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
