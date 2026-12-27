import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Chip, Confirm, ErrorNote, inviteStatus, PageHead, Pick } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { InviteDialog } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { api, type Invite, useChange, useInvites } from '@/lib/api';
import { date, time } from '@/lib/format';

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
/** For a company's own page. */
export const companyInviteColumns = columns.filter((c) => c.id !== 'company');

export function Invites() {
  const { data, error, refetch } = useInvites();
  const [status, setStatus] = useState('');
  const shown = useMemo(() => data?.filter((i) => !status || inviteStatus(i) === status), [data, status]);
  return (
    <>
      <PageHead title="Invite codes" sub="The 200 newest codes. Each works for 7 days."><InviteDialog trigger={<Button><Plus />New invite code</Button>} /></PageHead>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-3"><Pick label="Status" value={status} onChange={setStatus} options={[['', 'All statuses'], ['Active', 'Active'], ['Used up', 'Used up'], ['Expired', 'Expired'], ['Cancelled', 'Cancelled']]} /></div>
      {(shown || !error) && <DataTable columns={columns} data={shown} empty={data?.length ? 'No code has this status.' : 'No codes yet.'} />}
    </>
  );
}
