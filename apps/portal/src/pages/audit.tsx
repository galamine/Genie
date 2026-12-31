import { Link } from 'react-router';
import { ErrorNote, PageBody, PageHead } from '@/components/bits';
import { FilterBar } from '@/components/filters';
import { useFilters } from '@/lib/filters';
import { useRows } from '@/lib/rows';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { type Change, useLog } from '@/lib/api';
import { dateTime, num, plural } from '@/lib/format';

const ROLE: Record<string, string> = { operator: 'Operator', org_admin: 'Company admin' };
const LETTER: Record<string, string> = { added: 'Added', replaced: 'Replaced', moved: 'Values moved', removed: 'Removed' };
const limit = (v: unknown) => (typeof v === 'number' ? num(v) : 'No limit');
const onOff = (v: unknown) => (v ? 'On' : 'Off');
const role = (v: unknown) => ROLE[String(v)] ?? String(v);
function describe(c: Change): [what: string, change: string] {
  switch (c.action) {
    case 'company.limit': return ['Monthly limit', `${limit(c.before)} → ${limit(c.after)}`];
    case 'company.active': return ['Company access', `${onOff(c.before)} → ${onOff(c.after)}`];
    case 'company.ledger': return ['Agency accounts', `${onOff(c.before)} → ${onOff(c.after)}`];
    case 'company.letter': return ['Sponsor letter', LETTER[String(c.after)] ?? String(c.after)];
    case 'user.role': return ['Role', `${role(c.before)} → ${role(c.after)}`];
    case 'user.active': return ['Person access', `${onOff(c.before)} → ${onOff(c.after)}`];
    case 'user.reset': return ['Password reset code', 'Created'];
    case 'invite.create': return ['Invite code created', `For ${plural((c.after as { maxUses: number }).maxUses, 'person', 'people')}`];
    case 'invite.cancel': { const b = c.before as { uses: number; maxUses: number }; return ['Invite code cancelled', `${b.uses} of ${b.maxUses} used`]; }
  }
}

const col = columnsFor<Change>();
const columns: Columns<Change> = [
  col.accessor('createdAt', { header: 'When', cell: (c) => dateTime(c.getValue()) }),
  col.accessor('actorEmail', { header: 'Who', cell: ({ row: { original: c } }) => <span title={c.actorEmail}>{c.actor || c.actorEmail}</span> }),
  col.display({ id: 'what', header: 'What', cell: ({ row }) => <span className="font-semibold">{describe(row.original)[0]}</span> }),
  col.accessor('subject', { header: 'Of', cell: ({ row: { original: c } }) => <span className="block max-w-40 truncate">{c.action.startsWith('invite') ? <>Ends in <code>{c.subject}</code></> : c.subject}</span> }),
  col.display({ id: 'change', header: 'Change', cell: ({ row }) => describe(row.original)[1] }),
  col.accessor('company', { header: 'Company', cell: ({ row: { original: c } }) => (c.orgId ? <Link className="block max-w-32 truncate hover:underline" to={`/companies/${c.orgId}`}>{c.company}</Link> : 'New company') }),
];

export function Audit() {
  const { values: { about }, set, page, setPage } = useFilters('about');
  const { data, error, refetch, isPlaceholderData: stale } = useLog<Change>('changes', { page, size: useRows(), about });
  return (
    <>
      <PageHead title="Audit log" sub="What Genie admins changed in this portal, and what company admins changed about their staff." />
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(data || !error) && <DataTable columns={columns} data={data?.rows} empty="No changes yet." server={{ page, total: data?.total ?? 0, onPage: setPage, stale }} bar={
          <FilterBar views={{ label: 'About', value: about, onChange: (v) => set({ about: v }), options: [['', 'All changes'], ['company', 'Companies'], ['user', 'People'], ['invite', 'Invite codes']] }} count={data && plural(data.total, 'change')} />} />}
      </PageBody>
    </>
  );
}
