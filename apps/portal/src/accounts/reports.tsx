import { type Currency, localDay, money } from '@genie/profile';
import { cn } from 'cn';
import { Download } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { type Aged, type Monthly, useAges, useMonth } from '@/accounts/data';
import { downloadAges, downloadMonth, monthText } from '@/accounts/export';
import { Chip, ErrorNote, PageHead, Pick } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { num } from '@/lib/format';

const add = <T,>(rows: T[] | undefined, of: (r: T) => number) => rows?.reduce((n, r) => n + of(r), 0) ?? 0;
const Tile = ({ label, children }: { label: string; children: ReactNode }) => <div className="rounded-2xl border bg-card p-4"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-xl font-semibold tracking-tight">{children}</div></div>;
const Excel = ({ make, off }: { make: () => Promise<void>; off: boolean }) => <Button variant="outline" disabled={off} onClick={() => make().catch(() => toast.error('The Excel file could not be made. Try again.'))}><Download />Excel</Button>;
const agencyLink = (r: { id: string; name: string }) => <Link to={`/agencies/${r.id}`} className="block max-w-64 truncate font-semibold hover:underline">{r.name}</Link>;

const aged = columnsFor<Aged>();
function Owing() {
  const [on, setOn] = useState(localDay()), { data, error, refetch, isPlaceholderData } = useAges(on || localDay()), currency = data?.currency ?? 'INR';
  const columns = useMemo<Columns<Aged>>(() => {
    const sum = (key: 'd30' | 'd60' | 'd90' | 'older', header: string) => aged.accessor(key, { header, cell: (c) => <span className={cn(key === 'older' && c.getValue() > 0 && 'font-semibold text-bad')}>{c.getValue() ? money(c.getValue(), currency) : '–'}</span> });
    return [
      aged.accessor('name', { header: 'Agency', cell: ({ row }) => agencyLink(row.original) }),
      sum('d30', '0–30 days'), sum('d60', '31–60 days'), sum('d90', '61–90 days'), sum('older', 'Over 90 days'),
      aged.accessor('balance', { header: 'Balance', cell: (c) => { const n = c.getValue(); return <span className="flex items-center gap-2 font-semibold">{money(Math.abs(n), currency)}{n < 0 && <Chip tone="ok">advance</Chip>}</span>; } }),
    ];
  }, [currency]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5"><Label htmlFor="on">On</Label><Input id="on" type="date" className="w-40 bg-card" value={on} max={localDay()} onChange={(e) => setOn(e.target.value)} /></div>
        <span className="flex-1" /><Excel off={!data?.rows.length || isPlaceholderData} make={() => downloadAges(data!)} />
      </div>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {([['0–30 days', 'd30'], ['31–60 days', 'd60'], ['61–90 days', 'd90'], ['Over 90 days', 'older']] as const).map(([label, key]) => <Tile key={key} label={label}>{money(add(data?.rows, (r) => r[key]), currency)}</Tile>)}
        <Tile label="Agencies owe in total">{money(add(data?.rows, (r) => Math.max(0, r.balance)), currency)}</Tile>
      </div>
      {(data || !error) && <DataTable columns={columns} data={data?.rows} empty="No agency owes anything on this day." />}
      <p className="mt-3 text-xs text-muted-foreground">Payments clear the oldest charges first. An opening balance is counted from its own date.</p>
    </>
  );
}

const monthly = columnsFor<Monthly>();
const monthColumns = (header: string, currency: Currency, link: boolean): Columns<Monthly> => [
  monthly.accessor('name', { header, cell: ({ row }) => (link ? agencyLink(row.original) : <span className="font-semibold">{row.original.name}</span>) }),
  monthly.accessor('visas', { header: 'Visas', cell: (c) => num(c.getValue()) }),
  monthly.accessor('charged', { header: 'Charged', cell: (c) => money(c.getValue(), currency) }),
  monthly.accessor('paid', { header: 'Payments', cell: (c) => money(c.getValue(), currency) }),
];
/** This month and the 23 before it, as "2026-12". */
function months(): string[] {
  const [y, m] = localDay().split('-').map(Number);
  return Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}
function ByMonth() {
  const all = months(), [month, setMonth] = useState(all[0]), { data, error, refetch, isPlaceholderData } = useMonth(month), currency = data?.currency ?? 'INR';
  const [agencies, people] = useMemo(() => [monthColumns('Agency', currency, true), monthColumns('Added by', currency, false)], [currency]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Pick label="Month" value={month} onChange={setMonth} options={all.map((m) => [m, monthText(m)] as const)} />
        <span className="flex-1" /><Excel off={!data?.agencies.length || isPlaceholderData} make={() => downloadMonth(data!)} />
      </div>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Visas">{num(add(data?.agencies, (r) => r.visas))}</Tile><Tile label="Charged">{money(add(data?.agencies, (r) => r.charged), currency)}</Tile><Tile label="Payments">{money(add(data?.agencies, (r) => r.paid), currency)}</Tile>
      </div>
      {(data || !error) && <><DataTable columns={agencies} data={data?.agencies} empty="No charges or payments in this month." /><h2 className="mt-6 mb-3 text-base font-semibold">By person</h2><DataTable columns={people} data={data?.people} empty="Nobody added anything in this month." /></>}
      <p className="mt-3 text-xs text-muted-foreground">By the date of each entry. Cancelled entries and opening balances are not counted.</p>
    </>
  );
}

export function Reports() {
  const [params, setParams] = useSearchParams(), month = params.get('show') === 'month';
  const tab = (label: string, on: boolean, show: string) => <button type="button" aria-pressed={on} onClick={() => setParams({ show }, { replace: true })} className={cn('rounded-full px-4 py-1.5 font-semibold text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', on && 'bg-card text-foreground shadow-xs')}>{label}</button>;
  return (
    <>
      <PageHead title="Reports"><div role="group" aria-label="Report" className="flex rounded-full bg-secondary p-1">{tab('Who owes what', !month, 'owing')}{tab('Monthly summary', month, 'month')}</div></PageHead>
      {month ? <ByMonth /> : <Owing />}
    </>
  );
}
