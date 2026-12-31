import { ERRORS, FIELD_LABELS, isoToDmy, needsArabic, PROFILE_KEYS, type LetterTemplate, type ProfileKey } from '@genie/profile';
import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ContentMessage } from '../content/portal';
import { omanEvisa } from '../portals/oman-evisa';
import type { FieldResult, FillSource } from '../portals/types';
import * as api from './api';
import { CompanyCard, CompanySetup } from './Company';
import { GenieError, toGenieError } from './errors';
import { Icon, SparkGlyph, Wordmark } from './icons';
import { compressImage } from './image';
import { ArabicCard } from './Arabic';
import { applyEdit, approvedArabic, blockers, canConfirm, contactReady, effectiveStatus, logStage, pageState, portalStarted, pageValues, startView, surnameChoice, type PageState, type UiStatus, type View } from './logic';
import { LedgerCard, LogNotice, passengerOf, UnbilledDialog } from './Ledger';
import { letterKey, letterValues, renderLetter, type LetterValues } from './letter';
import { Login } from './Login';
import { PasswordCard } from './Password';
import { detect, runFill, scan, type Detection } from './portal-bridge';
import { Reading, Reveal, type RevealRow } from './Reading';
import { clearApplicant, EMPTY_APPLICANT, loadAll, saveApplicant, saveAuth, saveCompanyInfo, saveSettings, tripDefaults, type Applicant, type Auth, type CompanyInfo, type Settings } from './store';
import { Banner, COUNTRIES, ErrorCard, Modal, PHONE_CODES, VERSION } from './ui';

const adapter = omanEvisa;
const HIDDEN_IN_REVIEW: ProfileKey[] = ['address'];
const COUNTRY_KEYS = ['nationality', 'issuingCountry', 'countryOfBirth'];

const STATUS_UI: Record<UiStatus, { chip: string; word: string; icon: 'check' | 'alert' | 'minus'; cls: string }> = {
  verified: { chip: 'chip-ok', word: 'Verified', icon: 'check', cls: 's-ok' },
  review: { chip: 'chip-warn', word: 'Check', icon: 'minus', cls: 's-warn' },
  flagged: { chip: 'chip-bad', word: 'Needs you', icon: 'alert', cls: 's-bad' },
  ok: { chip: 'chip-info', word: 'Edited', icon: 'check', cls: 's-edit' },
};

/** The six fields shown as the reading result, each with its real status. A name shows the worse of its two parts. */
function revealRows(a: Applicant): RevealRow[] {
  const rank: UiStatus[] = ['flagged', 'review', 'ok', 'verified'];
  const row = (label: string, value: string, ...keys: ProfileKey[]): RevealRow => {
    const found = keys.map((k) => effectiveStatus(a, k)?.status ?? 'review');
    const { word, icon, cls } = STATUS_UI[rank.find((s) => found.includes(s))!];
    return { label, value: value || 'Not found', word, icon, cls };
  };
  return [
    row('Name', [a.profile!.givenNames, a.profile!.surname].filter(Boolean).join(' '), 'givenNames', 'surname'),
    ...(['passportNumber', 'nationality', 'dateOfBirth', 'dateOfExpiry', 'motherName'] as const).map((k) => row(FIELD_LABELS[k], valueOf(a, k), k)),
  ];
}

