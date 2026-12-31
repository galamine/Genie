import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Chip, Confirm, ErrorNote, inviteStatus, PageBody, PageHead } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { InviteDialog } from '@/components/dialogs';
import { Facet, FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { api, type Invite, useChange, useInvites } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { date, matches, plural, time } from '@/lib/format';

function Cancel({ invite: i }: { invite: Invite }) {
  const { run, busy } = useChange();
  if (inviteStatus(i) !== 'Active') return null;
  return <Confirm trigger={<Button size="sm" variant="outline" disabled={busy}>Cancel code</Button>} title={`Cancel the code ending in ${i.hint}?`} text="Nobody else can sign up with it. People who already did keep their accounts."
    action="Cancel code" onConfirm={() => run(() => api('/api/admin/invites', 'PATCH', { id: i.id }), 'Code cancelled')} />;
}

const col = columnsFor<Invite>();
const columns: Columns<Invite> = [
  col.accessor('hint', { header: 'Ends in', cell: (c) => <code>{c.getValue()}</code> }),
  col.accessor((i) => i.company ?? '', { id: 'company', header: 'Company', cell: ({ row: { original: i } }) => (i.orgId ? <Link className="block max-w-60 truncate hover:underline" to={`/companies/${i.orgId}`}>{i.company}</Link> : 'New company') }),
  col.accessor('uses', { header: 'Used', cell: ({ row: { original: i } }) => `${i.uses} of ${i.maxUses}` }),
  col.accessor((i) => time(i.createdAt), { id: 'created', header: 'Created', cell: ({ row }) => date(row.original.createdAt) }),
  col.accessor((i) => time(i.expiresAt), { id: 'expires', header: 'Works until', cell: ({ row }) => date(row.original.expiresAt) }),
  col.accessor(inviteStatus, { id: 'status', header: 'Status', cell: ({ row }) => { const s = inviteStatus(row.original); return <Chip tone={s === 'Active' ? 'ok' : 'off'}>{s}</Chip>; } }),
  col.display({ id: 'actions', header: () => <span className="sr-only">Actions</span>, cell: ({ row }) => <Cancel invite={row.original} /> }),
];
const companyInviteColumns = columns.filter((c) => c.id !== 'company');

const STATUSES = ['Active', 'Used up', 'Expired', 'Cancelled'] as const;

/** Codes with their filters: all of them, or on a company's page. */
export function InvitesTable({ rows, company = false }: { rows: Invite[] | undefined; company?: boolean }) {
  const { values: f, set, clear, active } = useFilters('status', 'for'), [search, setSearch] = useState('');
  const found = useMemo(() => rows?.filter((i) => (company || !f.for || (f.for === 'new') === !i.orgId) && matches(search, i.hint, i.company)), [rows, search, f.for, company]);
  const shown = useMemo(() => found?.filter((i) => !f.status || inviteStatus(i) === f.status), [found, f.status]);
  return (
    <DataTable columns={company ? companyInviteColumns : columns} data={shown} empty={rows?.length ? 'No code matches these filters.' : company ? 'No codes for this company.' : 'No codes yet.'} bar={
      <FilterBar views={{ label: 'Status', value: f.status, onChange: (status) => set({ status }), options: [['', 'All', found?.length], ...STATUSES.map((s) => [s, s, found?.filter((i) => inviteStatus(i) === s).length] as const)] }}
        search={{ label: 'Search codes', placeholder: company ? 'Last 4 characters' : 'Last 4 characters or company', value: search, onChange: setSearch }}
        used={Number(!!f.for)} onClear={active || search ? () => { clear(); setSearch(''); } : undefined} count={shown && plural(shown.length, 'code')}>
        {!company && <Facet label="For" value={f.for} onChange={(v) => set({ for: v })} options={[['', 'Everyone'], ['new', 'New companies'], ['existing', 'Existing companies']]} />}
      </FilterBar>} />
  );
}

export function Invites() {
  const { data, error, refetch } = useInvites();
  return (
    <>
      <PageHead title="Invite codes" sub="The 200 newest codes. Each works for 7 days."><InviteDialog trigger={<Button><Plus />New invite code</Button>} /></PageHead>
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(data || !error) && <InvitesTable rows={data} />}
      </PageBody>
    </>
  );
}
