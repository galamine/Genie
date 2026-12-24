import { FIELD_LABELS, isoToDmy, PROFILE_KEYS, type ProfileKey } from '@genie/profile';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { omanEvisa } from '../portals/oman-evisa';
import type { FieldResult, FillSource } from '../portals/types';
import * as api from './api';
import { compressImage } from './image';
import { applyEdit, blockers, effectiveStatus, surnameChoice } from './logic';
import { detect, runFill, scan, type Detection } from './portal-bridge';
import { clearApplicant, EMPTY_APPLICANT, loadAll, saveApplicant, saveAuth, saveSettings, type Applicant, type Auth, type Settings } from './store';

const adapter = omanEvisa;
const VERSION = chrome.runtime.getManifest().version;
const COUNTRIES: [string, string][] = [['OMN', 'OMAN'], ['IND', 'INDIA'], ['ARE', 'UNITED ARAB EMIRATES'], ['SAU', 'SAUDI ARABIA'], ['QAT', 'QATAR'], ['KWT', 'KUWAIT'], ['BHR', 'BAHRAIN'], ['PAK', 'PAKISTAN'], ['BGD', 'BANGLADESH'], ['LKA', 'SRI LANKA'], ['NPL', 'NEPAL'], ['PHL', 'PHILIPPINES'], ['GBR', 'UNITED KINGDOM'], ['USA', 'UNITED STATES']];
const HIDDEN_IN_REVIEW: ProfileKey[] = ['address'];

