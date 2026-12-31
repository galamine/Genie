import { type Currency, localDay, money } from '@genie/profile';
import { cn } from 'cn';
import { ArrowLeft, Download, History, Pencil, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { type Correction, dayText, describe, type Entry, type Statement, useCorrections, useStatement } from '@/accounts/data';
import { downloadExcel, downloadPdf } from '@/accounts/export';
import { AgencyForm, CancelForm, ChargeForm, PaymentForm } from '@/accounts/forms';
import { Chip, ErrorNote, PageHead } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isCompanyAdmin } from '@/lib/api';
import { dateTime } from '@/lib/format';

const NAMES: Record<string, string> = { agency: 'Agency', amount: 'Amount', date: 'Date', name: 'Name', passportNumber: 'Passport number', nationality: 'Nationality', mode: 'Mode', note: 'Note', active: 'Takes new entries', usualPrice: 'Usual price', creditLimit: 'Credit limit' };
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
  const { data, error } = useCorrections(agency);
  if (error) return <ErrorNote>{error.message}</ErrorNote>;
  if (!data) return <Skeleton className="h-32 w-full" />;
  return data.rows.length ? <ul className="max-h-[60vh] divide-y overflow-y-auto break-words">{data.rows.map((c) => <CorrectionRow key={c.id} c={c} currency={data.currency} />)}</ul> : <p>Nothing has been corrected or cancelled.</p>;
}

/** Shows an error as a message, because the file is made after the click. */
function FileButton({ label, make }: { label: string; make: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await make(); } catch { toast.error(`The ${label} file could not be made. Try again.`); } setBusy(false); };
  return <Button variant="outline" disabled={busy} onClick={run}><Download />{label}</Button>;
}

function EntryRow({ e, s, tools }: { e: Entry; s: Statement; tools: boolean }) {
  const { currency } = s.header, [title, detail] = describe(e), off = e.cancelReason !== null;
  const sum = (n: number) => (n ? money(n, currency) : '');
  const edit = { currency, entry: e, agencyId: s.agency.id, trigger: <Button size="sm" variant="ghost">Correct</Button> };
  return (
    <TableRow className={cn(off && 'text-muted-foreground')}>
      <TableCell className="align-top">{dayText(e.date)}</TableCell>
      <TableCell className="min-w-56 whitespace-normal">
        <span className={cn('font-medium', off && 'line-through')}>{title}</span>{off && <> <Chip tone="bad">Cancelled</Chip></>}
        <div className="text-xs text-muted-foreground">{[detail, off && `Reason: ${e.cancelReason}`, `added by ${e.addedBy}`].filter(Boolean).join(' · ')}</div>
      </TableCell>
      {[e.debit, e.credit].map((n, i) => <TableCell key={i} className={cn('text-right align-top', off && 'line-through')}>{sum(n)}</TableCell>)}
      <TableCell className="text-right align-top">{off ? '' : money(e.balance, currency)}</TableCell>
      {tools && <TableCell className="py-1 text-right align-top">{!off && e.kind !== 'opening' && <>{e.kind === 'charge' ? <ChargeForm {...edit} /> : <PaymentForm {...edit} />}<CancelForm entry={e} trigger={<Button size="sm" variant="ghost" className="text-bad">Cancel</Button>} /></>}</TableCell>}
    </TableRow>
  );
}

export function StatementPage() {
  const id = useParams().id!, admin = isCompanyAdmin();
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [cancelled, setCancelled] = useState(false);
  const { data: s, error, refetch, isPlaceholderData } = useStatement(id, from, to);
  const back = <Link to="/" className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" aria-hidden />All agencies</Link>;
  if (error && !s) return <>{back}<ErrorNote retry={refetch}>{error.message}</ErrorNote></>;
  if (!s) return <Skeleton className="h-80 w-full rounded-2xl" />;
  const { currency } = s.header, { totals } = s, rows = s.rows.filter((r) => cancelled || r.cancelReason === null);
  const day = (label: string, value: string, set: (v: string) => void, more: { min?: string; max?: string }) => <div className="grid gap-1.5"><Label htmlFor={label}>{label}</Label><Input id={label} type="date" className="w-40 bg-card" value={value} onChange={(e) => set(e.target.value)} {...more} /></div>;
  const line = (text: ReactNode, cells: ReactNode[], bold = false) => <TableRow className={cn('hover:bg-transparent', bold && 'font-semibold')}><TableCell /><TableCell>{text}</TableCell>{cells.map((c, i) => <TableCell key={i} className="text-right">{c}</TableCell>)}{admin && <TableCell />}</TableRow>;
  return (
    <>
      <PageHead title={s.agency.name} back={back} sub={s.agency.active ? undefined : <Chip>Off: takes no new entries</Chip>}>
        {/* While another period loads, the numbers on the screen are still the old ones. */}
        {!isPlaceholderData && <><FileButton label="PDF" make={() => downloadPdf(s)} /><FileButton label="Excel" make={() => downloadExcel(s)} /></>}
        {s.agency.active && <><ChargeForm currency={currency} agencyId={id} trigger={<Button variant="outline"><Plus />Add charge</Button>} /><PaymentForm currency={currency} agencyId={id} trigger={<Button><Plus />Add payment</Button>} /></>}
      </PageHead>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-4">
        <div className="text-xs text-muted-foreground">{totals.balance < 0 ? 'Paid in advance' : 'They owe'}{to && ` on ${dayText(to)}`}</div>
        <div data-testid="balance" className="text-3xl font-semibold tracking-tight">{money(Math.abs(totals.balance), currency)}</div>
        {s.agency.creditLimit !== null && !to && <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">Credit limit {money(s.agency.creditLimit, currency)}{totals.balance > s.agency.creditLimit && <Chip tone="bad">Over limit</Chip>}</div>}
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        {day('From', from, setFrom, { max: to || localDay() })}{day('To', to, setTo, { min: from || undefined })}
        {(from || to) && <Button variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Show all dates</Button>}
        <label className="flex h-9 items-center gap-2 px-2"><input type="checkbox" className="size-4 accent-primary" checked={cancelled} onChange={(e) => setCancelled(e.target.checked)} />Show cancelled</label>
        <span className="flex-1" />
        <Dialog>
          <DialogTrigger asChild><Button variant="outline"><History />Corrections</Button></DialogTrigger>
          <DialogContent><DialogHeader><DialogTitle>Corrections</DialogTitle><DialogDescription>What was changed or cancelled, by whom and when.</DialogDescription></DialogHeader><Corrections agency={id} /></DialogContent>
        </Dialog>
        {admin && <AgencyForm currency={currency} agency={s.agency} opening={s.opening} trigger={<Button variant="outline"><Pencil />Edit agency</Button>} />}
      </div>
      <div className={cn('overflow-hidden rounded-2xl border bg-card', isPlaceholderData && 'opacity-60')}>
        <Table>
          <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Date</TableHead><TableHead>Description</TableHead>{['Debit (+)', 'Credit (−)', 'Balance'].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}{admin && <TableHead><span className="sr-only">Change</span></TableHead>}</TableRow></TableHeader>
          <TableBody>
            {s.from && line('Balance before this period', ['', '', money(s.broughtForward, currency)])}
            {rows.map((e) => <EntryRow key={e.id} e={e} s={s} tools={admin} />)}
            {!rows.length && <TableRow className="hover:bg-transparent"><TableCell colSpan={admin ? 6 : 5} className="py-10 text-center text-muted-foreground">No entries{(from || to) && ' in this period'}.</TableCell></TableRow>}
            {line('Total', [totals.debit, totals.credit, totals.balance].map((n) => money(n, currency)), true)}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