export function App() {
  const [ready, setReady] = useState(false);
  const [auth, setAuth] = useState<Auth | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [org, setOrg] = useState<CompanyInfo | null>(null);
  const [a, setA] = useState<Applicant>(EMPTY_APPLICANT);
  const [busy, setBusy] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [error, setError] = useState<GenieError | null>(null);
  const [det, setDet] = useState<Detection | null>(null);
  const [live, setLive] = useState<{ step: string; items: FieldResult[] } | null>(null); // the fill in progress
  const filling = live !== null;
  const [view, setView] = useState<View>(0);
  const mainRef = useRef<HTMLElement>(null);
  const [updateRequired, setUpdateRequired] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [setup, setSetup] = useState<'auto' | 'open' | 'later'>('auto'); // the company form: 'auto' shows it unless an applicant is in progress
  const [orgPending, setOrgPending] = useState(false); // just signed in: wait for the company, so the first screen does not switch
  const [ask, setAsk] = useState<Confirmation | null>(null);
  const [askBill, setAskBill] = useState(false); // New applicant was pressed before this one was billed
  const [logNotice, setLogNotice] = useState(false); // shown after a read, until it is closed
  const [letter, setLetter] = useState<{ token: string; state: 'loading' | 'failed' | 'ready'; template: LetterTemplate | null } | null>(null);
  const [letterImage, setLetterImage] = useState<{ key: string; url: string | null } | null>(null); // url null = could not be drawn
  // On Fill, bring the card of the portal page that is open into view: the letter to check is in it.
  useEffect(() => { if (view === 2) mainRef.current?.querySelector('.page-card.here')?.scrollIntoView({ block: 'start' }); }, [view, det?.step, letterImage?.key]);
  const stopRef = useRef(false);
  const fillRef = useRef(0); // same for a fill that ends after logout or a new applicant
  const readRef = useRef(0); // logging out bumps this, so a reply that arrives later is dropped

  useEffect(() => { loadAll().then((s) => { setAuth(s.auth); setSettings(s.settings); setOrg(s.company); setA(s.applicant); setView(startView(s.applicant)); setReady(true); }); }, []);
  useEffect(() => { mainRef.current?.scrollTo(0, 0); }, [view]);
  useEffect(() => {
    const onReject = () => setError(new GenieError('UNEXPECTED'));
    window.addEventListener('unhandledrejection', onReject);
    return () => window.removeEventListener('unhandledrejection', onReject);
  }, []);
  const update = useCallback((next: Applicant) => { setA(next); saveApplicant(next); }, []);

  useEffect(() => {
    if (!settings) return;
    api.health(settings.apiUrl).then((h) => setUpdateRequired(api.versionLt(VERSION, h.minExtensionVersion) ? h.minExtensionVersion : null)).catch(() => {});
  }, [settings?.apiUrl]);

  // Saving the profile replies without the limit and accounts, so the last known values are kept.
  const keepOrg = (info: CompanyInfo) => setOrg((cur) => { const next = { limitReached: cur?.limitReached, ledger: cur?.ledger, ...info }; saveCompanyInfo(next); return next; });
  const tokenRef = useRef(auth?.token); tokenRef.current = auth?.token;
  /** Loads the company again, mainly to learn whether the monthly limit is reached. Dropped if the person logged out meanwhile. */
  const reloadOrg = async () => {
    if (!auth || !settings) return;
    const info = await api.company(settings.apiUrl, auth.token);
    if (tokenRef.current === auth.token) keepOrg(info);
  };
  useEffect(() => {
    if (!auth || !settings) return;
    let current = true; // the company is a nicety: if it cannot be loaded, the saved copy stays
    api.company(settings.apiUrl, auth.token).then((info) => current && keepOrg(info)).catch(() => {}).finally(() => current && setOrgPending(false));
    const slow = setTimeout(() => setOrgPending(false), 4000);
    return () => { current = false; clearTimeout(slow); };
  }, [auth?.token, settings?.apiUrl]);

  useEffect(() => {
    const refresh = () => detect(adapter).then(setDet).catch(() => setDet(null));
    refresh();
    const t = setInterval(refresh, 1500);
    const onAct = () => refresh();
    chrome.tabs.onActivated.addListener(onAct);
    chrome.tabs.onUpdated.addListener(onAct);
    return () => { clearInterval(t); chrome.tabs.onActivated.removeListener(onAct); chrome.tabs.onUpdated.removeListener(onAct); };
  }, []);

  // The sponsor letter is loaded when the documents page is open, and kept in memory only.
  const onDocs = !!adapter.steps.find((s) => s.key === det?.step)?.docs;
  const loadLetter = async () => {
    if (!auth || !settings) return;
    const { token } = auth, put = (state: 'loading' | 'failed' | 'ready', template: LetterTemplate | null = null) => tokenRef.current === token && setLetter({ token, state, template });
    put('loading');
    await api.letter(settings.apiUrl, token).then((t) => put('ready', t), () => put('failed'));
  };
  useEffect(() => { if (onDocs && auth && letter?.token !== auth.token) loadLetter(); }, [onDocs, auth?.token, letter?.token]);
  const template = letter && letter.token === auth?.token ? letter.template : null;
  const letterFor = template && a.profile ? letterValues(a.profile) : null;
  const letterGaps = letterFor ? (Object.keys(letterFor) as (keyof typeof letterFor)[]).filter((k) => !letterFor[k]) : [];
  const wantedLetter = template && letterFor && !letterGaps.length ? letterKey(template, letterFor) : null;
  useEffect(() => {
    if (!wantedLetter || !template || !letterFor) { setLetterImage(null); return; }
    let current = true;
    renderLetter(template, letterFor).then((url) => current && setLetterImage({ key: wantedLetter, url }), () => current && setLetterImage({ key: wantedLetter, url: null }));
    return () => { current = false; };
  }, [wantedLetter]);

  if (!ready || !settings) return null;
  if (!auth) return <Login notice={error} settings={settings} onSettings={(s) => { setSettings(s); saveSettings(s); }} onLogin={(x) => { setError(null); setOrg(null); setOrgPending(true); setSetup('auto'); setShowSettings(false); setAuth(x); saveAuth(x); }} />;

  const dropFill = () => { stopRef.current = true; fillRef.current++; setLive(null); };
  const logout = async () => { readRef.current++; dropFill(); setView(0); setRevealing(false); await saveAuth(null); await clearApplicant(); setLogNotice(false); setAskBill(false); setAuth(null); setOrg(null); setA(EMPTY_APPLICANT); setBusy(false); };
  const hasData = !!(a.profile || a.images.front || a.images.last);
  const incomplete = !!org?.company && !org.complete && org.canEdit;
  const showSetup = !showSettings && incomplete && (setup === 'open' || (setup === 'auto' && !hasData));
  const covered = showSettings || showSetup || orgPending; // the work screen stays mounted underneath, so nothing in it is lost
  const askLogout = () => setAsk({
    title: 'Log out of Genie?', confirm: 'Log out', danger: true, run: logout,
    body: filling ? 'The fill in progress will stop, and this applicant\'s data will be cleared.' : hasData ? 'This applicant\'s images and details will be cleared.' : 'You will need your email and password to sign in again.',
  });
  // Everything is kept in storage, so a reload only loses work that is still running.
  const refresh = () => {
    if (!busy && !filling) return location.reload();
    setAsk({ title: 'Refresh now?', confirm: 'Refresh', run: () => location.reload(), body: busy ? 'The passport is still being read. Refreshing cancels it; your images are kept.' : 'Genie is still filling the portal. Refreshing stops it; your data is kept.' });
  };
  const handleApiError = (e: unknown) => {
    const err = toGenieError(e);
    if (ERRORS[err.code].action === 'login') { saveAuth(null); setAuth(null); }
    setError(err);
  };
  const clearForNew = () => { dropFill(); update(EMPTY_APPLICANT); setLogNotice(false); setAskBill(false); setView(0); setError(null); reloadOrg().catch(() => {}); };
  const newApplicant = () => {
    const stage = logStage(a);
    if (org?.ledger && a.profile && (stage === 'unbilled' || (stage === 'missing' && portalStarted(a)))) { setAskBill(true); return; }
    const name = [a.profile?.givenNames, a.profile?.surname].filter(Boolean).join(' ') || 'this applicant';
    setAsk({ title: 'Start a new applicant?', confirm: 'Start new', danger: true, body: `This clears the data for ${name}.`, run: clearForNew });
  };
  /** Tells the passport log that the portal was filled. Sent again with every fill until it arrives. */
  const logFilled = async (of: Applicant) => {
    const logged = of.result?.passenger;
    if (!logged || logged.filled !== false || of.fillLogged) return;
    await api.markFilled(settings.apiUrl, auth.token, logged.id);
    setA((cur) => { if (cur.result?.passenger?.id !== logged.id) return cur; const next = { ...cur, fillLogged: true }; saveApplicant(next); return next; });
  };
  const reupload = () => setAsk({
    title: 'Read the passport again?', confirm: 'Start over', danger: true, body: 'The details and your edits will be replaced. The images are kept.',
    run: () => { dropFill(); update({ ...a, result: null, profile: null, status: {}, confirmed: [], fills: undefined, fillLogged: undefined, letterOk: undefined, charge: undefined, arabic: undefined, arabicOk: undefined }); setLogNotice(false); setView(0); },
  });
  const setImage = async (k: 'front' | 'last', file: Blob | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const image = await compressImage(file);
      if (image === a.images[k === 'front' ? 'last' : 'front']) throw new GenieError('SAME_IMAGE');
      update({ ...a, images: { ...a.images, [k]: image } });
    } catch (e) { setError(toGenieError(e)); }
  };
  const doExtract = async () => {
    if (!a.images.front) return; // the last page is optional
    if (a.images.front === a.images.last) { setError(new GenieError('SAME_IMAGE')); return; }
    const read = ++readRef.current;
    setBusy(true); setError(null);
    try {
      const r = await api.extract(settings.apiUrl, auth.token, a.images.front, a.images.last, adapter.id);
      if (read !== readRef.current) return;
      update({ ...a, extra: a.extra.phone ? a.extra : { ...a.extra, phoneCode: tripDefaults(settings, org).phoneCode }, result: r, profile: r.profile, status: r.status, confirmed: [], fills: undefined, fillLogged: undefined, letterOk: undefined, charge: undefined, arabic: r.arabic, arabicOk: undefined });
      setLogNotice(true);
      setRevealing(true);
      reloadOrg().catch(() => {}); // this read may have been the last one of the month
    } catch (e) {
      if (read !== readRef.current) return;
      if (org && toGenieError(e).code === 'LIMIT_REACHED') keepOrg({ ...org, limitReached: true }); // the cover says it, so no error card
      else handleApiError(e);
    } finally { if (read === readRef.current) setBusy(false); }
  };

  const trip = tripDefaults(settings, org);
  const source: FillSource | null = a.profile ? { profile: a.profile, extra: a.extra, defaults: trip, arabic: approvedArabic(a) } : null;
  const step = adapter.steps.find((s) => s.key === det?.step) ?? null;
  const stepBlockers = blockers(a, step, source);

  // The letter shown must be the one for these details, and the operator must have approved exactly that one.
  const letterUrl = letterImage?.key === wantedLetter ? letterImage?.url ?? null : null;
  const letterApproved = !!wantedLetter && a.letterOk === wantedLetter && !!letterUrl;
  const letterState: LetterState = letter?.state === 'failed' ? 'failed' : letter?.state !== 'ready' ? 'loading'
    : !template ? 'none' : letterGaps.length || (letterImage?.key === wantedLetter && !letterImage?.url) ? 'unusable' : !letterUrl ? 'loading' : 'ready';
  const docsWait = !!step?.docs && (letterState === 'loading' || (letterState === 'ready' && !letterApproved));

  const messagesFor = (): ContentMessage[] => {
    if (!step?.docs) return step!.fields.map((f) => ({ type: 'genie:fill', field: { id: f.id, label: f.label, kind: f.kind, value: f.value(source!), maxLength: f.maxLength, allowed: f.allowed } }));
    const passportNumber = a.profile!.passportNumber ?? '';
    // Letters and digits only, under 35 characters: the portal's rule for file names.
    const nameOf = (what: string) => `${what}${passportNumber.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}.jpg`;
    // The operator may have put the pages in each other's place; the reading says which one is the photo page.
    const photoPage = a.result?.pages.last === 'data_page' && a.result.pages.front !== 'data_page' ? a.images.last : a.images.front;
    return step.docs.flatMap((d): ContentMessage[] => {
      const dataUrl = d.source === 'passport' ? photoPage : letterApproved ? letterUrl : null;
      return dataUrl ? [{ type: 'genie:attach', file: { id: d.id, label: d.label, name: nameOf(d.source === 'passport' ? 'passport' : 'sponsorletter'), dataUrl, passportNumber } }] : [];
    });
  };

  const doFill = async () => {
    if (!det || !step || !source || docsWait) return;
    stopRef.current = false;
    const run = ++fillRef.current, values = pageValues(step, source), items: FieldResult[] = [];
    setLive({ step: step.key, items: [] });
    const end = await runFill(det.tabId, messagesFor(), (r) => { items.push(r); if (run === fillRef.current) setLive({ step: step.key, items: [...items] }); }, () => stopRef.current);
    // A document Genie had no file for is listed too, so the page never looks finished without it.
    if (end === 'done') for (const d of step.docs ?? []) if (!items.some((i) => i.id === d.id)) items.push({ id: d.id, label: d.label, outcome: 'skipped', detail: 'not attached: add it in the portal yourself' });
    if (run === fillRef.current) {
      setA((cur) => { const next = { ...cur, fills: { ...cur.fills, [step.key]: { items, end, values } } }; saveApplicant(next); return next; });
      setLive(null);
    }
    const logged = a.result?.passenger, who = passengerOf(a);
    if (org?.ledger && logged && logStage(a) !== 'billed') {
      if (who) void api.updatePassenger(settings.apiUrl, auth.token, logged.id, who);
      const now = { ...a, fills: { ...a.fills, [step.key]: { items, end, values } } };
      if (portalStarted(a) || portalStarted(now)) logFilled(now).catch(() => {});
    }
    api.telemetry(settings.apiUrl, auth.token, { portal: adapter.id, step: step.key, extensionVersion: VERSION, results: items.map((i) => ({ field: i.id, outcome: i.outcome })) });
  };
  const doScan = async () => {
    if (!det) return;
    const dump = await scan(det.tabId);
    await navigator.clipboard.writeText(JSON.stringify({ url: (await chrome.tabs.get(det.tabId)).url, fields: dump }, null, 2));
    alert(`Copied ${dump.length} fields to the clipboard.`);
  };

  const counts = { verified: 0, review: 0, flagged: 0, ok: 0 };
  for (const k of Object.keys(a.status)) { const s = effectiveStatus(a, k); if (s) counts[s.status]++; }
  const keys = PROFILE_KEYS.filter((k) => !HIDDEN_IN_REVIEW.includes(k) && a.status[k]);
  const flaggedKeys = keys.filter((k) => effectiveStatus(a, k)?.status === 'flagged');
  const otherKeys = keys.filter((k) => !flaggedKeys.includes(k));
  const contactOk = contactReady(a);
  const firstName = auth.user.name?.split(' ')[0] || auth.user.email.split('@')[0].split(/[._-]/)[0];

  const pages = adapter.steps.map((s) => ({ spec: s, here: s.key === step?.key, fill: a.fills?.[s.key], state: source ? pageState(a.fills?.[s.key], pageValues(s, source)) : 'todo' as PageState }));
  const reading = busy || revealing;
  const limited = !!org?.limitReached;
  const revealSummary = [[counts.verified, 'verified'], [counts.review, 'to check'], [counts.flagged, counts.flagged === 1 ? 'needs you' : 'need you']]
    .filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(' · ');

  return (
    <>
      {showSettings ? (
        <SettingsPage onBack={() => setShowSettings(false)}>
          {org?.company && <CompanyCard info={org} apiUrl={settings.apiUrl} token={auth.token} onSaved={keepOrg} />}
          <PasswordCard apiUrl={settings.apiUrl} token={auth.token} email={auth.user.email} onChanged={(token) => { const next = { ...auth, token }; setAuth(next); saveAuth(next); }} />
          <SettingsCard settings={settings} onChange={(s) => { setSettings(s); saveSettings(s); }} onScan={det?.onPortal ? doScan : undefined} />
        </SettingsPage>
      ) : <header class="top">
        <div>
          <Wordmark height={28} />
          <div class="meta">Hi {firstName} · {adapter.name}</div>
        </div>
        <div class="actions">
          {!showSetup && <button class="icon-btn" aria-label="Refresh" title="Refresh (keeps your data)" onClick={refresh}><Icon name="refresh" /></button>}
          {!showSetup && <button class="icon-btn" aria-label="Settings" title="Settings" onClick={() => setShowSettings(true)}><Icon name="sliders" /></button>}
          <button class="icon-btn" aria-label="Log out" title="Log out" onClick={askLogout}><Icon name="logout" /></button>
        </div>
      </header>}
      {ask && <ConfirmDialog {...ask} onClose={() => setAsk(null)} />}
      {askBill && <UnbilledDialog a={a} name={[a.profile?.givenNames, a.profile?.surname].filter(Boolean).join(' ') || 'This applicant'} onClose={() => setAskBill(false)}
        onBill={() => { setAskBill(false); setView(2); setTimeout(() => mainRef.current?.querySelector('.ledger')?.scrollIntoView({ block: 'start' }), 100); }}
        onError={(e) => { setAskBill(false); handleApiError(e); }}
        onLater={async () => { await logFilled(a).catch((e) => { if (toGenieError(e).code !== 'ENTRY_GONE') throw e; }); clearForNew(); }}
        onNoCharge={async () => { await api.markNoCharge(settings.apiUrl, auth.token, a.result!.passenger!.id); clearForNew(); }} />}

      {showSetup && <CompanySetup company={org!.company!} user={auth.user} apiUrl={settings.apiUrl} token={auth.token} onSaved={keepOrg} onLater={() => setSetup('later')} />}
      {orgPending && !showSettings && <p class="muted" role="status" style={{ textAlign: 'center', marginTop: '40px' }}>Loading…</p>}

      <main class="scroll" ref={mainRef} hidden={covered}>
        {updateRequired && <Banner kind="bad">This Genie version is out of date. Update to v{updateRequired} or newer before filling.</Banner>}
        {error && <ErrorCard error={error} onClose={() => setError(null)} onRetry={!a.result && !limited && a.images.front && !busy ? doExtract : undefined} />}
        {org?.ledger && logNotice && a.result && !reading && <LogNotice a={a} apiUrl={settings.apiUrl} onClose={() => setLogNotice(false)} />}
        {incomplete && !reading && <Banner kind="warn">Your company profile is not complete. <button class="link" onClick={() => setSetup('open')}>Complete it</button></Banner>}
        {busy && <Reading images={a.images} />}
        {!reading && <section class="hero">
          {a.profile ? (
            <>
              <div class="row">
                <span class="label">Applicant</span>
                <span class="grow" />
                {counts.flagged > 0 ? <span class="chip chip-dark"><Icon name="alert" size={12} />{counts.flagged} need you</span> : <span class="chip chip-gold"><SparkGlyph size={11} />Ready</span>}
              </div>
              <div class="name">{[a.profile.givenNames, a.profile.surname].filter(Boolean).join(' ') || 'Unnamed'}</div>
              <div class="num">{a.profile.passportNumber ?? '—'} · {a.profile.nationality ?? '—'}</div>
              <div class="btns">
                <button class="btn btn-sm" onClick={newApplicant}><Icon name="plus" size={14} />New applicant</button>
                <button class="btn btn-sm" disabled={limited} title={limited ? ERRORS.LIMIT_REACHED.title : undefined} onClick={reupload}><Icon name="refresh" size={14} />Re-upload</button>
              </div>
            </>
          ) : (
            <>
              <span class="label">New applicant</span>
              <div class="name">Add a passport</div>
              <div class="num" style={{ fontFamily: 'var(--font)', letterSpacing: 0 }}>Add the front page. The last page is optional.</div>
            </>
          )}
        </section>}
        {!reading && <Stepper view={view} onView={setView} locked={!a.result} flagged={counts.flagged} done={[!!a.result, !!a.result && counts.flagged === 0 && contactOk, !!a.result && pages.every((p) => p.state === 'filled')]} />}
        {revealing && a.profile && <Reveal rows={revealRows(a)} summary={revealSummary} onDone={() => { setRevealing(false); setView(1); }} />}

        {!reading && view === 0 && (!a.result ? (
          <section class={`section ${limited ? 'limited' : ''}`}>
            {limited && <LimitCover onCheck={reloadOrg} />}
            <div class="limit-under" inert={limited}>
            <div class="section-head"><span class="section-title">Passport pages</span>
              {a.images.last && <button class="link" onClick={() => { setError(null); update({ ...a, images: { ...a.images, last: null } }); }}>Remove last page</button>}
              {a.images.last && <button class="link" onClick={() => update({ ...a, images: { front: a.images.last, last: a.images.front } })}><span class="row" style={{ gap: '4px' }}><Icon name="swap" size={13} />Swap</span></button>}
            </div>
            <div class="drops">
              <Drop label="Front page" hint="Photo + MRZ lines" src={a.images.front} onFile={(f) => setImage('front', f)} />
              <Drop label="Last page" hint="Optional: parents + address" src={a.images.last} onFile={(f) => setImage('last', f)} />
            </div>
            <button class="btn btn-primary btn-block" style={{ marginTop: '12px' }} disabled={!a.images.front} onClick={doExtract}>
              <span class="spark"><SparkGlyph /></span>Read passport
            </button>
            {a.images.front && !a.images.last && <p class="tiny" style={{ textAlign: 'center', margin: '8px 0 0' }}>Without the last page, you type the mother's name and choose the marital status.</p>}
            <p class="tiny" style={{ textAlign: 'center', margin: '8px 0 0' }}>JPG, PNG or WebP · drop, browse or paste</p>
            </div>
          </section>
        ) : (
          <section class="section">
            <div class="section-head"><span class="section-title">Passport pages</span></div>
            <div class="drops">
              {([['front', 'Front page'], ['last', 'Last page']] as const).map(([k, label]) => a.images[k] && <div class="drop has" style={{ cursor: 'default' }}><img src={a.images[k]!} alt={label} /><span class="tag chip chip-dark"><Icon name="check" size={11} />{label}</span></div>)}
            </div>
          </section>
        ))}

        {!reading && view === 1 && a.profile && (
          <>
            {a.result?.warnings.map((w) => <Banner kind="warn">{w}</Banner>)}
            {flaggedKeys.length > 0 && (
              <section class="section">
                <div class="section-head"><span class="section-title">Needs you</span><span class="chip chip-bad">{flaggedKeys.length}</span></div>
                {flaggedKeys.map((k) => <AlertField k={k} a={a} update={update} />)}
              </section>
            )}

            <section class="section">
              <div class="card">
                <div class="card-head"><Icon name="passport" />Passport details<span class="chip chip-ok">{counts.verified} verified</span></div>
                <div class="list">{otherKeys.map((k) => <Item k={k} a={a} update={update} />)}</div>
              </div>
            </section>

            {needsArabic(a.profile.nationality) && <ArabicCard a={a} update={update} />}

            <section class="section">
              <div class="card">
                <div class="card-head"><Icon name="mail" />Contact<span class={`chip ${contactOk ? 'chip-ok' : 'chip-warn'}`}>{contactOk ? 'Done' : 'Required'}</span></div>
                <div class="list" style={{ padding: '6px 6px 2px' }}>
                  <div class="field"><label for="email">Applicant email</label>
                    <input id="email" type="email" value={a.extra.email} placeholder="name@example.com" onChange={(e) => update({ ...a, extra: { ...a.extra, email: e.currentTarget.value.trim() } })} />
                  </div>
                  <div class="field"><label for="phone">Applicant phone</label>
                    <div class="phone">
                      <select aria-label="Country code" value={a.extra.phoneCode} onChange={(e) => update({ ...a, extra: { ...a.extra, phoneCode: e.currentTarget.value } })}>
                        {PHONE_CODES.map((c) => <option>{c}</option>)}
                      </select>
                      <input id="phone" inputMode="numeric" value={a.extra.phone} placeholder="9876543210" onChange={(e) => update({ ...a, extra: { ...a.extra, phone: e.currentTarget.value.replace(/\D/g, '') } })} />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section class="section">
              <details class="card">
                <summary class="card-head" style={{ padding: '10px' }}><Icon name="plane" />Trip defaults<span class="chip chip-info">{trip.applying} · {trip.lastDest} · {trip.residence}</span><Icon name="chevron" /></summary>
                <div class="list">
                  {([['applying', 'Applying for'], ['lastDest', 'Last destination'], ['residence', 'Lives in']] as const).map(([k, label]) => (
                    <div class="item"><span class="k">{label}</span>
                      <span class="v"><select value={trip[k]} onChange={(e) => { const { applying, lastDest, residence } = trip; const s = { ...settings, customDefaults: true, defaults: { applying, lastDest, residence, [k]: e.currentTarget.value } }; setSettings(s); saveSettings(s); }}>
                        {COUNTRIES.map(([iso, n]) => <option value={iso}>{n}</option>)}
                      </select></span>
                    </div>
                  ))}
                </div>
                <p class="tiny" style={{ margin: '8px 10px 4px' }}>{settings.customDefaults && org?.company?.defaults
                  ? <>Changed on this browser. <button class="link" onClick={() => { const s = { ...settings, customDefaults: false }; setSettings(s); saveSettings(s); }}>Use company settings</button></>
                  : org?.company?.defaults ? 'From your company profile. Changes here stay on this browser.' : 'Saved on this browser for every applicant.'}</p>
              </details>
            </section>
          </>
        )}

        {!reading && view === 2 && a.profile && (
          <section class="section">
            {needsArabic(a.profile.nationality) && !source?.arabic && <Banner kind="warn">The Arabic is not confirmed, so names are filled in Latin letters. <button class="link" onClick={() => setView(1)}>Check the Arabic</button></Banner>}
            {pages.map((p) => <PageCard title={p.spec.title} docs={!!p.spec.docs} total={p.spec.docs?.length ?? p.spec.fields.length} here={p.here} state={p.state} fill={live?.step === p.spec.key ? { items: live.items } : p.fill} running={live?.step === p.spec.key}>
              {p.spec.docs && p.here && <LetterCheck state={letterState} url={letterUrl} values={letterFor} approved={letterApproved} gaps={letterGaps.map((k) => FIELD_LABELS[k === 'name' ? 'givenNames' : k])} onRetry={loadLetter} onApprove={(ok) => update({ ...a, letterOk: ok ? wantedLetter! : undefined })} />}
            </PageCard>)}
            {org?.ledger && <LedgerCard key={a.result?.passenger?.id} a={a} flagged={counts.flagged > 0} apiUrl={settings.apiUrl} token={auth.token} onError={handleApiError}
              onCharged={(charge) => setA((cur) => { if (cur.result !== a.result) return cur; const next = { ...cur, charge }; saveApplicant(next); return next; })} />}
            <p class="tiny" style={{ margin: '10px 6px 0' }}>Complete the other portal pages by hand.</p>
          </section>
        )}
      </main>

      {a.profile && !reading && !covered && (
        <footer class="dock">
          {view === 0 && <button class="btn btn-primary btn-block" onClick={() => setView(1)}>Continue to Check</button>}
          {view === 1 && (
            <>
              <button class="btn btn-primary btn-block" disabled={counts.flagged > 0} onClick={() => setView(2)}>{counts.flagged > 0 ? `Fix ${counts.flagged} field${counts.flagged > 1 ? "s" : ""} to continue` : 'Continue to Fill'}</button>
              {counts.flagged === 0 && !contactOk && <p class="tiny hint">Additional Details also needs a valid email and phone.</p>}
            </>
          )}
          {view === 2 && (!det?.onPortal ? (
            <div class="empty"><span class="ic"><Icon name="globe" /></span><span>Open the <b>Oman eVisa portal</b> in this window. Genie fills the page you're on.</span></div>
          ) : !step ? (
            <div class="empty"><span class="ic"><Icon name="scan" /></span><span>Nothing to fill on this page. Go to <b>Travel Document Details</b>, <b>Additional Details</b> or <b>Required Documents</b>.</span></div>
          ) : (
            <>
              {det.missing.length > 0 && <Banner kind="warn">Genie may be outdated for this page: {det.missing.length} expected field(s) are missing.</Banner>}
              {det.dialog && <Banner kind="warn">The portal is showing a message (“{det.dialog}”). Close it first.</Banner>}
              {stepBlockers.length > 0 && <div class="blockers"><b>Fix before filling</b>{stepBlockers.map((b) => <div>· {b}</div>)}<button class="link" onClick={() => setView(1)}>Go to Check</button></div>}
              <div class="row">
                <button class="btn btn-primary btn-block" disabled={filling || docsWait || stepBlockers.length > 0 || !!updateRequired || !!det.dialog} onClick={doFill}>
                  <span class="spark"><SparkGlyph /></span>{step.docs ? (filling ? 'Attaching…' : letterState === 'ready' && !letterApproved ? 'Check the letter first' : 'Attach documents') : filling ? 'Filling…' : `Fill ${step.title.toLowerCase()}`}
                </button>
                {filling && <button class="btn btn-light" onClick={() => { stopRef.current = true; }}><Icon name="stop" size={14} />Stop</button>}
              </div>
              <p class="tiny hint">{step.docs ? 'Add the applicant’s photo in the portal yourself. Genie never presses Next.' : 'Genie never presses Next. Check the page, then continue yourself.'}</p>
            </>
          ))}
        </footer>
      )}
    </>
  );
}

