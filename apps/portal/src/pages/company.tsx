import { Plus } from 'lucide-react';
import { type FormEvent, useMemo } from 'react';
import { useParams } from 'react-router';
import { Chip, CompanyChip, Confirm, Details, ErrorNote, PageBody, PageHead, PeriodSwitch } from '@/components/bits';
import { InviteDialog } from '@/components/dialogs';
import { LetterCard } from '@/components/letter';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Reasons, Tiles, UsageChart } from '@/components/usage';
import { api, type Company, useChange, useCompanies, useInvites, useStats } from '@/lib/api';
import { useTab } from '@/lib/filters';
import { date, num, plural } from '@/lib/format';
import { ReadsTable } from '@/pages/activity';
import { usePeriod } from '@/pages/dashboard';
import { InvitesTable } from '@/pages/invites';
import { PeopleTable, usePersonRows } from '@/pages/people';

const patch = (id: string, set: { active?: boolean; ledger?: boolean; monthlyCap?: number | null }) => () => api('/api/admin/companies', 'PATCH', { id, ...set });

function Used({ company: c }: { company: Company }) {
  const share = c.monthlyCap === null ? 0 : Math.min(1, c.readsThisMonth / c.monthlyCap || Number(!c.monthlyCap));
  return (
    <>
      <div><b className="text-2xl font-semibold tracking-tight">{num(c.readsThisMonth)}</b> <span className="text-muted-foreground">{c.monthlyCap === null ? 'reads this month, no limit' : `of ${num(c.monthlyCap)} reads this month`}</span></div>
      {c.monthlyCap !== null && <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-2" style={{ width: `${share * 100}%`, background: share >= 1 ? 'var(--bad)' : share >= 0.8 ? 'var(--warn)' : 'var(--violet)' }} /></div>}
      <p className="text-xs text-muted-foreground">{plural(c.failedThisMonth, 'failed read')} this month, not counted. The count starts again on the 1st (UTC).</p>
    </>
  );
}

function Limit({ company: c }: { company: Company }) {
  const { run, busy } = useChange();
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cap = String(new FormData(e.currentTarget).get('cap'));
    void run(patch(c.id, { monthlyCap: cap === '' ? null : Number(cap) }), 'Monthly limit saved');
  };
  return (
    <Card>
      <CardHeader><CardTitle>Monthly limit</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <Used company={c} />
        {/* A new key puts the saved value back in the box after a change. */}
        <form className="flex gap-2" onSubmit={save} key={String(c.monthlyCap)}>
          <Input name="cap" type="number" min={0} max={1_000_000} placeholder="No limit" defaultValue={c.monthlyCap ?? ''} aria-label="Monthly read limit" className="max-w-40" />
          <Button variant="outline" disabled={busy}>Save limit</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Profile({ company: c }: { company: Company }) {
  const rows = [['Country', c.country], ['Contact', c.contactName], ['Phone', c.phone], ['Email', c.email], ['Licence / CR', c.licenceNo], ['Joined', date(c.createdAt)]] as const;
  return (
    <Card>
      <CardHeader><CardTitle>Company details</CardTitle></CardHeader>
      <CardContent><Details rows={rows} /></CardContent>
    </Card>
  );
}

function Accounts({ company: c }: { company: Company }) {
  const { run, busy } = useChange();
  return (
    <Card>
      <CardHeader><CardTitle>Agency accounts</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <p className="min-w-0 flex-1 basis-80 text-muted-foreground">{c.ledger
          ? 'On. Genie keeps the name, passport number and nationality of each passenger this company reads. Its people sign in to this portal to see them. You cannot.'
          : 'Off. When it is on, Genie keeps the name, passport number and nationality of each passenger this company reads, so it can bill its travel agencies.'}</p>
        {c.ledger
          ? <Confirm trigger={<Button variant="outline" disabled={busy}>Turn off accounts</Button>} title="Turn off agency accounts?" text="The company can no longer open its accounts, and new passports are not logged. Nothing is deleted: turning it on again brings the accounts back." action="Turn off" onConfirm={() => run(patch(c.id, { ledger: false }), 'Agency accounts are off')} />
          : <Confirm trigger={<Button variant="outline" disabled={busy}>Turn on accounts</Button>} title={`Turn on agency accounts for ${c.name}?`} text="Only do this after the company has agreed that Genie keeps these three passenger details." action="Turn on" safe onConfirm={() => run(patch(c.id, { ledger: true }), 'Agency accounts are on')} />}
      </CardContent>
    </Card>
  );
}

function Access({ company: c, ours }: { company: Company; ours: boolean }) {
  const { run, busy } = useChange();
  return (
    <Card>
      <CardHeader><CardTitle>Company access</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <p className="min-w-0 flex-1 basis-80 text-muted-foreground">{ours ? 'This company has Genie admins, so it cannot be turned off.' : c.active ? 'On. Its people can sign in and read passports.' : 'Off. Nobody in this company can sign in.'}</p>
        {!ours && (c.active
          ? <Confirm trigger={<Button variant="outline" className="text-bad" disabled={busy}>Turn off company</Button>} title={`Turn off ${c.name}?`} text="Everyone in this company is locked out straight away. You can turn it back on at any time." action="Turn off" onConfirm={() => run(patch(c.id, { active: false }), 'Company is off')} />
          : <Button disabled={busy} onClick={() => run(patch(c.id, { active: true }), 'Company is on')}>Turn on company</Button>)}
      </CardContent>
    </Card>
  );
}

function Overview({ company: c }: { company: Company }) {
  const [days, setDays] = usePeriod(), stats = useStats(days, c.id);
  return (
    <>
      {stats.error && <ErrorNote retry={stats.refetch}>{stats.error.message}</ErrorNote>}
      <div className="flex items-center justify-between"><h2 className="text-base font-semibold">Usage</h2><PeriodSwitch value={days} onChange={setDays} /></div>
      <Tiles stats={stats.data} scope="people" />
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:col-span-2"><UsageChart series={stats.data?.series} /><Reasons stats={stats.data} org={c.id} /></div>
        <div className="grid gap-5">
          <Card><CardHeader><CardTitle>This month</CardTitle></CardHeader><CardContent className="grid gap-3"><Used company={c} /></CardContent></Card>
          <Profile company={c} />
        </div>
      </div>
    </>
  );
}

const TABS = ['overview', 'people', 'invites', 'activity', 'letter', 'settings'] as const;
export function CompanyPage() {
  const id = useParams().id!, tab = useTab(TABS);
  const companies = useCompanies(), people = usePersonRows(), invites = useInvites();
  const company = companies.data?.find((c) => c.id === id);
  const team = useMemo(() => people.rows?.filter((p) => p.orgId === id), [people.rows, id]);
  const codes = useMemo(() => invites.data?.filter((i) => i.orgId === id), [invites.data, id]);
  const back = { to: '/companies', text: 'All companies' };

  if (companies.error && !company) return <><PageHead title="Company" back={back} /><PageBody><ErrorNote retry={companies.refetch}>{companies.error.message}</ErrorNote></PageBody></>;
  if (!companies.data) return <div className="p-6"><Skeleton className="h-80 w-full rounded-2xl" /></div>;
  if (!company) return <><PageHead title="Company" back={back} /><PageBody><p>This company does not exist.</p></PageBody></>;
  const ours = team?.some((p) => p.role === 'genie_admin') ?? true; // turning it off would lock Genie admins out
  const error = people.error ?? invites.error;
  return (
    <>
      <PageHead title={company.name} back={back} tab={tab} sub={<span className="flex flex-wrap gap-1.5"><CompanyChip company={company} />{company.ledger && <Chip tone="info">Agency accounts</Chip>}</span>} tabs={[
        { value: 'overview', text: 'Overview' }, { value: 'people', text: 'People', count: team?.length }, { value: 'invites', text: 'Invite codes', count: codes?.length },
        { value: 'activity', text: 'Activity' }, { value: 'letter', text: 'Sponsor letter', warn: !company.letterAt }, { value: 'settings', text: 'Settings' },
      ]}>
        {company.active && <InviteDialog orgId={id} trigger={<Button><Plus />Invite people</Button>} />}
      </PageHead>
      {/* A new key: another tab starts with empty search boxes. */}
      <PageBody key={tab}>
        {error && <ErrorNote retry={() => { people.refetch(); void invites.refetch(); }}>{error.message}</ErrorNote>}
        {tab === 'overview' && <Overview company={company} />}
        {tab === 'people' && <PeopleTable company rows={team} />}
        {tab === 'invites' && <InvitesTable company rows={codes} />}
        {tab === 'activity' && <ReadsTable org={id} />}
        {tab === 'letter' && <LetterCard company={company} />}
        {tab === 'settings' && <><Limit company={company} /><Accounts company={company} /><Access company={company} ours={ours} /></>}
      </PageBody>
    </>
  );
}
