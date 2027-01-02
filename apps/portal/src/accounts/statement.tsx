import { type Currency, money } from '@genie/profile';
import { cn } from 'cn';
import { Download, Pencil, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useParams } from 'react-router';
import { toast } from 'sonner';
import { type Correction, dayText, describe, type Entry, invoiceText, type Statement, useCorrections, useStatement } from '@/accounts/data';
import { downloadExcel, downloadPdf } from '@/accounts/export';
import { AgencyForm, CancelForm, ChargeForm, PaymentForm } from '@/accounts/forms';
import { Chip, Details, ErrorNote, PageBody, PageHead, Stat, Stats } from '@/components/bits';
import { TableFrame } from '@/components/data-table';
import { DateRange, FilterBar, Toggle } from '@/components/filters';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isCompanyAdmin } from '@/lib/api';
import { useFilters, useTab } from '@/lib/filters';
import { dateTime, plural } from '@/lib/format';
import { useRows } from '@/lib/rows';

const NAMES: Record<string, string> = { agency: 'Agency', amount: 'Amount', date: 'Date', name: 'Name', passportNumber: 'Passport number', nationality: 'Nationality', visaType: 'Visa type', mode: 'Mode', note: 'Note', active: 'Takes new entries', usualPrice: 'Usual price', creditLimit: 'Credit limit' };
const KINDS: Record<string, string> = { charge: 'Visa charge', payment: 'Payment', opening: 'Opening balance' };

function CorrectionRow({ c, currency }: { c: Correction; currency: Currency }) {
  const show = (key: string, v: unknown) => (v === null || v === undefined || v === '' ? 'empty' : ['amount', 'usualPrice', 'creditLimit'].includes(key) ? money(Number(v), currency) : key === 'date' ? dayText(String(v)) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));
  const was = c.before as Record<string, unknown>, now = c.after as Record<string, unknown>;
  const what = c.action === 'agency' ? 'Agency' : `${KINDS[c.before.kind!]}${c.before.name ? `: ${c.before.name}` : ''}, ${money(c.before.amount!, currency)}, ${dayText(c.before.date!)}`;
  return (
    <li className="py-3">
      <div className="font-semibold">{what} {c.action === 'cancel' ? 'cancelled' : 'corrected'}</div>
      {c.action === 'cancel' ? <div>Reason: {c.after.reason}</div> : Object.keys(NAMES).filter((k) => (was[k] ?? null) !== (now[k] ?? null)).map((k) => <div key={k}>{NAMES[k]}: <s className="text-muted-foreground">{show(k, was[k])}</s> → {show(k, now[k])}</div>)}
      <div className="text-xs text-muted-foreground">{c.by} · {dateTime(c.createdAt)}</div>
    </li>
  );
}

function Corrections({ agency }: { agency: string }) {
  const { data, error } = useCorrections(agency), { page, setPage } = useFilters(), size = useRows();
  if (error) return <ErrorNote>{error.message}</ErrorNote>;
  if (!data) return <Skeleton className="h-32 w-full" />;
  return data.rows.length ? <div className="rounded-2xl border"><ul className="divide-y px-5 py-1 break-words">{data.rows.slice(page * size, (page + 1) * size).map((c) => <CorrectionRow key={c.id} c={c} currency={data.currency} />)}</ul><Pager page={page} total={data.rows.length} onPage={setPage} /></div> : <p className="rounded-2xl border px-5 py-10 text-center text-muted-foreground">Nothing has been corrected or cancelled.</p>;
}

/** Shows an error as a message, because the file is made after the click. */
function FileButton({ label, make }: { label: string; make: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await make(); } catch { toast.error(`The ${label} file could not be made. Try again.`); } setBusy(false); };
  return <Button variant="outline" disabled={busy} onClick={run}><Download />{label}</Button>;
}

function EntryRow({ e, s, tools }: { e: Entry; s: Statement; tools: boolean }) {
  const { currency } = s.header, { title, name, detail } = describe(e), off = e.cancelReason !== null;
  const sum = (n: number) => (n ? money(n, currency) : '');
  const edit = { currency, entry: e, agencyId: s.agency.id, trigger: <Button size="sm" variant="ghost">Correct</Button> };
  return (
    <TableRow className={cn(off && 'text-muted-foreground')}>
      <TableCell className="align-top">{dayText(e.date)}</TableCell>
      <TableCell className="align-top">{invoiceText(e.invoiceNumber)}</TableCell>
      <TableCell className="min-w-56 whitespace-normal">
        <span className={cn('font-medium', off && 'line-through')}>{title}</span>{off && <> <Chip tone="bad">Cancelled</Chip></>}
        {name && <div className={cn(off && 'line-through')}>{name}</div>}
        <div className="text-xs text-muted-foreground">{[detail, off && `Reason: ${e.cancelReason}`, `added by ${e.addedBy}`].filter(Boolean).join(' · ')}</div>
      </TableCell>
      {[e.debit, e.credit].map((n, i) => <TableCell key={i} className={cn('text-right align-top', off && 'line-through')}>{sum(n)}</TableCell>)}
      <TableCell className="text-right align-top">{off ? '' : money(e.balance, currency)}</TableCell>
      {tools && <TableCell className="py-1 text-right align-top">{!off && e.kind !== 'opening' && <>{e.kind === 'charge' ? <ChargeForm {...edit} /> : <PaymentForm {...edit} />}<CancelForm entry={e} trigger={<Button size="sm" variant="ghost" className="text-bad">Cancel</Button>} /></>}</TableCell>}
    </TableRow>
  );
}