export function App() {
  const [ready, setReady] = useState(false);
  const [auth, setAuth] = useState<Auth | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [a, setA] = useState<Applicant>(EMPTY_APPLICANT);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [det, setDet] = useState<Detection | null>(null);
  const [results, setResults] = useState<{ step: string; items: FieldResult[]; end?: string } | null>(null);
  const [filling, setFilling] = useState(false);
  const [updateRequired, setUpdateRequired] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => { loadAll().then((s) => { setAuth(s.auth); setSettings(s.settings); setA(s.applicant); setReady(true); }); }, []);

  const update = useCallback((next: Applicant) => { setA(next); saveApplicant(next); }, []);

  // Kill switch: block filling on builds older than the server's minimum.
  useEffect(() => {
    if (!settings) return;
    api.health(settings.apiUrl).then((h) => setUpdateRequired(api.versionLt(VERSION, h.minExtensionVersion) ? h.minExtensionVersion : null)).catch(() => {});
  }, [settings?.apiUrl]);

  // Keep the detected portal step fresh (tab switches, navigation, reloads).
  useEffect(() => {
    const refresh = () => detect(adapter).then(setDet).catch(() => setDet(null));
    refresh();
    const t = setInterval(refresh, 1500);
    const onAct = () => refresh();
    chrome.tabs.onActivated.addListener(onAct);
    chrome.tabs.onUpdated.addListener(onAct);
    return () => { clearInterval(t); chrome.tabs.onActivated.removeListener(onAct); chrome.tabs.onUpdated.removeListener(onAct); };
  }, []);

  if (!ready || !settings) return null;
  if (!auth) return <Login settings={settings} onSettings={(s) => { setSettings(s); saveSettings(s); }} onLogin={(x) => { setAuth(x); saveAuth(x); }} />;

  const logout = async () => { await saveAuth(null); await clearApplicant(); setAuth(null); setA(EMPTY_APPLICANT); setResults(null); };
  const handleApiError = (e: unknown) => {
    if (e instanceof api.ApiError && e.status === 401) { saveAuth(null); setAuth(null); setError(`${e.message}. Your applicant data is kept.`); }
    else setError(e instanceof Error ? e.message : String(e));
  };

  const newApplicant = () => {
    if (a.profile && !confirm(`This clears ${a.profile.givenNames ?? ''} ${a.profile.surname ?? ''}'s data. Continue?`)) return;
    update(EMPTY_APPLICANT); setResults(null); setError(null);
  };

  const setImage = async (k: 'front' | 'last', file: Blob | undefined) => {
    if (!file) return;
    setError(null);
    try { update({ ...a, images: { ...a.images, [k]: await compressImage(file) } }); } catch (e) { setError((e as Error).message); }
  };

  const doExtract = async () => {
    if (!a.images.front || !a.images.last) return;
    setBusy('Reading passport…'); setError(null);
    try {
      const r = await api.extract(settings.apiUrl, auth.token, a.images.front, a.images.last, adapter.id);
      update({ ...a, result: r, profile: r.profile, status: r.status, confirmed: [] });
      setResults(null);
    } catch (e) { handleApiError(e); } finally { setBusy(null); }
  };

  const source: FillSource | null = a.profile ? { profile: a.profile, extra: a.extra, defaults: settings.defaults } : null;
  const step = adapter.steps.find((s) => s.key === det?.step) ?? null;
  const stepBlockers = blockers(a, step, source);

  const doFill = async () => {
    if (!det || !step || !source) return;
    stopRef.current = false; setFilling(true);
    const items: FieldResult[] = [];
    setResults({ step: step.key, items: [] });
    const end = await runFill(det.tabId, step, source, (r) => { items.push(r); setResults({ step: step.key, items: [...items] }); }, () => stopRef.current);
    setResults({ step: step.key, items, end });
    setFilling(false);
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

  return (
    <>
      <div class="head">
        <div class="logo">G</div><b>Genie</b><span class="muted">· {adapter.name} · v{VERSION}</span>
        <div class="who">{auth.user.email}<br /><a onClick={() => setShowSettings(!showSettings)}>settings</a> · <a onClick={logout}>log out</a></div>
      </div>
      {a.profile && (
        <div class="applicant">
          <span>Applicant: <b>{a.profile.givenNames} {a.profile.surname ?? ''}</b> · {a.profile.passportNumber}</span>
          <button class="btn small" onClick={newApplicant}>New applicant</button>
        </div>
      )}
      {updateRequired && <div class="banner err">This Genie version is out of date. Update to v{updateRequired} or newer before filling.</div>}
      {error && <div class="banner err">{error} <a onClick={() => setError(null)}>dismiss</a></div>}

      <div class="body">
        {showSettings && <SettingsBox settings={settings} onChange={(s) => { setSettings(s); saveSettings(s); }} onScan={det?.onPortal ? doScan : undefined} />}

        <section>
          <h4>① Passport images</h4>
          {a.result ? (
            <div class="muted">Extracted ✓ <a onClick={() => update({ ...a, result: null, profile: null, status: {}, confirmed: [] })}>re-upload</a></div>
          ) : (
            <>
              <div class="drops">
                <Drop label="Front page" src={a.images.front} onFile={(f) => setImage('front', f)} />
                <Drop label="Last page" src={a.images.last} onFile={(f) => setImage('last', f)} />
              </div>
              {a.images.front && a.images.last && (
                <div class="row" style={{ marginTop: '6px' }}>
                  <button class="btn small" onClick={() => update({ ...a, images: { front: a.images.last, last: a.images.front } })}>⇄ Swap pages</button>
                </div>
              )}
              <button class="btn primary" style={{ width: '100%', marginTop: '10px' }} disabled={!a.images.front || !a.images.last || !!busy} onClick={doExtract}>
                {busy ?? 'Extract details'}
              </button>
            </>
          )}
          {a.result?.warnings.map((w) => <div class="banner warn" style={{ margin: '6px 0 0' }}>{w}</div>)}
        </section>

        {a.profile && (
          <>
            <section>
              <h4>② Check details{' '}
                <span style={{ float: 'right' }}>
                  {counts.flagged > 0 && <span class="pill flagged">{counts.flagged} flagged</span>}{' '}
                  <span class="pill review">{counts.review} review</span>{' '}
                  <span class="pill verified">{counts.verified} verified</span>
                </span>
              </h4>
              {flaggedKeys.length === 0 && <div class="muted">Nothing flagged.</div>}
              {flaggedKeys.map((k) => <Field k={k} a={a} update={update} />)}
              <details open={flaggedKeys.length === 0}>
                <summary class="muted" style={{ cursor: 'pointer', margin: '4px 0' }}>All fields ({otherKeys.length})</summary>
                {otherKeys.map((k) => <Field k={k} a={a} update={update} />)}
              </details>
            </section>

            <section>
              <h4>③ Contact (not on passport)</h4>
              <div class="field"><label class="muted">Applicant email *</label>
                <input class="input" value={a.extra.email} placeholder="name@example.com" onChange={(e) => update({ ...a, extra: { ...a.extra, email: e.currentTarget.value.trim() } })} />
              </div>
              <div class="field"><label class="muted">Applicant phone *</label>
                <div class="row">
                  <select class="input" style={{ width: '90px' }} value={a.extra.phoneCode} onChange={(e) => update({ ...a, extra: { ...a.extra, phoneCode: e.currentTarget.value } })}>
                    {['+91', '+968', '+971', '+92', '+880', '+94', '+977', '+63'].map((c) => <option>{c}</option>)}
                  </select>
                  <input class="input" value={a.extra.phone} placeholder="9876543210" onChange={(e) => update({ ...a, extra: { ...a.extra, phone: e.currentTarget.value.replace(/\D/g, '') } })} />
                </div>
              </div>
            </section>

            <section>
              <details>
                <summary style={{ cursor: 'pointer' }}><b>④ Trip defaults</b> <span class="muted">{[settings.defaults.applying, settings.defaults.lastDest, settings.defaults.residence].join(' / ')}</span></summary>
                {([['applying', 'Visa applying country'], ['lastDest', 'Last destination'], ['residence', 'Current residence']] as const).map(([k, label]) => (
                  <div class="field"><label class="muted">{label}</label>
                    <select class="input" value={settings.defaults[k]} onChange={(e) => { const s = { ...settings, defaults: { ...settings.defaults, [k]: e.currentTarget.value } }; setSettings(s); saveSettings(s); }}>
                      {COUNTRIES.map(([iso, n]) => <option value={iso}>{n}</option>)}
                    </select>
                  </div>
                ))}
                <div class="muted">Saved for this browser. Applies to every applicant.</div>
              </details>
            </section>
          </>
        )}
      </div>

      {a.profile && (
        <div class="footer">
          {!det?.onPortal ? <div class="muted">Open the Oman eVisa portal in this window to fill.</div>
            : !step ? <div class="muted">Portal is open, but this page has nothing Genie fills. Go to “Travel Document Details” or “Additional Details”.</div>
            : (
              <>
                <div class="muted">Portal is on: <b>{step.title}</b></div>
                {det.missing.length > 0 && <div class="banner warn" style={{ margin: '4px 0' }}>Genie may be outdated for this page: {det.missing.length} expected field(s) missing ({det.missing.slice(0, 3).join(', ')}…).</div>}
                {det.dialog && <div class="banner warn" style={{ margin: '4px 0' }}>The portal is showing a message (“{det.dialog}”). Close it first.</div>}
                {stepBlockers.length > 0 && <div class="blockers"><b>Fix before filling:</b>{stepBlockers.map((b) => <div>• {b}</div>)}</div>}
                <div class="row">
                  <button class="btn primary" style={{ flex: 1 }} disabled={filling || stepBlockers.length > 0 || !!updateRequired || !!det.dialog} onClick={doFill}>
                    {filling ? 'Filling…' : `Fill: ${step.title}`}
                  </button>
                  {filling && <button class="btn danger" onClick={() => { stopRef.current = true; }}>Stop</button>}
                </div>
                <div class="muted" style={{ marginTop: '4px' }}>Genie never clicks Next. Check the page, then press Next yourself.</div>
              </>
            )}
          {results && (
            <ul class="results">
              {results.items.map((r) => <li>{r.outcome === 'filled' ? '✅' : r.outcome === 'skipped' ? '➖' : '⚠️'} <b>{r.label}</b> <span class="muted">{r.detail}</span></li>)}
              {results.end === 'reloaded' && <li>⚠️ <b>Page reloaded</b> <span class="muted">stopped. Press Fill again (safe: it overwrites).</span></li>}
              {results.end === 'stopped' && <li>⏹ <b>Stopped</b></li>}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

function Field({ k, a, update }: { k: ProfileKey; a: Applicant; update: (x: Applicant) => void }) {
  const s = effectiveStatus(a, k);
  const raw = a.profile![k];
  const shown = raw == null ? '' : /^date/.test(k) ? isoToDmy(String(raw)) : String(raw);
  const pillText = { verified: '✓ verified', review: '● review', flagged: '✕ flagged', ok: '✓ ok' };
  return (
    <div class="field">
      <div class="top"><label class="muted">{FIELD_LABELS[k]}</label>{s && <span class={`pill ${s.status}`} title={s.reason}>{pillText[s.status]}</span>}</div>
      {k === 'maritalStatus' ? (
        <select class="input" value={shown || 'Single'} onChange={(e) => update(applyEdit(a, k, e.currentTarget.value))}><option>Single</option><option>Married</option></select>
      ) : k === 'sex' ? (
        <select class="input" value={shown} onChange={(e) => update(applyEdit(a, k, e.currentTarget.value))}><option value="">—</option><option value="M">M</option><option value="F">F</option><option value="X">X</option></select>
      ) : (
        <input class="input" value={shown} placeholder={/^date/.test(k) ? 'DD-MM-YYYY' : ['nationality', 'issuingCountry', 'countryOfBirth'].includes(k) ? 'ISO3, e.g. IND' : '—'}
          onChange={(e) => update(applyEdit(a, k, e.currentTarget.value))} />
      )}
      {s?.status === 'flagged' ? (
        <>
          <div class="reason bad">{s.reason}</div>
          <div class="row" style={{ marginTop: '3px', flexWrap: 'wrap' }}>
            {k === 'surname' && !a.profile!.surname && (
              <>
                <button class="btn small" onClick={() => update(surnameChoice(a, 'last-given'))}>Use last given name</button>
                <button class="btn small" onClick={() => update(surnameChoice(a, 'repeat'))}>Repeat given names</button>
              </>
            )}
            {!(k === 'surname' && !a.profile!.surname) && <button class="btn small" onClick={() => update({ ...a, confirmed: [...a.confirmed, k] })}>Confirm as is</button>}
          </div>
        </>
      ) : s && <div class="reason">{s.reason}</div>}
    </div>
  );
}

function Drop({ label, src, onFile }: { label: string; src: string | null; onFile: (f: Blob | undefined) => void }) {
  return (
    <label class={`drop ${src ? 'has' : ''}`} tabIndex={0}
      onPaste={(e) => onFile([...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile() ?? undefined)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer?.files[0]); }}>
      {src ? <img src={src} alt={label} /> : <div><b>{label}</b><div class="muted">drop · browse · click + Ctrl+V<br />JPG / PNG / WebP</div></div>}
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => onFile(e.currentTarget.files?.[0])} />
    </label>
  );
}

function Login({ settings, onLogin, onSettings }: { settings: Settings; onLogin: (a: Auth) => void; onSettings: (s: Settings) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { onLogin(await api.login(settings.apiUrl, email, password)); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <form class="login" onSubmit={submit}>
      <div class="row" style={{ marginBottom: '12px' }}><div class="logo">G</div><b style={{ fontSize: '16px' }}>Genie</b><span class="muted">by Galamane</span></div>
      <input class="input" style={{ marginBottom: '8px' }} type="email" placeholder="Email" value={email} onInput={(e) => setEmail(e.currentTarget.value)} required />
      <input class="input" style={{ marginBottom: '12px' }} type="password" placeholder="Password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required />
      {err && <div class="banner err" style={{ margin: '0 0 8px' }}>{err}</div>}
      <button class="btn primary" style={{ width: '100%' }} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <details style={{ marginTop: '16px' }}>
        <summary class="muted" style={{ cursor: 'pointer' }}>Server</summary>
        <input class="input" value={settings.apiUrl} onChange={(e) => onSettings({ ...settings, apiUrl: e.currentTarget.value.trim() })} />
      </details>
    </form>
  );
}

function SettingsBox({ settings, onChange, onScan }: { settings: Settings; onChange: (s: Settings) => void; onScan?: () => void }) {
  return (
    <section style={{ border: '1px solid #eee', borderRadius: '8px', padding: '8px' }}>
      <h4>Settings</h4>
      <label class="muted">Server URL</label>
      <input class="input" value={settings.apiUrl} onChange={(e) => onChange({ ...settings, apiUrl: e.currentTarget.value.trim() })} />
      {onScan && <div style={{ marginTop: '8px' }}><button class="btn small" onClick={onScan}>Scan page fields (copy for support)</button></div>}
    </section>
  );
}
