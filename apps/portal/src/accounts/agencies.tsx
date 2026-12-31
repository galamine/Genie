import { money, overLimit } from '@genie/profile';
import { FileUp, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { type Agency, useAgencies } from '@/accounts/data';
import { AgencyForm, PaymentForm } from '@/accounts/forms';
import { ImportForm } from '@/accounts/import-form';
import { Chip, ErrorNote, PageBody, PageHead, Stat, Stats } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { isCompanyAdmin } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { matches, num, plural } from '@/lib/format';

const isOver = (a: Agency) => overLimit(a.balance, 0, a.creditLimit);
const VIEWS: [value: string, text: string, is: (a: Agency) => boolean][] = [
  ['', 'All', () => true], ['owing', 'Owing', (a) => a.balance > 0], ['advance', 'In advance', (a) => a.balance < 0], ['over', 'Over limit', isOver], ['off', 'Off', (a) => !a.active],
];

const col = columnsFor<Agency>();

export function Agencies() {
  const { data, error, refetch } = useAgencies(), currency = data?.currency ?? 'INR';
  const [search, setSearch] = useState('');
  const columns = useMemo<Columns<Agency>>(() => {
    const sum = (key: 'opening' | 'charged' | 'paid', header: string) => col.accessor(key, { header, cell: (c) => money(c.getValue(), currency) });
    return [
      col.accessor('name', { header: 'Agency', cell: ({ row: { original: a } }) => <span className="flex items-center gap-2"><Link to={`/agencies/${a.id}`} className="max-w-64 truncate font-semibold hover:underline">{a.name}</Link>{!a.active && <Chip>Off</Chip>}</span> }),
      col.accessor('visas', { header: 'Visas', cell: (c) => num(c.getValue()) }),
      sum('opening', 'Opening'), sum('charged', 'Charged'), sum('paid', 'Paid'),
      col.accessor('balance', { header: 'Balance', cell: (c) => { const n = c.getValue(); return <span className="flex items-center justify-end gap-2 font-semibold">{n < 0 && <Chip tone="ok">advance</Chip>}{isOver(c.row.original) && <Chip tone="bad">over limit</Chip>}{money(Math.abs(n), currency)}</span>; } }),
    ];
  }, [currency]);
  const { values: { show }, set } = useFilters('show');
  const found = useMemo(() => data?.agencies.filter((a) => matches(search, a.name)), [data, search]);
  const shown = useMemo(() => found?.filter((a) => (VIEWS.find(([v]) => v === show)?.[2] ?? (() => true))(a)), [found, show]);
  const sumOf = (of: (a: Agency) => number) => money(data?.agencies.reduce((n, a) => n + of(a), 0) ?? 0, currency);
  const over = data?.agencies.filter(isOver).length ?? 0;
  return (
    <>
      <PageHead title="Agencies" sub="What each travel agency owes you">
        {isCompanyAdmin() && data && <ImportForm currency={currency} existing={data.agencies.map((a) => a.name)} trigger={<Button variant="outline"><FileUp />Import from Excel</Button>} />}
        {isCompanyAdmin() && data && <AgencyForm currency={currency} trigger={<Button variant="outline"><Plus />Add agency</Button>} />}
        {!!data?.agencies.length && <PaymentForm currency={currency} trigger={<Button><Plus />Add payment</Button>} />}
      </PageHead>
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {data && (
          <Stats>
            <Stat label="Agencies owe in total"><span data-testid="total">{sumOf((a) => Math.max(0, a.balance))}</span></Stat>
            <Stat label="Paid in advance">{sumOf((a) => Math.max(0, -a.balance))}</Stat>
            <Stat label="Over their credit limit" note={!!over && <button type="button" className="font-semibold text-violet-text hover:underline" onClick={() => set({ show: 'over' })}>Show them</button>}><span className={over ? 'text-bad' : undefined}>{num(over)}</span></Stat>
            <Stat label="Passengers not billed yet" note={!!data.unbilled && <Link to="/passports?status=unbilled" className="font-semibold text-violet-text hover:underline">Bill them</Link>}><span className={data.unbilled ? 'text-warn' : undefined}>{num(data.unbilled)}</span></Stat>
          </Stats>
        )}
        {(shown || !error) && <DataTable columns={columns} data={shown} right={['visas', 'opening', 'charged', 'paid', 'balance']} empty={data?.agencies.length ? 'No agency matches these filters.' : isCompanyAdmin() ? 'No agencies yet. Import them from Excel, or add the first one with what it owes today.' : 'No agencies yet. Your admin adds them.'} bar={
          <FilterBar views={{ label: 'Show', value: show, onChange: (v) => set({ show: v }), options: VIEWS.map(([v, text, is]) => [v, text, found?.filter(is).length] as const) }}
            search={{ label: 'Search agencies', placeholder: 'Agency name', value: search, onChange: setSearch }}
            onClear={show || search ? () => { set({ show: '' }); setSearch(''); } : undefined} count={shown && plural(shown.length, 'agency', 'agencies')} />} />}
      </PageBody>
    </>
  );
}