/** The progress line is also the navigation. A red count on Check shows what still needs the operator, from any step. */
function Stepper({ view, onView, locked, flagged, done }: { view: View; onView: (v: View) => void; locked: boolean; flagged: number; done: boolean[] }) {
  return (
    <nav class="stepper" aria-label="Steps">
      {['Passport', 'Check', 'Fill'].map((s, i) => (
        <button type="button" class={`step ${done[i] ? 'done' : ''} ${view === i ? 'now' : ''}`} disabled={locked && i > 0} aria-current={view === i ? 'step' : undefined} onClick={() => onView(i as View)}>
          {i > 0 && <span class={`bar ${done[i - 1] ? 'on' : ''}`} />}
          {i === 1 && flagged > 0 ? <span class="dot bad">{flagged}</span> : <span class="dot">{done[i] ? <Icon name="check" size={12} stroke-width="3" /> : i + 1}</span>}
          <span class="lbl">{s}</span>
        </button>
      ))}
    </nav>
  );
}

const PAGE_CHIP: Record<PageState, [string, string]> = {
  todo: ['', 'Not filled yet'], filled: ['chip-ok', 'Filled'], problems: ['chip-bad', 'Check this'], changed: ['chip-warn', 'Details changed'],
};

type LetterState = 'loading' | 'failed' | 'none' | 'unusable' | 'ready';

