import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Chip, CompanyChip, companyStatus, ErrorNote, PageBody, PageHead } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { InviteDialog } from '@/components/dialogs';
import { Facet, FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { type Company, useCompanies } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { ago, date, matches, num, plural, time } from '@/lib/format';

const col = columnsFor<Company>();
const columns: Columns<Company> = [
  col.accessor('name', { header: 'Company', cell: ({ row: { original: c } }) => (
    <div className="max-w-72">
      <Link to={`/companies/${c.id}`} className="block truncate font-semibold hover:underline">{c.name}</Link>
      <div className="truncate text-xs text-muted-foreground">{c.country ? `${c.contactName} · ${c.country}` : 'Profile not completed'}</div>
    </div>
  ) }),
  col.accessor('users', { header: 'People', cell: (c) => num(c.getValue()) }),
  col.accessor('readsThisMonth', { header: 'Reads this month', cell: ({ row: { original: c } }) => `${num(c.readsThisMonth)}${c.monthlyCap === null ? '' : ` of ${num(c.monthlyCap)}`}` }),
  col.accessor('failedThisMonth', { header: 'Failed', cell: (c) => num(c.getValue()) }),
  col.accessor((c) => time(c.lastRead), { id: 'last', header: 'Last read', cell: ({ row }) => ago(row.original.lastRead) }),
  col.accessor((c) => time(c.createdAt), { id: 'joined', header: 'Joined', cell: ({ row }) => date(row.original.createdAt) }),
  col.accessor(companyStatus, { id: 'status', header: 'Status', cell: ({ row: { original: c } }) => <span className="flex flex-wrap gap-1"><CompanyChip company={c} />{!c.letterAt && <Chip tone="warn">Letter missing</Chip>}</span> }),
];

const STATUSES = ['Active', 'Near limit', 'Limit reached', 'Off'] as const;

export function Companies() {
  const { data, error, refetch } = useCompanies();
  const { values: f, set, clear, active } = useFilters('status', 'letter', 'accounts'), [search, setSearch] = useState('');
  // The counts on the views follow the other filters.
  const found = useMemo(() => data?.filter((c) => (!f.letter || (f.letter === 'added') === !!c.letterAt) && (!f.accounts || (f.accounts === 'on') === c.ledger) && matches(search, c.name, c.contactName, c.email, c.phone, c.country, c.licenceNo)), [data, search, f.letter, f.accounts]);
  const shown = useMemo(() => found?.filter((c) => !f.status || companyStatus(c) === f.status), [found, f.status]);
  return (
    <>
      <PageHead title="Companies" sub="Visa companies that use Genie"><InviteDialog trigger={<Button><Plus />New invite code</Button>} /></PageHead>
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(shown || !error) && <DataTable columns={columns} data={shown} right={['users', 'readsThisMonth', 'failedThisMonth']} empty={data?.length ? 'No company matches these filters.' : 'No companies yet. Create an invite code to add the first one.'} bar={
          <FilterBar views={{ label: 'Status', value: f.status, onChange: (status) => set({ status }), options: [['', 'All', found?.length], ...STATUSES.map((s) => [s, s, found?.filter((c) => companyStatus(c) === s).length] as const)] }}
            search={{ label: 'Search companies', placeholder: 'Name, contact, email or phone', value: search, onChange: setSearch }}
            used={Number(!!f.letter) + Number(!!f.accounts)} onClear={active || search ? () => { clear(); setSearch(''); } : undefined} count={shown && plural(shown.length, 'company', 'companies')}>
            <Facet label="Sponsor letter" value={f.letter} onChange={(letter) => set({ letter })} options={[['', 'Any'], ['added', 'Added'], ['missing', 'Missing']]} />
            <Facet label="Agency accounts" value={f.accounts} onChange={(accounts) => set({ accounts })} options={[['', 'Any'], ['on', 'On'], ['off', 'Off']]} />
          </FilterBar>} />}
      </PageBody>
    </>
  );
}
