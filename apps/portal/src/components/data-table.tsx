import { type ColumnDef, createColumnHelper, createPaginatedRowModel, createSortedRowModel, rowPaginationFeature, rowSortingFeature, type RowData, sortFn_alphanumeric, sortFn_text, tableFeatures, useTable } from '@tanstack/react-table';
import { cn } from 'cn';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { num } from '@/lib/format';

const features = tableFeatures({
  rowSortingFeature, sortedRowModel: createSortedRowModel(), sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
  rowPaginationFeature, paginatedRowModel: createPaginatedRowModel(),
});
export const columnsFor = <T extends RowData>() => createColumnHelper<typeof features, T>();
/** `any`: every column has its own value type. */
export type Columns<T extends RowData> = ColumnDef<typeof features, T, any>[];

/** The frame of a list: its filter bar on top, then the table. */
export const TableFrame = ({ bar, stale, children }: { bar?: ReactNode; stale?: boolean; children: ReactNode }) => (
  <div className="overflow-hidden rounded-2xl border bg-card">{bar}<div className={cn(stale && 'opacity-60')}>{children}</div></div>
);

interface Props<T extends RowData> {
  columns: Columns<T>;
  data: T[] | undefined;
  empty: string;
  bar?: ReactNode;
  /** Ids of the columns with numbers: they line up on the right. */
  right?: string[];
  /** The server already sorted and cut the page. Without it, the table sorts and pages by itself. */
  server?: { page: number; pageSize: number; total: number; onPage: (page: number) => void };
}
const NONE: never[] = [];

export function DataTable<T extends { id: string }>({ columns, data, empty, bar, right = [], server }: Props<T>) {
  const table = useTable({
    features, columns, data: data ?? (NONE as T[]), getRowId: (r) => r.id,
    initialState: { pagination: { pageIndex: 0, pageSize: 25 } },
    enableSorting: !server,
    manualPagination: !!server,
  });
  const { pageIndex, pageSize } = server ? { pageIndex: server.page, pageSize: server.pageSize } : table.state.pagination;
  const total = server?.total ?? data?.length ?? 0;
  const go = (p: number) => (server ? server.onPage(p) : table.setPageIndex(p));

  return (
    <TableFrame bar={bar}>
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
                      <button type="button" className="-mx-1 inline-flex items-center gap-1 rounded px-1 outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={h.column.getToggleSortingHandler()}>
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
          {data && !data.length && <TableRow className="hover:bg-transparent"><TableCell colSpan={columns.length} className="py-10 text-center whitespace-normal text-muted-foreground">{empty}</TableCell></TableRow>}
          {table.getRowModel().rows.map((r) => <TableRow key={r.id}>{r.getAllCells().map((c) => <TableCell key={c.id} className={cn(right.includes(c.column.id) && 'text-right tabular-nums')}><table.FlexRender cell={c} /></TableCell>)}</TableRow>)}
        </TableBody>
      </Table>
      {(total > pageSize || pageIndex > 0) && (
        <div className="flex items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="flex-1">{num(Math.min(total, pageIndex * pageSize + 1))}–{num(Math.min(total, (pageIndex + 1) * pageSize))} of {num(total)}</span>
          <Button size="sm" variant="outline" disabled={pageIndex === 0} onClick={() => go(pageIndex - 1)}>Previous</Button>
          <Button size="sm" variant="outline" disabled={(pageIndex + 1) * pageSize >= total} onClick={() => go(pageIndex + 1)}>Next</Button>
        </div>
      )}
    </TableFrame>
  );
}