/** What Genie wrote on the sponsor letter, with a small view on request. The letter is signed, so nothing is attached until someone confirms the details. */
function LetterCheck({ state, url, values, approved, gaps, onApprove, onRetry }: { state: LetterState; url: string | null; values: LetterValues | null; approved: boolean; gaps: string[]; onApprove: (ok: boolean) => void; onRetry: () => void }) {
  return (
    <div class="letter">
      <b>Sponsor letter</b>
      {state === 'loading' && <p class="tiny" role="status">Preparing the letter…</p>}
      {state === 'failed' && <p class="tiny">The letter could not be loaded. <button type="button" class="link" onClick={onRetry}>Try again</button>, or add it in the portal yourself.</p>}
      {state === 'none' && <p class="tiny">Your company has no letter in Genie. Add it in the portal yourself.</p>}
      {state === 'unusable' && <p class="tiny">Genie cannot fill the letter{gaps.length > 0 && ` (${gaps.join(', ').toLowerCase()})`}. Add it in the portal yourself.</p>}
      {state === 'ready' && url && values && (
        <>
          <dl>
            <dt>Name</dt><dd>{values.name}</dd>
            <dt>Nationality</dt><dd><bdi lang="ar">{values.nationality}</bdi></dd>
            <dt>Passport no.</dt><dd>{values.passportNumber}</dd>
            <dt>Date of birth</dt><dd>{values.dateOfBirth}</dd>
          </dl>
          <details><summary>View letter</summary><img src={url} alt="Sponsor letter with this applicant's details" /></details>
          <label class="approve"><input type="checkbox" checked={approved} onChange={(e) => onApprove(e.currentTarget.checked)} />These details are correct</label>
        </>
      )}
    </div>
  );
}

