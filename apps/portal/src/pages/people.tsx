import { KeyRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Chip, Confirm, ErrorNote, PageBody, PageHead, Pick } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { ResetDialog } from '@/components/dialogs';
import { Facet, FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { api, type Person, useChange, useCompanies, usePeople } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { ago, date, matches, num, plural, time } from '@/lib/format';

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
const teamColumns = columns.filter((c) => c.id !== 'company');

export function usePersonRows() {
  const people = usePeople(), companies = useCompanies();
  const rows = useMemo(() => {
    if (!people.data || !companies.data) return undefined;
    const names = new Map(companies.data.map((c) => [c.id, c.name]));
    return people.data.map((p): PersonRow => ({ ...p, company: (p.orgId && names.get(p.orgId)) || null }));
  }, [people.data, companies.data]);
  return { rows, error: people.error ?? companies.error, refetch: () => { void people.refetch(); void companies.refetch(); } };
}

/** People with their filters: of everyone, or on a company's page. */
export function PeopleTable({ rows, company = false }: { rows: PersonRow[] | undefined; company?: boolean }) {
  const { values: f, set, clear, active } = useFilters('role', 'access', 'org'), [search, setSearch] = useState('');
  const companies = useMemo(() => [...new Map(rows?.flatMap((p) => (p.orgId && p.company ? [[p.orgId, p.company] as const] : []))).entries()].sort((a, b) => a[1].localeCompare(b[1])), [rows]);
  const found = useMemo(() => rows?.filter((p) => (!f.access || p.active === (f.access === 'on')) && (company || !f.org || p.orgId === f.org) && matches(search, p.name, p.email, p.company)), [rows, search, f.access, f.org, company]);
  const shown = useMemo(() => found?.filter((p) => !f.role || p.role === f.role), [found, f.role]);
  const count = (role: string) => found?.filter((p) => p.role === role).length;
  return (
    <DataTable columns={company ? teamColumns : columns} data={shown} right={['readsThisMonth']} empty={rows?.length ? 'Nobody matches these filters.' : 'Nobody has signed up yet.'} bar={
      <FilterBar views={{ label: 'Role', value: f.role, onChange: (role) => set({ role }), options: [['', 'Everyone', found?.length], ['operator', 'Operators', count('operator')], ['org_admin', 'Company admins', count('org_admin')], ...(company ? [] : [['genie_admin', 'Genie admins', count('genie_admin')] as const])] }}
        search={{ label: 'Search people', placeholder: company ? 'Name or email' : 'Name, email or company', value: search, onChange: setSearch }}
        used={Number(!!f.access) + Number(!!f.org)} onClear={active || search ? () => { clear(); setSearch(''); } : undefined} count={shown && plural(shown.length, 'person', 'people')}>
        {!company && <Facet label="Company" value={f.org} onChange={(org) => set({ org })} options={[['', 'All'], ...companies]} />}
        <Facet label="Access" value={f.access} onChange={(access) => set({ access })} options={[['', 'Any'], ['on', 'On'], ['off', 'Off']]} />
      </FilterBar>} />
  );
}

export function People() {
  const { rows, error, refetch } = usePersonRows();
  return (
    <>
      <PageHead title="People" sub="Everyone with a Genie login" />
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(rows || !error) && <PeopleTable rows={rows} />}
      </PageBody>
    </>
  );
}
