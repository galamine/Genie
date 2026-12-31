import { type Currency, localDay, money } from '@genie/profile';
import { cn } from 'cn';
import { Download } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { type Aged, type Monthly, useAges, useMonth } from '@/accounts/data';
import { downloadAges, downloadMonth, monthText } from '@/accounts/export';
import { Chip, ErrorNote, PageBody, PageHead, Pick, Stat, Stats } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFilters, useTab } from '@/lib/filters';
import { num, plural } from '@/lib/format';

const add = <T,>(rows: T[] | undefined, of: (r: T) => number) => rows?.reduce((n, r) => n + of(r), 0) ?? 0;
function Excel({ make, off }: { make: () => Promise<void>; off: boolean }) {
  return <Button variant="outline" disabled={off} onClick={() => make().catch(() => toast.error('The Excel file could not be made. Try again.'))}><Download />Excel</Button>;
}
const agencyLink = (r: { id: string; name: string }) => <Link to={`/agencies/${r.id}`} className="block max-w-64 truncate font-semibold hover:underline">{r.name}</Link>;

const aged = columnsFor<Aged>();
function Owing() {
  const { values, set } = useFilters('on'), on = values.on || localDay(), { data, error, refetch, isPlaceholderData } = useAges(on), currency = data?.currency ?? 'INR';
  const columns = useMemo<Columns<Aged>>(() => {
    const sum = (key: 'd30' | 'd60' | 'd90' | 'older', header: string) => aged.accessor(key, { header, cell: (c) => <span className={cn(key === 'older' && c.getValue() > 0 && 'font-semibold text-bad')}>{c.getValue() ? money(c.getValue(), currency) : '–'}</span> });
    return [
      aged.accessor('name', { header: 'Agency', cell: ({ row }) => agencyLink(row.original) }),
      sum('d30', '0–30 days'), sum('d60', '31–60 days'), sum('d90', '61–90 days'), sum('older', 'Over 90 days'),
      aged.accessor('balance', { header: 'Balance', cell: (c) => { const n = c.getValue(); return <span className="flex items-center justify-end gap-2 font-semibold">{n < 0 && <Chip tone="ok">advance</Chip>}{money(Math.abs(n), currency)}</span>; } }),
    ];
  }, [currency]);
  return (
    <>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <Stats>
        {([['0–30 days', 'd30'], ['31–60 days', 'd60'], ['61–90 days', 'd90'], ['Over 90 days', 'older']] as const).map(([label, key]) => <Stat key={key} label={label}>{money(add(data?.rows, (r) => r[key]), currency)}</Stat>)}
        <Stat label="Agencies owe in total">{money(add(data?.rows, (r) => Math.max(0, r.balance)), currency)}</Stat>
      </Stats>
      {(data || !error) && <DataTable columns={columns} data={data?.rows} right={['d30', 'd60', 'd90', 'older', 'balance']} empty="No agency owes anything on this day." bar={
        <FilterBar count={data && plural(data.rows.length, 'agency', 'agencies')} onClear={values.on && values.on !== localDay() ? () => set({ on: '' }) : undefined} actions={<Excel off={!data?.rows.length || isPlaceholderData} make={() => downloadAges(data!)} />}>
          <label className="flex items-center gap-2 text-muted-foreground">On<Input type="date" className="w-40 rounded-lg text-foreground" value={on} max={localDay()} onChange={(e) => set({ on: e.target.value })} /></label>
        </FilterBar>} />}
      <p className="text-xs text-muted-foreground">Payments clear the oldest charges first. An opening balance is counted from its own date.</p>
    </>
  );
}

const SUMS = ['visas', 'charged', 'paid'];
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
  const all = months(), { values, set } = useFilters('month'), month = all.includes(values.month) ? values.month : all[0], { data, error, refetch, isPlaceholderData } = useMonth(month), currency = data?.currency ?? 'INR';
  const [agencies, people] = useMemo(() => [monthColumns('Agency', currency, true), monthColumns('Added by', currency, false)], [currency]);
  return (
    <>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <Stats>
        <Stat label="Visas">{num(add(data?.agencies, (r) => r.visas))}</Stat><Stat label="Charged">{money(add(data?.agencies, (r) => r.charged), currency)}</Stat><Stat label="Payments">{money(add(data?.agencies, (r) => r.paid), currency)}</Stat>
      </Stats>
      {(data || !error) && <><DataTable columns={agencies} data={data?.agencies} right={SUMS} empty="No charges or payments in this month." bar={
        <FilterBar count={data && plural(data.agencies.length, 'agency', 'agencies')} actions={<Excel off={!data?.agencies.length || isPlaceholderData} make={() => downloadMonth(data!)} />}>
          <Pick label="Month" className="rounded-lg font-semibold" value={month} onChange={(v) => set({ month: v })} options={all.map((m) => [m, monthText(m)] as const)} />
        </FilterBar>} /><h2 className="text-base font-semibold">By person</h2><DataTable columns={people} data={data?.people} right={SUMS} empty="Nobody added anything in this month." /></>}
      <p className="text-xs text-muted-foreground">By the date of each entry. Cancelled entries and opening balances are not counted.</p>
    </>
  );
}

const TABS = ['owing', 'month'] as const;
export function Reports() {
  const tab = useTab(TABS);
  return (
    <>
      <PageHead title="Reports" sub="Where the money is, and what was done" tab={tab} tabs={[{ value: 'owing', text: 'Who owes what' }, { value: 'month', text: 'Monthly summary' }]} />
      <PageBody>{tab === 'month' ? <ByMonth /> : <Owing />}</PageBody>
    </>
  );
}