/** One portal page: where the operator is, how far it got, and its results. */
function PageCard({ title, docs, total, here, state, fill, running, children }: { children?: ComponentChildren; docs: boolean; title: string; total: number; here: boolean; state: PageState; fill?: { items: FieldResult[]; end?: string }; running: boolean }) {
  const [cls, usual] = running ? ['chip-info', 'Filling…'] : PAGE_CHIP[state];
  const word = docs ? ({ 'Filling…': 'Attaching…', 'Not filled yet': 'Not attached yet', Filled: 'Attached' }[usual] ?? usual) : usual;
  const filled = fill?.items.filter((i) => i.outcome === 'filled').length ?? 0;
  return (
    <div class={`page-card ${here ? 'here' : ''}`}>
      <div class="row"><b class="grow">{title}</b><span class={`chip ${cls}`}>{word}</span></div>
      {here && <div class="tiny">Open in the portal now</div>}
      <div class="meter" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={total} aria-valuenow={filled}><span style={{ width: `${(filled / total) * 100}%` }} /></div>
      {state === 'changed' && !running && <p class="tiny" style={{ margin: '8px 0 0' }}>{docs ? 'You edited details after these files were attached. Delete them in the portal, then attach again.' : 'You edited details after this page was filled. Fill it again.'}</p>}
      {children}
      {fill && fill.items.length > 0 ? <FillResults results={fill} running={running} docs={docs} /> : <div class="tiny" style={{ marginTop: '8px' }}>{total} {docs ? 'documents' : 'fields'}</div>}
    </div>
  );
}

