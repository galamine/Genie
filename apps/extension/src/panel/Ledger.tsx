/** Agency accounts: adds this applicant's visa charge. Everything else is done in the portal. */
import { amountText, CURRENCIES, localDay, money, overLimit, parseAmount, VISA_TYPES, type Currency } from '@genie/profile';
import { useEffect, useRef, useState } from 'preact/hooks';
import * as api from './api';
import { GenieError, toGenieError } from './errors';
import { Icon } from './icons';
import { logStage } from './logic';
import type { Applicant } from './store';
import { Banner, ErrorCard, Modal } from './ui';

/** The three details Genie keeps, or null while one is missing. */
export function passengerOf(a: Applicant) {
  const p = a.profile, name = [p?.givenNames, p?.surname].filter(Boolean).join(' ');
  return p?.passportNumber && p.nationality && name ? { name, passportNumber: p.passportNumber, nationality: p.nationality } : null;
}

/** Says that the read was logged, because the log is in the portal and nobody sees it from here. */
export function LogNotice({ a, apiUrl, onClose }: { a: Applicant; apiUrl: string; onClose: () => void }) {
  const stage = logStage(a);
  if (stage === 'missing') return <Banner kind="warn" onClose={onClose}><b>This passport was not added to your log.</b> Add its charge on the Fill step.</Banner>;
  return (
    <Banner kind="ok" onClose={onClose}>
      <b>Saved to your passport log.</b> {stage === 'billed' ? 'It is already billed.' : 'It isn’t billed yet.'}{' '}
      <a class="link" href={api.logUrl(apiUrl, stage)} target="_blank" rel="noreferrer">Open log</a>
    </Banner>
  );
}

interface UnbilledProps { a: Applicant; name: string; onBill: () => void; onLater: () => Promise<void>; onNoCharge: () => Promise<void>; onClose: () => void; onError: (e: unknown) => void }

/** Asked before a filled applicant is cleared. Closing it changes nothing. */
export function UnbilledDialog({ a, name, onBill, onLater, onNoCharge, onClose, onError }: UnbilledProps) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<GenieError | null>(null);
  const logged = !!a.result?.passenger;
  const run = (what: () => Promise<void>) => async () => {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { const err = toGenieError(e); if (err.status === 401) return onError(err); setError(err); setBusy(false); }
  };
  return (
    <Modal title={`${name} is not billed yet`} onClose={onClose}>
      <p>{logged ? 'Starting a new applicant clears these details from Genie. Bill later keeps the passenger under Not billed in the portal.' : 'This passport is not in your log, so nobody can bill it from there later. Bill it now, or add the charge in the portal yourself.'}</p>
      {error && <ErrorCard error={error} />}
      <div class="stack">
        <button type="button" class="btn btn-primary btn-block" autoFocus disabled={busy} onClick={onBill}>Bill now</button>
        <button type="button" class="btn btn-light btn-block" disabled={busy} onClick={run(onLater)}>{logged ? 'Bill later' : 'Continue without billing'}</button>
        {logged && <button type="button" class="btn btn-light btn-block" disabled={busy} onClick={run(onNoCharge)}>No charge</button>}
      </div>
    </Modal>
  );
}

interface Props { a: Applicant; flagged: boolean; apiUrl: string; token: string; onCharged: (c: NonNullable<Applicant['charge']>) => void; onError: (e: unknown) => void }