/** The entries of a period, and the files made from them. */
function Entries({ s, stale }: { s: Statement; stale: boolean }) {
  const { values: { from, to, cancelled }, set, clear, active, page, setPage } = useFilters('from', 'to', 'cancelled');
  const admin = isCompanyAdmin(), size = useRows();
  const { currency } = s.header, { totals } = s, rows = s.rows.filter((r) => cancelled || r.cancelReason === null);
  const line = (text: ReactNode, cells: ReactNode[], bold = false) => <TableRow className={cn('hover:bg-transparent', bold && 'font-semibold')}><TableCell /><TableCell /><TableCell>{text}</TableCell>{cells.map((c, i) => <TableCell key={i} className="text-right">{c}</TableCell>)}{admin && <TableCell />}</TableRow>;
  return (
    <TableFrame stale={stale} page={page} total={rows.length} onPage={setPage} bar={
      <FilterBar used={Number(!!(from || to)) + Number(!!cancelled)} onClear={active ? clear : undefined} count={plural(rows.length, 'entry', 'entries')}
        // While another period loads, the numbers on the screen are still the old ones.
        actions={!stale && <><FileButton label="PDF" make={() => downloadPdf(s)} /><FileButton label="Excel" make={() => downloadExcel(s)} /></>}>
        <DateRange from={from} to={to} onChange={(f, t) => set({ from: f, to: t })} />
        <Toggle label="Show cancelled" on={!!cancelled} onChange={(on) => set({ cancelled: on ? 'yes' : '' })} />
      </FilterBar>}>
      <Table>
        <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Date</TableHead><TableHead>Invoice no.</TableHead><TableHead>Description</TableHead>{['Debit (+)', 'Credit (−)', 'Balance'].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}{admin && <TableHead><span className="sr-only">Change</span></TableHead>}</TableRow></TableHeader>
        <TableBody>
          {s.from && !page && line('Balance before this period', ['', '', money(s.broughtForward, currency)])}
          {rows.slice(page * size, (page + 1) * size).map((e) => <EntryRow key={e.id} e={e} s={s} tools={admin} />)}
          {!rows.length && <TableRow className="hover:bg-transparent"><TableCell colSpan={admin ? 7 : 6} className="py-10 text-center text-muted-foreground">No entries{(from || to) && ' in this period'}.</TableCell></TableRow>}
          {line(rows.length > size ? 'Total of all pages' : 'Total', [totals.debit, totals.credit, totals.balance].map((n) => money(n, currency)), true)}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

function AgencyDetails({ s }: { s: Statement }) {
  const { currency } = s.header, { agency: a, opening: o } = s;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agency details</CardTitle>
        {isCompanyAdmin() && <CardAction><AgencyForm currency={currency} agency={a} opening={o} trigger={<Button size="sm" variant="outline"><Pencil />Edit agency</Button>} /></CardAction>}
      </CardHeader>
      <CardContent><Details rows={[
        ['Name', a.name], ['New charges and payments', a.active ? 'Allowed' : 'Not allowed'],
        ['Opening balance', `${money(Math.abs(o.amount), currency)}${o.amount < 0 ? ' paid in advance' : ''}, on ${dayText(o.date)}`],
        ['Usual visa price', a.usualPrice === null ? 'Not set' : money(a.usualPrice, currency)], ['Credit limit', a.creditLimit === null ? 'Not set' : money(a.creditLimit, currency)],
      ]} /></CardContent>
    </Card>
  );
}

const TABS = ['statement', 'corrections', 'details'] as const;
export function StatementPage() {
  const id = useParams().id!, tab = useTab(TABS);
  const { values: { from, to } } = useFilters('from', 'to');
  const { data: s, error, refetch, isPlaceholderData } = useStatement(id, from, to);
  const back = { to: '/', text: 'All agencies' };
  if (error && !s) return <><PageHead title="Agency" back={back} /><PageBody><ErrorNote retry={refetch}>{error.message}</ErrorNote></PageBody></>;
  if (!s) return <div className="p-6"><Skeleton className="h-80 w-full rounded-2xl" /></div>;
  const { currency } = s.header, { balance } = s.totals, limit = s.agency.creditLimit, over = limit !== null && balance > limit;
  return (
    <>
      <PageHead title={s.agency.name} back={back} sub={s.agency.active ? undefined : <Chip>Off: takes no new entries</Chip>} tab={tab}
        tabs={[{ value: 'statement', text: 'Statement' }, { value: 'corrections', text: 'Corrections' }, { value: 'details', text: 'Details' }]}>
        {s.agency.active && <><ChargeForm currency={currency} agencyId={id} trigger={<Button variant="outline"><Plus />Add charge</Button>} /><PaymentForm currency={currency} agencyId={id} trigger={<Button><Plus />Add payment</Button>} /></>}
      </PageHead>
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {tab === 'statement' && (
          <>
            <Stats>
              <Stat label={`${balance < 0 ? 'Paid in advance' : 'They owe'}${to ? ` on ${dayText(to)}` : ''}`}><span data-testid="balance">{money(Math.abs(balance), currency)}</span></Stat>
              <Stat label="Credit limit" note={limit !== null && !to && (over ? <Chip tone="bad">Over limit</Chip> : `${money(limit - balance, currency)} left`)}>{limit === null ? <span className="text-base font-normal tracking-normal text-muted-foreground">Not set</span> : money(limit, currency)}</Stat>
              <Stat label="Usual visa price">{s.agency.usualPrice === null ? <span className="text-base font-normal tracking-normal text-muted-foreground">Not set</span> : money(s.agency.usualPrice, currency)}</Stat>
            </Stats>
            <Entries s={s} stale={isPlaceholderData} />
          </>
        )}
        {tab === 'corrections' && <Corrections agency={id} />}
        {tab === 'details' && <AgencyDetails s={s} />}
      </PageBody>
    </>
  );
}