/** One line when all is well. Fields that were not filled are always visible; the full list opens on click. */
function FillResults({ results, running, docs }: { docs: boolean; results: { items: FieldResult[]; end?: string }; running: boolean }) {
  const { items, end } = results;
  const missed = items.filter((r) => r.outcome !== 'filled');
  const filled = items.length - missed.length;
  const rows = (list: FieldResult[]) => (
    <ul class="timeline">
      {list.map((r) => (
        <li>
          <span class={`dot ${r.outcome === 'filled' ? 'ok' : r.outcome === 'skipped' ? 'skip' : 'bad'}`}>
            <Icon name={r.outcome === 'filled' ? 'check' : r.outcome === 'skipped' ? 'minus' : 'alert'} size={11} stroke-width="3" />
          </span>
          <span><span class="lab">{r.label}</span><br /><span class="det">{r.detail}</span></span>
        </li>
      ))}
    </ul>
  );
  return (
    <div class="fill-results">
      {end === 'reloaded' && <Banner kind="warn">The page reloaded, so Genie stopped. Press the button again: it is safe.</Banner>}
      {end === 'stopped' && <Banner kind="warn">Stopped. Press the button to start again.</Banner>}
      {missed.length > 0 && !running && rows(missed)}
      <details>
        <summary>
          <span class={`dot ${running ? 'skip' : missed.length || end !== 'done' ? 'bad' : 'gold'}`}>{missed.length === 0 && end === 'done' ? <SparkGlyph size={11} /> : <Icon name={running ? 'minus' : 'alert'} size={11} stroke-width="3" />}</span>
          <b aria-live="polite">{running ? `${docs ? 'Attaching' : 'Filling'}… ${filled} done` : `${filled} of ${items.length} ${docs ? 'attached' : 'filled'}`}</b>
          <span class="grow" /><span class="tiny">{docs ? 'All files' : 'All fields'}</span><Icon name="chevron" size={14} />
        </summary>
        {rows(items)}
      </details>
    </div>
  );
}

