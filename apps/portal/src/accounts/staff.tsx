import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Chip, Confirm, ErrorNote, PageBody, PageHead } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { CodeShown, ResetDialog, useSubmit } from '@/components/dialogs';
import { Facet, FilterBar } from '@/components/filters';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, type Invite, type Person, useChange } from '@/lib/api';
import { useFilters, useTab } from '@/lib/filters';
import { ago, date, matches, plural, time } from '@/lib/format';

/** The API is apps/api/lib/staff.ts. */
type Member = Pick<Person, 'id' | 'name' | 'email' | 'role' | 'active' | 'createdAt' | 'lastRead'>;
type OpenInvite = Pick<Invite, 'id' | 'hint' | 'uses' | 'maxUses' | 'expiresAt'>;
const useStaff = () => useQuery({ queryKey: ['staff'], queryFn: () => api<{ people: Member[]; invites: OpenInvite[] }>('/api/company?staff=1') });
const send = <T = unknown,>(body: { do: string } & Record<string, unknown>) => api<T>('/api/company?staff=1', 'POST', body);

function InviteForm({ trigger }: { trigger: ReactNode }) {
  const client = useQueryClient(), [made, setMade] = useState<{ code: string; expiresAt: string; uses: number }>();
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    const uses = Number(form.get('uses'));
    setMade({ ...(await send<{ code: string; expiresAt: string }>({ do: 'invite', maxUses: uses })), uses });
    void client.invalidateQueries();
  });
  return (
    <Dialog onOpenChange={(open) => open && setMade(undefined)}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        {made ? <CodeShown title="Invite code" code={made.code} text={`Shown only once. Works until ${date(made.expiresAt)}, for ${plural(made.uses, 'person', 'people')}. In the Genie extension they choose "Have an invite code? Sign up".`} /> : (
          <form className="grid gap-4" onSubmit={onSubmit}>
            <DialogHeader><DialogTitle>Invite operators</DialogTitle><DialogDescription>Everyone who signs up with this code joins your company as an operator.</DialogDescription></DialogHeader>
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="grid gap-2"><Label htmlFor="uses">How many people can use it</Label><Input id="uses" name="uses" type="number" min={1} max={20} defaultValue={1} required /></div>
            <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose><Button disabled={busy}>Create code</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Tools({ person: p }: { person: Member }) {
  const { run, busy } = useChange();
  if (p.role !== 'operator') return null;
  const turn = (active: boolean) => () => run(() => send({ do: 'setActive', id: p.id, active }), `${p.email} is ${active ? 'on' : 'off'}`);
  return (
    <span className="flex justify-end gap-2">
      {p.active ? (
        <>
          <ResetDialog who={p.email} make={() => send<{ code: string }>({ do: 'resetCode', id: p.id })} trigger={<Button size="sm" variant="ghost">Reset password</Button>} />
          <Confirm trigger={<Button size="sm" variant="outline" disabled={busy}>Turn off</Button>} title={`Turn off ${p.email}?`} text="They are signed out straight away and cannot sign in until you turn them back on. What they added stays." action="Turn off" onConfirm={turn(false)} />
        </>
      ) : <Button size="sm" disabled={busy} onClick={turn(true)}>Turn on</Button>}
    </span>
  );
}
function CancelCode({ invite: i }: { invite: OpenInvite }) {
  const { run, busy } = useChange();
  return <Confirm trigger={<Button size="sm" variant="outline" disabled={busy}>Cancel code</Button>} title={`Cancel the code ending in ${i.hint}?`} text="Nobody else can sign up with it. People who already did keep their accounts." action="Cancel code" onConfirm={() => run(() => send({ do: 'cancelInvite', id: i.id }), 'Code cancelled')} />;
}

const col = columnsFor<Member>();
const columns: Columns<Member> = [
  col.accessor((p) => p.name || p.email, { id: 'name', header: 'Person', cell: ({ row: { original: p } }) => <div className="max-w-56" title={`Joined ${date(p.createdAt)}`}><div className="truncate font-semibold">{p.name || '–'}</div><div className="truncate text-xs text-muted-foreground">{p.email}</div></div> }),
  col.accessor('role', { header: 'Role', cell: (c) => (c.getValue() === 'org_admin' ? 'Company admin' : 'Operator') }),
  col.accessor((p) => time(p.lastRead), { id: 'last', header: 'Last read', cell: ({ row }) => ago(row.original.lastRead) }),
  col.accessor((p) => Number(p.active), { id: 'access', header: 'Access', cell: ({ row }) => <Chip tone={row.original.active ? 'ok' : 'off'}>{row.original.active ? 'On' : 'Off'}</Chip> }),
  col.display({ id: 'tools', header: () => <span className="sr-only">Change</span>, cell: ({ row }) => <Tools person={row.original} /> }),
];
const codeCol = columnsFor<OpenInvite>();
const codeColumns: Columns<OpenInvite> = [
  codeCol.accessor('hint', { header: 'Ends in', cell: (c) => <code>{c.getValue()}</code> }),
  codeCol.accessor('uses', { header: 'Used', cell: ({ row: { original: i } }) => `${i.uses} of ${i.maxUses}` }),
  codeCol.accessor((i) => time(i.expiresAt), { id: 'expires', header: 'Works until', cell: ({ row }) => date(row.original.expiresAt) }),
  codeCol.display({ id: 'cancel', header: () => <span className="sr-only">Change</span>, cell: ({ row }) => <CancelCode invite={row.original} /> }),
];

const TABS = ['people', 'codes'] as const;
export function Staff() {
  const { data, error, refetch } = useStaff(), tab = useTab(TABS);
  const { values: f, set, clear, active } = useFilters('role', 'access'), [search, setSearch] = useState('');
  const found = data?.people.filter((p) => (!f.access || p.active === (f.access === 'on')) && matches(search, p.name, p.email));
  const shown = found?.filter((p) => !f.role || p.role === f.role);
  const count = (role: string) => found?.filter((p) => p.role === role).length;
  return (
    <>
      <PageHead title="Staff" sub="Who works in Genie for your company. Galamane decides who is a company admin." tab={tab} tabs={[{ value: 'people', text: 'People', count: data?.people.length }, { value: 'codes', text: 'Open invite codes', count: data?.invites.length }]}>
        <InviteForm trigger={<Button><Plus />Invite operators</Button>} />
      </PageHead>
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(data || !error) && (tab === 'codes'
          ? <DataTable columns={codeColumns} data={data?.invites} empty="No open codes. Invite an operator to make one." />
          : <DataTable columns={columns} data={shown} empty={data?.people.length ? 'Nobody matches these filters.' : 'Nobody has signed up yet.'} bar={
            <FilterBar views={{ label: 'Role', value: f.role, onChange: (role) => set({ role }), options: [['', 'Everyone', found?.length], ['operator', 'Operators', count('operator')], ['org_admin', 'Company admins', count('org_admin')]] }}
              search={{ label: 'Search staff', placeholder: 'Name or email', value: search, onChange: setSearch }}
              used={Number(!!f.access)} onClear={active || search ? () => { clear(); setSearch(''); } : undefined} count={shown && plural(shown.length, 'person', 'people')}>
              <Facet label="Access" value={f.access} onChange={(access) => set({ access })} options={[['', 'Any'], ['on', 'On'], ['off', 'Off']]} />
            </FilterBar>} />)}
      </PageBody>
    </>
  );
}