export function LedgerCard({ a, flagged, apiUrl, token, onCharged, onError }: Props) {
  const [list, setList] = useState<{ currency: Currency; agencies: api.Agency[] } | null>(null);
  const [agencyId, setAgencyId] = useState(''), [typed, setTyped] = useState<string | null>(null);
  const [visaType, setVisaType] = useState<string>(VISA_TYPES[0]);
  const [busy, setBusy] = useState(false), [error, setError] = useState<GenieError | null>(null);
  const [repeat, setRepeat] = useState<api.Repeat | null>(null);
  const sent = useRef({ key: '', id: '' }); // the same details sent again keep their id, so a lost reply never adds a second charge
  const stage = logStage(a), billed = stage === 'billed', who = passengerOf(a);
  // The agency's usual price is filled in until someone types an amount.
  const agency = list?.agencies.find((x) => x.id === agencyId), amount = typed ?? (list && agency?.usualPrice ? amountText(agency.usualPrice, list.currency) : '');
  const size = (list && parseAmount(amount, list.currency)) || 0, over = !!agency && size > 0 && overLimit(agency.balance, size, agency.creditLimit);

  // A session that ended is handled by the panel; everything else is shown here.
  const fail = (e: unknown) => { const err = toGenieError(e); if (err.status === 401) onError(err); else setError(err); };
  const load = () => { setError(null); api.agencies(apiUrl, token).then((l) => setList({ ...l, agencies: l.agencies.filter((x) => x.active) }), fail); };
  useEffect(() => { if (!billed) load(); }, [token, billed]);

  const add = async (repeatOk: boolean) => {
    const value = size;
    if (!who || !agency || value <= 0) return setError(new GenieError('LEDGER_DETAILS'));
    const charge = { passengerId: a.result?.passenger?.id ?? null, agencyId, amount: value, date: localDay(), visaType, ...who }, key = JSON.stringify(charge);
    if (sent.current.key !== key) sent.current = { key, id: crypto.randomUUID() };
    setBusy(true); setError(null); setRepeat(null);
    try {
      const r = await api.addCharge(apiUrl, token, { id: sent.current.id, repeatOk, ...charge });
      if (r.saved) onCharged({ agency: agency.name, amount: money(value, list!.currency) }); else setRepeat(r.repeat);
    } catch (e) { fail(e); }
    setBusy(false);
  };

  if (billed) return (
    <div class="page-card ledger">
      <div class="row"><b class="grow">Agency account</b><span class="chip chip-ok">Billed</span></div>
      <p class="tiny">{a.charge ? `${a.charge.agency} · ${a.charge.amount}` : 'This passport was billed when it was read before.'} An admin can correct it in the portal.</p>
    </div>
  );
  return (
    <form class="page-card ledger" onSubmit={(e) => { e.preventDefault(); void add(false); }}>
      <div class="row"><b class="grow">Agency account</b>{stage === 'read' ? <span class="chip chip-info">Read only</span> : <span class="chip chip-warn">Not billed</span>}</div>
      <p class="tiny">The name, passport number and nationality are added for you.</p>
      {error && <ErrorCard error={error} onRetry={list ? undefined : load} />}
      {list && !list.agencies.length ? <p class="tiny">There are no agencies yet. Your admin adds them in the portal.</p> : (
        <fieldset disabled={busy || !list}>
          <div class="field"><label for="lg-agency">Agency</label>
            <select id="lg-agency" required value={agencyId} onChange={(e) => { setAgencyId(e.currentTarget.value); setRepeat(null); }}>
              <option value="">{list ? 'Choose' : 'Loading…'}</option>{list?.agencies.map((x) => <option value={x.id}>{x.name}</option>)}
            </select>
          </div>
          <div class="field"><label for="lg-visa">Visa type</label>
            <select id="lg-visa" value={visaType} onChange={(e) => { setVisaType(e.currentTarget.value); setRepeat(null); }}>{VISA_TYPES.map((t) => <option>{t}</option>)}</select>
          </div>
          <div class="field"><label for="lg-amount">Amount{list && ` (${list.currency})`}</label>
            <input id="lg-amount" required inputMode="decimal" autoComplete="off" value={amount} placeholder={(0).toFixed(list ? CURRENCIES[list.currency] : 0)} onInput={(e) => { setTyped(e.currentTarget.value); setRepeat(null); }} />
          </div>
          {over && <Banner kind="warn">{agency!.name} will owe {money(agency!.balance + size, list!.currency)}. Its credit limit is {money(agency!.creditLimit!, list!.currency)}. You can still add the charge.</Banner>}
          {flagged || !who ? <p class="tiny">Fix the fields that need you on Check first.</p> : repeat ? (
            <>
              <Banner kind="warn">This passport number was charged to {repeat.agency} on {repeat.date.split('-').reverse().join('-')}. Is this a second visa?</Banner>
              <div class="row"><button type="button" class="btn btn-light grow" onClick={() => setRepeat(null)}>No</button><button type="button" class="btn btn-primary grow" onClick={() => add(true)}>Yes, charge again</button></div>
            </>
          ) : <button class="btn btn-primary btn-block"><Icon name="plus" size={14} />{busy ? 'Saving…' : 'Add visa charge'}</button>}
        </fieldset>
      )}
    </form>
  );
}
