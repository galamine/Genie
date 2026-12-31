import { allCountries, amountText, type Currency, CURRENCY_CODES, localDay, money, overLimit, parseAmount, PAYMENT_MODES, VISA_TYPES } from '@genie/profile';
import { useQueryClient } from '@tanstack/react-query';
import { type ComponentProps, type ReactNode, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { change, dayText, type Entry, type Header, type Passenger, type Repeat, type Statement, useAgencies } from '@/accounts/data';
import { ErrorNote, FormSelect } from '@/components/bits';
import { useSubmit } from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const countries = allCountries();
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

function readAmount(form: FormData, currency: Currency, zeroOk = false, name = 'amount'): number {
  const n = parseAmount(field(form, name), currency);
  if (n === null || n < 0 || (n === 0 && !zeroOk)) throw new Error(`Enter an amount in ${currency}, for example ${amountText(850_000, currency)}.`);
  return n;
}

/** An amount that may be left empty. */
const maybeAmount = (form: FormData, currency: Currency, name: string) => (field(form, name) ? readAmount(form, currency, false, name) : null);

/** Keeps one id for the same details, so pressing Save again after a lost reply never adds a second entry. */
function useEntryId() {
  const last = useRef({ key: '', id: '' });
  return (details: object) => {
    const key = JSON.stringify(details);
    if (last.current.key !== key) last.current = { key, id: crypto.randomUUID() };
    return last.current.id;
  };
}

/** A form in a dialog. `work` returns the message to show when it is done, or nothing to stay open. */
export function FormDialog({ trigger, title, text, action, danger, off, work, children }: { trigger: ReactNode; title: string; text?: ReactNode; action: string; danger?: boolean; off?: boolean; work: (form: FormData) => Promise<string | void>; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent><Body {...{ title, text, action, danger, off, work, children }} onDone={() => setOpen(false)} /></DialogContent>
    </Dialog>
  );
}
function Body({ title, text, action, danger, off, work, children, onDone }: Omit<ComponentProps<typeof FormDialog>, 'trigger'> & { onDone: () => void }) {
  const client = useQueryClient();
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    const done = await work(form);
    if (!done) return;
    toast.success(done);
    onDone();
    void client.invalidateQueries();
  });
  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className={text ? undefined : 'sr-only'}>{text ?? title}</DialogDescription></DialogHeader>
      {error && <ErrorNote>{error}</ErrorNote>}
      {children}
      <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Close</Button></DialogClose><Button disabled={busy || off} variant={danger ? 'destructive' : 'default'}>{busy ? 'Saving…' : action}</Button></DialogFooter>
    </form>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="grid content-start gap-2"><Label htmlFor={id}>{label}</Label>{children(id)}</div>;
}
const Row = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
const Text = ({ label, ...props }: { label: string } & ComponentProps<'input'>) => <Field label={label}>{(id) => <Input id={id} {...props} />}</Field>;
const Amount = ({ currency, value, label = 'Amount', ...props }: { currency: Currency; value?: number; label?: string } & Omit<ComponentProps<'input'>, 'value'>) =>
  <Text label={`${label} (${currency})`} name="amount" inputMode="decimal" autoComplete="off" required defaultValue={value === undefined ? '' : amountText(value, currency)} {...props} />;
const Day = ({ value, label = 'Date' }: { value?: string; label?: string }) => <Text label={label} name="date" type="date" required max={localDay()} defaultValue={value ?? localDay()} />;