function valueOf(a: Applicant, k: ProfileKey) {
  const raw = a.profile![k];
  return raw == null ? '' : /^date/.test(k) ? isoToDmy(String(raw)) : String(raw);
}
const placeholderOf = (k: ProfileKey) => (/^date/.test(k) ? 'DD-MM-YYYY' : COUNTRY_KEYS.includes(k) ? 'ISO3, e.g. IND' : 'Add');

function Editor({ k, a, update }: { k: ProfileKey; a: Applicant; update: (x: Applicant) => void }) {
  const shown = valueOf(a, k);
  const label = FIELD_LABELS[k];
  if (k === 'maritalStatus') return <select aria-label={label} value={shown} onChange={(e) => update(applyEdit(a, k, e.currentTarget.value))}>{!shown && <option value="">Choose…</option>}<option>Single</option><option>Married</option></select>;
  if (k === 'sex') return <select aria-label={label} value={shown} onChange={(e) => update(applyEdit(a, k, e.currentTarget.value))}><option value="">—</option><option value="M">Male</option><option value="F">Female</option><option value="X">X</option></select>;
  return <input aria-label={label} value={shown} placeholder={placeholderOf(k)} onChange={(e) => update(applyEdit(a, k, e.currentTarget.value))} />;
}

function Item({ k, a, update }: { k: ProfileKey; a: Applicant; update: (x: Applicant) => void }) {
  const s = effectiveStatus(a, k);
  const ui = s ? STATUS_UI[s.status] : null;
  return (
    <div class="item">
      <span class="k">{FIELD_LABELS[k]}</span>
      <span class="v"><Editor k={k} a={a} update={update} /></span>
      <span class={`s ${ui?.cls ?? ''}`} title={s ? `${ui!.word}: ${s.reason}` : ''}>{ui && <Icon name={ui.icon} size={14} stroke-width="2.4" />}</span>
    </div>
  );
}

