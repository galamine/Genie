import { KeyRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Chip, Confirm, ErrorNote, PageHead, Pick, SearchBox } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { ResetDialog } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { api, type Person, useChange, useCompanies, usePeople } from '@/lib/api';
import { ago, date, matches, num, time } from '@/lib/format';

interface PersonRow extends Person { company: string | null }
const ROLES = [['operator', 'Operator'], ['org_admin', 'Company admin']] as const;
const patch = (id: string, set: { role?: string; active?: boolean }) => () => api('/api/admin/users', 'PATCH', { id, ...set });

function RolePick({ person: p }: { person: Person }) {
  const { run } = useChange();
  if (p.role === 'genie_admin') return <Chip tone="info">Genie admin</Chip>;
  return <Pick label={`Role of ${p.email}`} className="data-[size=default]:h-8" value={p.role} options={[...ROLES]} onChange={(role) => run(patch(p.id, { role }), `Role of ${p.email} changed`)} />;
}

function Access({ person: p }: { person: Person }) {
  const { run, busy } = useChange();
  if (p.role === 'genie_admin') return <Chip tone="ok">On</Chip>;
  return (
    <span className="flex items-center gap-2">
      <Chip tone={p.active ? 'ok' : 'off'}>{p.active ? 'On' : 'Off'}</Chip>
      {p.active
        ? <Confirm trigger={<Button size="sm" variant="outline" disabled={busy}>Turn off</Button>} title={`Turn off ${p.email}?`} text="They are signed out straight away and cannot sign in again until you turn them back on."
            action="Turn off" onConfirm={() => run(patch(p.id, { active: false }), `${p.email} is off`)} />
        : <Button size="sm" disabled={busy} onClick={() => run(patch(p.id, { active: true }), `${p.email} is on`)}>Turn on</Button>}
      {p.active && <ResetDialog who={p.email} make={() => api('/api/admin/users', 'POST', { id: p.id })} trigger={<Button size="icon-sm" variant="ghost" title="Reset password" aria-label={`Reset the password of ${p.email}`}><KeyRound /></Button>} />}
    </span>
  );
}

const col = columnsFor<PersonRow>();
const columns: Columns<PersonRow> = [
  col.accessor((p) => p.name || p.email, { id: 'name', header: 'Person', cell: ({ row: { original: p } }) => <div className="max-w-48" title={`Joined ${date(p.createdAt)}`}><div className="truncate font-semibold">{p.name || '–'}</div><div className="truncate text-xs text-muted-foreground">{p.email}</div></div> }),
  col.accessor((p) => p.company ?? '', { id: 'company', header: 'Company', cell: ({ row: { original: p } }) => (p.orgId ? <Link className="block max-w-36 truncate hover:underline" to={`/companies/${p.orgId}`}>{p.company}</Link> : '–') }),
  col.accessor('readsThisMonth', { header: () => <span title="Reads this month">Reads</span>, cell: (c) => num(c.getValue()) }),
  col.accessor((p) => time(p.lastRead), { id: 'last', header: 'Last read', cell: ({ row }) => ago(row.original.lastRead) }),
  col.accessor('role', { header: 'Role', cell: ({ row }) => <RolePick person={row.original} /> }),
  col.accessor((p) => Number(p.active), { id: 'access', header: 'Access', cell: ({ row }) => <Access person={row.original} /> }),
];
/** For a company's own page. */
export const teamColumns = columns.filter((c) => c.id !== 'company');

export function usePersonRows() {
  const people = usePeople(), companies = useCompanies();
  const rows = useMemo(() => {
    if (!people.data || !companies.data) return undefined;
    const names = new Map(companies.data.map((c) => [c.id, c.name]));
    return people.data.map((p): PersonRow => ({ ...p, company: (p.orgId && names.get(p.orgId)) || null }));
  }, [people.data, companies.data]);
  return { rows, error: people.error ?? companies.error, refetch: () => { void people.refetch(); void companies.refetch(); } };
}

export function People() {
  const { rows, error, refetch } = usePersonRows();
  const [search, setSearch] = useState(''), [role, setRole] = useState(''), [access, setAccess] = useState('');
  const shown = useMemo(() => rows?.filter((p) => (!role || p.role === role) && (!access || p.active === (access === 'on')) && matches(search, p.name, p.email, p.company)), [rows, search, role, access]);
  return (
    <>
      <PageHead title="People" sub={rows && `${num(rows.length)} in total`} />
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchBox placeholder="Name, email or company" aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Pick label="Role" value={role} onChange={setRole} options={[['', 'All roles'], ...ROLES, ['genie_admin', 'Genie admin']]} />
        <Pick label="Access" value={access} onChange={setAccess} options={[['', 'On and off'], ['on', 'On'], ['off', 'Off']]} />
      </div>
      {(shown || !error) && <DataTable columns={columns} data={shown} empty="Nobody matches these filters." />}
    </>
  );
}