/** Agencies that are on, and the one already chosen. */
function AgencySelect({ value = '', onPick }: { value?: string; onPick?: (id: string) => void }) {
  const { data } = useAgencies();
  const shown = data?.agencies.filter((a) => a.active || a.id === value) ?? [];
  // A new key applies the chosen agency once the list has arrived.
  return <Field label="Agency">{(id) => <FormSelect id={id} key={String(!!data)} name="agencyId" required defaultValue={value} onChange={(e) => onPick?.(e.target.value)}><option value="">Choose</option>{shown.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</FormSelect>}</Field>;
}

/** Agency, amount and date of a charge. The agency's usual price is filled in until someone types an amount. */
function ChargeTerms({ currency, agencyId = '', entry }: { currency: Currency; agencyId?: string; entry?: Entry }) {
  const { data } = useAgencies();
  const [picked, setPicked] = useState(agencyId), [typed, setTyped] = useState(entry ? amountText(entry.debit, currency) : null);
  const agency = data?.agencies.find((a) => a.id === picked), usual = agency?.usualPrice;
  const shown = typed ?? (usual ? amountText(usual, currency) : ''), n = parseAmount(shown, currency) ?? 0;
  return (
    <>
      <AgencySelect value={agencyId} onPick={setPicked} />
      <Row><Text label={`Amount (${currency})`} name="amount" inputMode="decimal" autoComplete="off" required value={shown} onChange={(e) => setTyped(e.target.value)} /><Day value={entry?.date} /></Row>
      {!entry && agency && n > 0 && overLimit(agency.balance, n, agency.creditLimit) && <p role="status" className="rounded-xl bg-warn-bg px-4 py-3 text-warn">{agency.name} will owe {money(agency.balance + n, currency)}. Its credit limit is {money(agency.creditLimit!, currency)}. You can still add the charge.</p>}
    </>
  );
}

/** Adds a charge, bills a passenger from the log, or corrects a charge. */
export function ChargeForm({ trigger, currency, agencyId, passenger, entry }: { trigger: ReactNode; currency: Currency; agencyId?: string; passenger?: Passenger; entry?: Entry }) {
  const known = entry ?? passenger, entryId = useEntryId();
  const [repeat, setRepeat] = useState<(Repeat & { key: string }) | null>(null);
  const work = async (form: FormData) => {
    const details = {
      agencyId: field(form, 'agencyId'), amount: readAmount(form, currency), date: field(form, 'date'), visaType: field(form, 'visaType'),
      name: field(form, 'name').toUpperCase(), passportNumber: field(form, 'passportNumber'), nationality: field(form, 'nationality'),
    };
    if (entry) { await change({ do: 'correct', id: entry.id, set: { kind: 'charge', ...details } }); return 'Charge corrected'; }
    const key = JSON.stringify(details); // the warning only counts for the details it was shown for
    const r = await change({ do: 'addCharge', id: entryId(details), passengerId: passenger?.id ?? null, repeatOk: repeat?.key === key, ...details });
    setRepeat(r.repeat ? { ...r.repeat, key } : null);
    if (r.saved) return 'Visa charge added';
  };
  return (
    <FormDialog trigger={trigger} work={work} title={entry ? 'Correct visa charge' : passenger ? 'Bill passenger' : 'Add visa charge'} text={entry && 'The old values are kept in the history.'} action={entry ? 'Save correction' : repeat ? 'Yes, charge again' : 'Add visa charge'}>
      {repeat && <p role="alert" className="rounded-xl bg-warn-bg px-4 py-3 text-warn">This passport number was charged to {repeat.agency} on {dayText(repeat.date)}. Is this a second visa?</p>}
      <ChargeTerms currency={currency} agencyId={agencyId} entry={entry} />
      <Field label="Visa type">{(id) => <FormSelect id={id} name="visaType" required defaultValue={entry ? entry.visaType ?? '' : VISA_TYPES[0]}><option value="">Choose</option>{VISA_TYPES.map((t) => <option key={t}>{t}</option>)}</FormSelect>}</Field>
      <Text label="Passenger name" name="name" required maxLength={200} defaultValue={known?.name ?? ''} />
      <Row>
        <Text label="Passport number" name="passportNumber" required maxLength={20} defaultValue={known?.passportNumber ?? ''} />
        <Field label="Nationality">{(id) => (
          <FormSelect id={id} name="nationality" required defaultValue={known?.nationality ?? ''}>
            <option value="">Choose</option>
            {known?.nationality && !countries.some(([c]) => c === known.nationality) && <option>{known.nationality}</option>}
            {countries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </FormSelect>
        )}</Field>
      </Row>
    </FormDialog>
  );
}

export function PaymentForm({ trigger, currency, agencyId, entry }: { trigger: ReactNode; currency: Currency; agencyId?: string; entry?: Entry }) {
  const entryId = useEntryId();
  const work = async (form: FormData) => {
    const details = { agencyId: field(form, 'agencyId'), amount: readAmount(form, currency), date: field(form, 'date'), mode: field(form, 'mode'), note: field(form, 'note') };
    if (entry) { await change({ do: 'correct', id: entry.id, set: { kind: 'payment', ...details } }); return 'Payment corrected'; }
    await change({ do: 'addPayment', id: entryId(details), ...details });
    return 'Payment added';
  };
  return (
    <FormDialog trigger={trigger} work={work} title={entry ? 'Correct payment' : 'Add payment'} text={entry && 'The old values are kept in the history.'} action={entry ? 'Save correction' : 'Add payment'}>
      <AgencySelect value={agencyId} />
      <Row><Amount currency={currency} value={entry?.credit} /><Day value={entry?.date} /></Row>
      <Field label="Payment mode">{(id) => <FormSelect id={id} name="mode" required defaultValue={entry?.mode ?? ''}><option value="">Choose</option>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</FormSelect>}</Field>
      <Text label="Note (optional)" name="note" maxLength={300} defaultValue={entry?.note ?? ''} />
    </FormDialog>
  );
}

export function CancelForm({ trigger, entry }: { trigger: ReactNode; entry: Entry }) {
  const work = async (form: FormData) => { await change({ do: 'cancel', id: entry.id, reason: field(form, 'reason') }); return 'Entry cancelled'; };
  return (
    <FormDialog trigger={trigger} work={work} danger title={entry.kind === 'charge' ? 'Cancel this charge?' : 'Cancel this payment?'} action="Cancel entry"
      text={`It stays in the records but stops counting in the balance.${entry.kind === 'charge' ? ' The passenger can then be billed again.' : ''} This cannot be undone.`}>
      <Text label="Reason" name="reason" required maxLength={300} />
    </FormDialog>
  );
}

/** Adds an agency, or changes its name, opening balance and whether it takes new entries. */
export function AgencyForm({ trigger, currency, agency, opening }: { trigger: ReactNode; currency: Currency; agency?: Statement['agency']; opening?: Statement['opening'] }) {
  const work = async (form: FormData) => {
    const size = readAmount(form, currency, true), balance = { amount: field(form, 'side') === 'advance' && size ? -size : size, date: field(form, 'date') }, name = field(form, 'name');
    const terms = { usualPrice: maybeAmount(form, currency, 'usualPrice'), creditLimit: maybeAmount(form, currency, 'creditLimit') };
    if (!agency || !opening) { await change({ do: 'addAgency', name, ...terms, opening: balance }); return 'Agency added'; }
    await change({ do: 'changeAgency', id: agency.id, name, active: form.get('active') === 'on', ...terms });
    if (balance.amount !== opening.amount || balance.date !== opening.date) await change({ do: 'correct', id: opening.id, set: { kind: 'opening', ...balance } });
    return 'Agency saved';
  };
  return (
    <FormDialog trigger={trigger} work={work} title={agency ? 'Edit agency' : 'Add agency'} action={agency ? 'Save' : 'Add agency'}>
      <Text label="Agency name" name="name" required maxLength={120} defaultValue={agency?.name} />
      <Row>
        <Amount label="Opening balance" currency={currency} value={Math.abs(opening?.amount ?? 0)} />
        <Field label="This is">{(id) => <FormSelect id={id} name="side" defaultValue={(opening?.amount ?? 0) < 0 ? 'advance' : 'owed'}><option value="owed">Owed by the agency</option><option value="advance">Paid in advance</option></FormSelect>}</Field>
      </Row>
      <Day label="Opening balance date" value={opening?.date} />
      <Row>
        <Amount label="Usual visa price, optional" name="usualPrice" currency={currency} required={false} value={agency?.usualPrice ?? undefined} />
        <Amount label="Credit limit, optional" name="creditLimit" currency={currency} required={false} value={agency?.creditLimit ?? undefined} />
      </Row>
      <p className="-mt-2 text-xs text-muted-foreground">The price is filled in for each new charge and can be changed. Genie warns when a charge goes over the limit.</p>
      {agency && <label className="flex items-center gap-2 font-medium"><input type="checkbox" name="active" defaultChecked={agency.active} className="size-4 accent-primary" />Can take new charges and payments</label>}
    </FormDialog>
  );
}

/** Makes a logo small enough to store. PNG keeps a clear background; a photo becomes a JPG. */
async function readLogo(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => { throw new Error('This image could not be opened. Use a JPG or PNG.'); });
  const scale = Math.min(1, 600 / image.width, 300 / image.height), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
  const g = canvas.getContext('2d')!;
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL('image/png');
  if (png.length < 300_000) return png;
  g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function SettingsForm({ header }: { header: Header }) {
  const client = useQueryClient(), logoId = useId();
  const [logo, setLogo] = useState(header.logo);
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    await change({ do: 'settings', currency: field(form, 'currency'), address: field(form, 'address'), bankDetails: field(form, 'bankDetails'), logo });
    toast.success('Statement details saved');
    void client.invalidateQueries();
  });
  const [draft, setDraft] = useState(header); // what is typed now, for the preview
  const [bad, setBad] = useState('');
  const area = (label: string, name: string, value: string | null, hint: string) => (
    <Field label={label}>{(id) => <textarea id={id} name={name} rows={4} maxLength={500} placeholder={hint} defaultValue={value ?? ''} className="w-full rounded-md border border-input px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />}</Field>
  );
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
    <form className="grid gap-5 rounded-2xl border bg-card p-5" onSubmit={onSubmit} onInput={(e) => { const f = new FormData(e.currentTarget); setDraft({ ...draft, address: field(f, 'address'), bankDetails: field(f, 'bankDetails') }); }}>
      {(error || bad) && <ErrorNote>{error || bad}</ErrorNote>}
      <div className="grid gap-2">
        <Label htmlFor={logoId}>Logo</Label>
        {logo && <img src={logo} alt="Your logo" className="max-h-20 max-w-60 rounded border p-2" />}
        <div className="flex gap-2">
          <Input id={logoId} type="file" accept="image/png,image/jpeg" className="max-w-72" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; setBad(''); try { setLogo(await readLogo(file)); } catch (x) { setBad((x as Error).message); } }} />
          {logo && <Button type="button" variant="outline" onClick={() => setLogo(null)}>Remove</Button>}
        </div>
      </div>
      {area('Address', 'address', header.address, 'Street, city, country')}
      {area('Bank details', 'bankDetails', header.bankDetails, 'Bank, account name, account number, IFSC or IBAN')}
      <Field label="Currency">{(id) => <FormSelect id={id} name="currency" defaultValue={header.currency} className="max-w-40">{CURRENCY_CODES.map((c) => <option key={c}>{c}</option>)}</FormSelect>}</Field>
      <p className="-mt-3 text-xs text-muted-foreground">One currency for all agencies. It cannot be changed once an amount is recorded.</p>
      <div><Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
    <Preview header={{ ...draft, logo }} />
    </div>
  );
}

