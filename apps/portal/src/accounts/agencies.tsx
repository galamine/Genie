import { money } from '@genie/profile';
import { FileUp, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { type Agency, useAgencies } from '@/accounts/data';
import { AgencyForm, PaymentForm } from '@/accounts/forms';
import { ImportForm } from '@/accounts/import-form';
import { Chip, ErrorNote, PageHead, SearchBox } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { isCompanyAdmin } from '@/lib/api';
import { matches, num, plural } from '@/lib/format';

const col = columnsFor<Agency>();

export function Agencies() {
  const { data, error, refetch } = useAgencies(), currency = data?.currency ?? 'INR';
  const [search, setSearch] = useState('');
  const shown = useMemo(() => data?.agencies.filter((a) => matches(search, a.name)), [data, search]);
  const columns = useMemo<Columns<Agency>>(() => {
    const sum = (key: 'opening' | 'charged' | 'paid', header: string) => col.accessor(key, { header, cell: (c) => money(c.getValue(), currency) });
    return [
      col.accessor('name', { header: 'Agency', cell: ({ row: { original: a } }) => <span className="flex items-center gap-2"><Link to={`/agencies/${a.id}`} className="max-w-64 truncate font-semibold hover:underline">{a.name}</Link>{!a.active && <Chip>Off</Chip>}</span> }),
      col.accessor('visas', { header: 'Visas', cell: (c) => num(c.getValue()) }),
      sum('opening', 'Opening'), sum('charged', 'Charged'), sum('paid', 'Paid'),
      col.accessor('balance', { header: 'Balance', cell: (c) => { const n = c.getValue(), limit = c.row.original.creditLimit; return <span className="flex items-center gap-2 font-semibold">{money(Math.abs(n), currency)}{n < 0 && <Chip tone="ok">advance</Chip>}{limit !== null && n > limit && <Chip tone="bad">over limit</Chip>}</span>; } }),
    ];
  }, [currency]);
  const total = data?.agencies.reduce((n, a) => n + Math.max(0, a.balance), 0);
  return (
    <>
      <PageHead title="Agencies">
        {isCompanyAdmin() && data && <ImportForm currency={currency} existing={data.agencies.map((a) => a.name)} trigger={<Button variant="outline"><FileUp />Import from Excel</Button>} />}
        {isCompanyAdmin() && data && <AgencyForm currency={currency} trigger={<Button variant="outline"><Plus />Add agency</Button>} />}
        {!!data?.agencies.length && <PaymentForm currency={currency} trigger={<Button><Plus />Add payment</Button>} />}
      </PageHead>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      {!!data?.unbilled && <Link to="/passports?status=unbilled" className="mb-4 block rounded-xl bg-warn-bg px-4 py-3 font-semibold text-warn hover:underline">{plural(data.unbilled, 'passenger is', 'passengers are')} not billed yet</Link>}
      {total !== undefined && <div className="mb-4"><div className="text-xs text-muted-foreground">Agencies owe in total</div><div data-testid="total" className="text-3xl font-semibold tracking-tight">{money(total, currency)}</div></div>}
      <div className="mb-3"><SearchBox placeholder="Agency name" aria-label="Search agencies" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {(shown || !error) && <DataTable columns={columns} data={shown} empty={data?.agencies.length ? 'No agency matches this name.' : isCompanyAdmin() ? 'No agencies yet. Import them from Excel, or add the first one with what it owes today.' : 'No agencies yet. Your admin adds them.'} />}
    </>
  );
}