function AlertField({ k, a, update }: { k: ProfileKey; a: Applicant; update: (x: Applicant) => void }) {
  const s = effectiveStatus(a, k)!;
  const noSurname = k === 'surname' && !a.profile!.surname;
  return (
    <div class="alert-card">
      <div class="t"><Icon name="alert" size={15} />{FIELD_LABELS[k]}<span class="chip chip-bad">Needs you</span></div>
      <div class="why">{s.reason}</div>
      <Editor k={k} a={a} update={update} />
      <div class="acts">
        {noSurname ? (
          <>
            <button class="btn btn-soft btn-sm" onClick={() => update(surnameChoice(a, 'last-given'))}>Use last given name</button>
            <button class="btn btn-soft btn-sm" onClick={() => update(surnameChoice(a, 'repeat'))}>Repeat given names</button>
          </>
        ) : canConfirm(a, k) && <button class="btn btn-soft btn-sm" onClick={() => update({ ...a, confirmed: [...a.confirmed, k] })}><Icon name="check" size={13} />Confirm as is</button>}
      </div>
    </div>
  );
}

function Drop({ label, hint, src, onFile }: { label: string; hint: string; src: string | null; onFile: (f: Blob | undefined) => void }) {
  return (
    <label class={`drop ${src ? 'has' : ''}`} tabIndex={0}
      onPaste={(e) => onFile([...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile() ?? undefined)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer?.files[0]); }}>
      {src ? (
        <><img src={src} alt={label} /><span class="tag chip chip-dark"><Icon name="check" size={11} />{label}</span></>
      ) : (
        <div><span class="ic"><Icon name="upload" /></span><div style={{ fontWeight: 650 }}>{label}</div><div class="tiny">{hint}</div></div>
      )}
      <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} onChange={(e) => onFile(e.currentTarget.files?.[0])} />
    </label>
  );
}

/** Covers the upload section when the month's reads are used up, so nobody uploads for nothing. */
function LimitCover({ onCheck }: { onCheck: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'checking' | 'same' | 'failed'>('idle');
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  // When the limit has been raised this cover is removed, so 'same' is only ever seen when it has not.
  const check = () => { setState('checking'); onCheck().then(() => setState('same'), () => setState('failed')); };
  return (
    <div class="limit-cover" role="status">
      <span class="ic"><Icon name="lock" size={18} /></span>
      <b>{ERRORS.LIMIT_REACHED.title}</b>
      <p>Your company has used all its passport reads. The limit resets on {reset}. To read more now, contact Galamane.</p>
      <button type="button" class="btn btn-light btn-sm" disabled={state === 'checking'} onClick={check}><Icon name="refresh" size={13} />{state === 'checking' ? 'Checking…' : 'Check again'}</button>
      {state === 'same' && <span class="tiny">Still at the limit</span>}
      {state === 'failed' && <span class="tiny">Could not check. Try again.</span>}
    </div>
  );
}

interface Confirmation { title: string; body: string; confirm: string; danger?: boolean; run: () => void }

/** Cancel has focus first. */
function ConfirmDialog({ title, body, confirm, danger, run, onClose }: Confirmation & { onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p>{body}</p>
      <div class="row">
        <button type="button" class="btn btn-soft grow" autoFocus onClick={onClose}>Cancel</button>
        <button type="button" class={`btn grow ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { onClose(); run(); }}>{confirm}</button>
      </div>
    </Modal>
  );
}

/** Settings cover the whole panel. Back returns to the applicant exactly as it was. */
function SettingsPage({ onBack, children }: { onBack: () => void; children: ComponentChildren }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <>
      <header class="top">
        <button ref={back} class="icon-btn" aria-label="Back" title="Back" onClick={onBack}><Icon name="back" /></button>
        <h1>Settings</h1>
      </header>
      <main class="scroll">{children}</main>
    </>
  );
}

function SettingsCard({ settings, onChange, onScan }: { settings: Settings; onChange: (s: Settings) => void; onScan?: () => void }) {
  return (
    <section class="card" style={{ marginTop: '8px' }}>
      <div class="card-head"><Icon name="sliders" />App<span class="chip chip-info">v{VERSION}</span></div>
      <div class="list" style={{ padding: '6px 6px 8px' }}>
        <div class="field"><label for="srv">Server URL</label><input id="srv" value={settings.apiUrl} onChange={(e) => onChange({ ...settings, apiUrl: e.currentTarget.value.trim() })} /></div>
        {onScan && <div style={{ margin: '4px 6px 0' }}><button class="btn btn-soft btn-sm" onClick={onScan}><Icon name="copy" size={13} />Copy page fields for support</button></div>}
      </div>
    </section>
  );
}
