import { countryLabel, type Currency, money } from '@genie/profile';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { change, type Passenger, useAgencies, usePassengers } from '@/accounts/data';
import { ChargeForm } from '@/accounts/forms';
import { Chip, ErrorNote, PageBody, PageHead } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { useChange } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { useRows } from '@/lib/rows';
import { dateTime, plural } from '@/lib/format';

function Actions({ p, currency }: { p: Passenger; currency: Currency }) {
  const { run, busy } = useChange();
  if (p.status === 'billed') return null;
  const free = (on: boolean) => () => run(() => change({ do: 'noCharge', id: p.id, on }), on ? 'Marked as No charge' : 'Marked as Not billed');
  return (
    <span className="flex justify-end gap-1">
      {p.status === 'free' ? <Button size="sm" variant="ghost" disabled={busy} onClick={free(false)}>Undo</Button> : <Button size="sm" variant="ghost" disabled={busy} onClick={free(true)}>No charge</Button>}
      <ChargeForm passenger={p} currency={currency} trigger={<Button size="sm" variant="outline">Bill</Button>} />
    </span>
  );
}

const EMPTY: Record<string, string> = {
  unbilled: 'Nobody is waiting to be billed. Passengers appear here when Genie fills their visa form.',
  read: 'No passports here. One that was read, but never filled in a visa form, waits here for 30 days.',
  all: 'No passports yet. They appear here when your team reads them in the extension.',
};
const col = columnsFor<Passenger>();
export function Passports() {
  const { values: { status }, set, page, setPage } = useFilters('status'), view = status || 'unbilled';
  const { data: accounts } = useAgencies();
  const [search, setSearch] = useState('');
  const { data, error, refetch, isPlaceholderData: stale } = usePassengers({ page, size: useRows(), status: view === 'all' ? '' : view, search: search.trim() }), currency = data?.currency ?? 'INR';
  const columns = useMemo<Columns<Passenger>>(() => [
    col.accessor('createdAt', { header: 'Read', cell: ({ row: { original: p } }) => <><div>{dateTime(p.createdAt)}</div><div className="max-w-32 truncate text-xs text-muted-foreground">{p.readBy}</div></> }),
    col.accessor('name', { header: 'Passenger', cell: ({ row: { original: p } }) => <><div className="max-w-64 truncate font-semibold">{p.name ?? 'Name not read'}</div><div className="text-xs text-muted-foreground">{p.passportNumber ?? 'No number'} · {countryLabel(p.nationality) || 'No nationality'}</div></> }),
    col.accessor('status', { header: 'Status', cell: ({ row: { original: p } }) => (p.status === 'billed' ? <Chip tone="ok">Billed</Chip> : p.status === 'free' ? <Chip>No charge</Chip> : p.status === 'read' ? <Chip>Read only</Chip> : <Chip tone="warn">Not billed</Chip>) }),
    col.accessor('agency', { header: 'Agency', cell: ({ row: { original: p } }) => p.agencyId && <Link className="block max-w-48 truncate hover:underline" to={`/agencies/${p.agencyId}`}>{p.agency}</Link> }),
    col.accessor('amount', { header: 'Amount', cell: (c) => c.getValue() !== null && money(c.getValue()!, currency) }),
    col.display({ id: 'actions', header: () => <span className="sr-only">Actions</span>, cell: ({ row }) => <Actions p={row.original} currency={currency} /> }),
  ], [currency]);
  return (
    <>
      <PageHead title="Passport log" sub="Every passport your team reads. A passenger who is never billed is removed after 90 days, or 30 days if Genie never filled their visa form." />
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(data || !error) && <DataTable columns={columns} data={data?.rows} right={['amount']} empty={search ? 'No passenger matches this search.' : EMPTY[view] ?? 'No passenger matches these filters.'} server={{ page, total: data?.total ?? 0, onPage: setPage, stale }} bar={
          <FilterBar views={{ label: 'Status', value: view, onChange: (v) => set({ status: v === 'unbilled' ? '' : v }), options: [['unbilled', 'Not billed', accounts?.unbilled], ['read', 'Read only'], ['billed', 'Billed'], ['free', 'No charge'], ['all', 'All passengers']] }}
            search={{ label: 'Search passengers', placeholder: 'Name or passport number', maxLength: 100, value: search, onChange: (v) => { setSearch(v); setPage(0); } }}
            onClear={view !== 'unbilled' || search ? () => { setSearch(''); set({ status: '' }); } : undefined} count={data && plural(data.total, 'passenger')} />} />}
      </PageBody>
    </>
  );
}
