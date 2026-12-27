/** Company profile: the form shown until it is complete, and the card in Settings. */
import { CompanySchema, type Company, type CompanyDraft, type TripDefaults } from '@genie/profile';
import { useState } from 'preact/hooks';
import * as api from './api';
import { GenieError, toGenieError } from './errors';
import { Icon } from './icons';
import type { Auth, CompanyInfo } from './store';
import { COUNTRIES, countryName, ErrorCard, PHONE_CODES } from './ui';

const TRIP: TripDefaults = { applying: 'OMN', lastDest: 'OMN', residence: 'IND', phoneCode: '+91' };

/** The finished profile, or a COMPANY_DETAILS error. */
function checkCompany(d: CompanyDraft): Company {
  const parsed = CompanySchema.safeParse({ ...d, licenceNo: d.licenceNo?.trim() || null, defaults: d.defaults ?? TRIP });
  if (!parsed.success) throw new GenieError('COMPANY_DETAILS');
  return parsed.data;
}

function CompanyFields({ value, onChange }: { value: CompanyDraft; onChange: (d: CompanyDraft) => void }) {
  const trip = value.defaults ?? TRIP;
  const text = (k: 'name' | 'contactName' | 'phone' | 'email' | 'licenceNo', label: string, more: Record<string, unknown> = {}) => (
    <div class="field"><label for={`co-${k}`}>{label}</label>
      <input id={`co-${k}`} value={value[k] ?? ''} required maxLength={120} onInput={(e) => onChange({ ...value, [k]: e.currentTarget.value })} {...more} />
    </div>
  );
  const setTrip = (k: keyof TripDefaults, v: string) => onChange({ ...value, defaults: { ...trip, [k]: v } });
  return (
    <>
      {text('name', 'Company name', { autoComplete: 'organization' })}
      <div class="field"><label for="co-country">Country</label>
        <select id="co-country" required value={value.country ?? ''} onChange={(e) => onChange({ ...value, country: e.currentTarget.value || null })}>
          <option value="">Choose</option>{COUNTRIES.map(([iso, n]) => <option value={iso}>{n}</option>)}
        </select>
      </div>
      {text('contactName', 'Contact person')}
      {text('phone', 'Contact phone', { type: 'tel', placeholder: '+968 9000 0000', maxLength: 20 })}
      {text('email', 'Company email', { type: 'email' })}
      {text('licenceNo', 'Licence or CR number (optional)', { required: false, maxLength: 60 })}
      <details class="trip">
        <summary class="row"><Icon name="plane" size={14} /><span class="grow">Trip settings for the whole team</span><Icon name="chevron" size={14} /></summary>
        {([['applying', 'Applying for'], ['lastDest', 'Last destination'], ['residence', 'Applicant lives in']] as const).map(([k, label]) => (
          <div class="field"><label for={`co-${k}`}>{label}</label>
            <select id={`co-${k}`} value={trip[k]} onChange={(e) => setTrip(k, e.currentTarget.value)}>{COUNTRIES.map(([iso, n]) => <option value={iso}>{n}</option>)}</select>
          </div>
        ))}
        <div class="field"><label for="co-code">Applicant phone code</label>
          <select id="co-code" value={trip.phoneCode} onChange={(e) => setTrip('phoneCode', e.currentTarget.value)}>{PHONE_CODES.map((c) => <option>{c}</option>)}</select>
        </div>
      </details>
    </>
  );
}

interface FormProps { apiUrl: string; token: string; onSaved: (i: CompanyInfo) => void }

function useCompanyForm({ apiUrl, token, onSaved }: FormProps, start: CompanyDraft) {
  const [draft, setDraft] = useState(start);
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [err, setErr] = useState<GenieError | null>(null);
  const save = async (e: Event) => {
    e.preventDefault(); setErr(null); setState('busy');
    try { onSaved(await api.saveCompany(apiUrl, token, checkCompany(draft))); setState('saved'); } catch (x) { setErr(toGenieError(x)); setState('idle'); }
  };
  const fields = (
    <>
      <CompanyFields value={draft} onChange={(d) => { setDraft(d); setState('idle'); }} />
      {err && <ErrorCard error={err} />}
    </>
  );
  return { fields, state, save };
}

/** Shown to a company admin after signing in, until the profile is complete. Contact details start as their own. */
export function CompanySetup({ company, user, onLater, ...rest }: FormProps & { company: CompanyDraft; user: Auth['user']; onLater: () => void }) {
  const { fields, state, save } = useCompanyForm(rest, { ...company, contactName: company.contactName ?? user.name ?? null, email: company.email ?? user.email });
  return (
    <main class="scroll">
      <form class="setup" onSubmit={save}>
        <h1>Complete your company profile</h1>
        <p class="muted">You only do this once. You can change it later in Settings.</p>
        {fields}
        <button class="btn btn-primary btn-block" style={{ marginTop: '14px' }} disabled={state === 'busy'}>{state === 'busy' ? 'Saving…' : 'Save and continue'}</button>
        <button type="button" class="link" onClick={onLater}>Later</button>
      </form>
    </main>
  );
}

export function CompanyCard({ info, ...rest }: FormProps & { info: CompanyInfo }) {
  const c = info.company!;
  const { fields, state, save } = useCompanyForm(rest, c);
  return (
    <section class="card" style={{ marginTop: '8px' }}>
      <div class="card-head"><Icon name="building" />Company{!info.complete && <span class="chip chip-warn">Not complete</span>}</div>
      {info.canEdit ? (
        <form class="list" style={{ padding: '6px 6px 10px' }} onSubmit={save}>
          {fields}
          <div style={{ margin: '10px 6px 0' }}><button class="btn btn-primary btn-sm" disabled={state === 'busy'}>{state === 'busy' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Save company'}</button></div>
        </form>
      ) : (
        <div class="list">
          {([['Name', c.name], ['Country', countryName(c.country)], ['Contact', c.contactName], ['Phone', c.phone], ['Email', c.email], ['Licence / CR', c.licenceNo]] as const).map(([k, v]) => <div class="item"><span class="k">{k}</span><span class="v">{v || '—'}</span></div>)}
        </div>
      )}
    </section>
  );
}
