import { ArrowLeft, Plus } from 'lucide-react';
import { type FormEvent, useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { CompanyChip, Confirm, ErrorNote, PageHead, PeriodSwitch } from '@/components/bits';
import { DataTable } from '@/components/data-table';
import { InviteDialog } from '@/components/dialogs';
import { LetterCard } from '@/components/letter';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Reasons, Tiles, UsageChart } from '@/components/usage';
import { api, type Company, useChange, useCompanies, useInvites, useStats } from '@/lib/api';
import { date, num, plural } from '@/lib/format';
import { usePeriod } from '@/pages/dashboard';
import { companyInviteColumns } from '@/pages/invites';
import { teamColumns, usePersonRows } from '@/pages/people';

const patch = (id: string, set: { active?: boolean; ledger?: boolean; monthlyCap?: number | null }) => () => api('/api/admin/companies', 'PATCH', { id, ...set });

function Limit({ company: c }: { company: Company }) {
  const { run, busy } = useChange();
  const share = c.monthlyCap === null ? 0 : Math.min(1, c.readsThisMonth / c.monthlyCap || Number(!c.monthlyCap));
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cap = String(new FormData(e.currentTarget).get('cap'));
    void run(patch(c.id, { monthlyCap: cap === '' ? null : Number(cap) }), 'Monthly limit saved');
  };
  return (
    <Card>
      <CardHeader><CardTitle>Monthly limit</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <div><b className="text-2xl font-semibold tracking-tight">{num(c.readsThisMonth)}</b> <span className="text-muted-foreground">{c.monthlyCap === null ? 'reads this month, no limit' : `of ${num(c.monthlyCap)} reads this month`}</span></div>
        {c.monthlyCap !== null && <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-2" style={{ width: `${share * 100}%`, background: share >= 1 ? 'var(--bad)' : share >= 0.8 ? 'var(--warn)' : 'var(--violet)' }} /></div>}
        <p className="text-xs text-muted-foreground">{plural(c.failedThisMonth, 'failed read')} this month, not counted. The count starts again on the 1st (UTC).</p>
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
      <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
      <CardContent><dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v || '–'}</dd></div>)}</dl></CardContent>
    </Card>
  );
}

function Accounts({ company: c }: { company: Company }) {
  const { run, busy } = useChange();
  return (
    <Card className="mb-4">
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

export function CompanyPage() {
  const id = useParams().id!;
  const companies = useCompanies(), people = usePersonRows(), invites = useInvites();
  const [days, setDays] = usePeriod();
  const company = companies.data?.find((c) => c.id === id);
  const stats = useStats(days, id);
  const team = useMemo(() => people.rows?.filter((p) => p.orgId === id), [people.rows, id]);
  const codes = useMemo(() => invites.data?.filter((i) => i.orgId === id), [invites.data, id]);
  const { run, busy } = useChange();
  const back = <Link to="/companies" className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" aria-hidden />Companies</Link>;

  if (companies.error && !company) return <>{back}<ErrorNote retry={companies.refetch}>{companies.error.message}</ErrorNote></>;
  if (!companies.data) return <Skeleton className="h-80 w-full rounded-2xl" />;
  if (!company) return <>{back}<p>This company does not exist.</p></>;
  const ours = team?.some((p) => p.role === 'genie_admin') ?? true; // turning it off would lock Genie admins out
  const error = stats.error ?? people.error ?? invites.error;
  return (
    <>
      <PageHead title={company.name} back={back} sub={<CompanyChip company={company} />}>
        <Button asChild variant="outline"><Link to={`/activity?org=${id}`}>See activity</Link></Button>
        {company.active && <InviteDialog orgId={id} trigger={<Button variant="outline"><Plus />Invite people</Button>} />}
        {!ours && (company.active
          ? <Confirm trigger={<Button variant="outline" className="text-bad" disabled={busy}>Turn off company</Button>} title={`Turn off ${company.name}?`} text="Everyone in this company is locked out straight away. You can turn it back on at any time." action="Turn off" onConfirm={() => run(patch(id, { active: false }), 'Company is off')} />
          : <Button disabled={busy} onClick={() => run(patch(id, { active: true }), 'Company is on')}>Turn on company</Button>)}
      </PageHead>
      {error && <ErrorNote retry={() => { void stats.refetch(); people.refetch(); void invites.refetch(); }}>{error.message}</ErrorNote>}
      <div className="mb-4 grid gap-4 lg:grid-cols-2"><Limit company={company} /><Profile company={company} /></div>
      <Accounts company={company} />
      <LetterCard company={company} />
      <div className="mt-6 mb-3 flex items-center justify-between"><h2 className="text-base font-semibold">Usage</h2><PeriodSwitch value={days} onChange={setDays} /></div>
      <Tiles stats={stats.data} scope="people" />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2"><UsageChart series={stats.data?.series} /></div>
        <Reasons stats={stats.data} org={id} />
      </div>
      <h2 className="mt-6 mb-3 text-base font-semibold">People</h2>
      <DataTable columns={teamColumns} data={team} empty="Nobody has signed up yet." />
      <h2 className="mt-6 mb-3 text-base font-semibold">Invite codes</h2>
      <DataTable columns={companyInviteColumns} data={codes} empty="No codes for this company." />
    </>
  );
}