/** Roughly the PDF statement (export.ts), with made-up numbers. */
const Preview = ({ header: h }: { header: Header }) => (
  <section aria-label="Preview" className="rounded-2xl bg-page p-5">
    <h2 className="mb-3 text-xs font-semibold text-muted-foreground">How the statement looks</h2>
    <div className="grid gap-5 rounded-lg border bg-card p-6 text-xs shadow-xs">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 break-words">
          {h.logo && <img src={h.logo} alt="" className="mb-2 max-h-12 max-w-40" />}
          <div className="text-sm font-semibold">{h.company}</div>
          <div className="whitespace-pre-line text-muted-foreground">{[h.address, [h.phone, h.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n')}</div>
        </div>
        <div className="shrink-0 text-right"><div className="text-base font-semibold">Statement of account</div><div className="mt-1 font-semibold">Sample Travels</div></div>
      </div>
      <div className="divide-y border-y">
        {['Opening balance', 'Oman 10 days visa', 'Payment received'].map((t) => <div key={t} className="flex items-center justify-between py-2"><span>{t}</span><span className="h-2 w-14 rounded bg-secondary" /></div>)}
      </div>
      {h.bankDetails && <div className="break-words"><div className="font-semibold">Bank details</div><div className="whitespace-pre-line">{h.bankDetails}</div></div>}
    </div>
  </section>
);
