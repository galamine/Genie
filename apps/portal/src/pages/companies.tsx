import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Chip, CompanyChip, companyStatus, ErrorNote, PageHead, Pick, SearchBox } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { InviteDialog } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { type Company, useCompanies } from '@/lib/api';
import { ago, date, matches, num, time } from '@/lib/format';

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

export function Companies() {
  const { data, error, refetch } = useCompanies();
  const [search, setSearch] = useState(''), [status, setStatus] = useState('');
  const shown = useMemo(() => data?.filter((c) => (!status || companyStatus(c) === status) && matches(search, c.name, c.contactName, c.email, c.phone, c.country, c.licenceNo)), [data, search, status]);
  return (
    <>
      <PageHead title="Companies"><InviteDialog trigger={<Button><Plus />New invite code</Button>} /></PageHead>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchBox placeholder="Name, contact, email or phone" aria-label="Search companies" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Pick label="Status" value={status} onChange={setStatus} options={[['', 'All statuses'], ['Active', 'Active'], ['Near limit', 'Near limit'], ['Limit reached', 'Limit reached'], ['Off', 'Off']]} />
      </div>
      {(shown || !error) && <DataTable columns={columns} data={shown} empty={data?.length ? 'No company matches these filters.' : 'No companies yet. Create an invite code to add the first one.'} />}
    </>
  );
}
