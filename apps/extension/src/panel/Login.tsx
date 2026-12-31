/** Signed-out screens: sign in, and sign up with an invite code. */
import { PASSWORD_MIN } from '@genie/profile';
import { useState } from 'preact/hooks';
import * as api from './api';
import { GenieError, toGenieError } from './errors';
import { SparkGlyph, Wordmark } from './icons';
import type { Auth, Settings } from './store';
import { ErrorCard, VERSION } from './ui';

interface Props { notice: GenieError | null; settings: Settings; onLogin: (a: Auth) => void; onSettings: (s: Settings) => void }

const Brand = () => <div class="row"><Wordmark height={48} /></div>;

export function Login(props: Props) {
  const { settings, onLogin, onSettings } = props;
  const [signup, setSignup] = useState(false);
  const [reset, setReset] = useState<'no' | 'open' | 'done'>('no');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<GenieError | null>(props.notice);
  const [busy, setBusy] = useState(false);
  if (signup) return <Signup apiUrl={settings.apiUrl} onLogin={onLogin} onBack={() => setSignup(false)} />;

  if (reset === 'open') return <Reset apiUrl={settings.apiUrl} onBack={() => setReset('no')} onDone={(who) => { setEmail(who); setPassword(''); setErr(null); setReset('done'); }} />;

  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr(null); setReset('no');
    try { onLogin(await api.login(settings.apiUrl, email, password)); } catch (x) { setErr(toGenieError(x)); } finally { setBusy(false); }
  };
  return (
    <form class="login" onSubmit={submit}>
      <Brand />
      <div>
        <h1>Welcome back</h1>
        <p class="muted" style={{ margin: 0 }}>Read a passport once. Fill the visa form in seconds.</p>
      </div>
      <div class="field" style={{ marginTop: '14px' }}><label for="le">Email</label><input id="le" type="email" autoComplete="username" value={email} onInput={(e) => setEmail(e.currentTarget.value)} required /></div>
      <div class="field"><label for="lp">Password</label><input id="lp" type="password" autoComplete="current-password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required /></div>
      {err && <ErrorCard error={err} />}
      {reset === 'done' && <p class="tiny" role="status">Password changed. Sign in with the new one.</p>}
      <button class="btn btn-primary btn-block" style={{ marginTop: '6px' }} disabled={busy}><span class="spark"><SparkGlyph /></span>{busy ? 'Signing in…' : 'Sign in'}</button>
      <button type="button" class="link" style={{ padding: '8px', alignSelf: 'center' }} onClick={() => { setErr(null); setSignup(true); }}>Have an invite code? Sign up</button>
      <button type="button" class="link" style={{ alignSelf: 'center' }} onClick={() => setReset('open')}>Forgot password?</button>
      <details class="foot">
        <summary class="tiny">Server · {settings.apiUrl.replace(/^https?:\/\//, '')}</summary>
        <div class="field" style={{ marginTop: '6px' }}><input aria-label="Server URL" value={settings.apiUrl} onChange={(e) => onSettings({ ...settings, apiUrl: e.currentTarget.value.trim() })} /></div>
      </details>
      <p class="tiny" style={{ textAlign: 'center', margin: 0 }}>by Galamane · v{VERSION}</p>
    </form>
  );
}

/** A code from an admin sets a new password. No email is sent. */
function Reset({ apiUrl, onBack, onDone }: { apiUrl: string; onBack: () => void; onDone: (email: string) => void }) {
  const [f, setF] = useState({ code: '', next: '', again: '' });
  const [err, setErr] = useState<GenieError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (f.next !== f.again) throw new GenieError('PASSWORD_MISMATCH');
      onDone((await api.resetPassword(apiUrl, f.code, f.next)).email);
    } catch (x) { setErr(toGenieError(x)); setBusy(false); }
  };
  const field = (k: keyof typeof f, label: string, more: Record<string, unknown>) => (
    <div class="field"><label for={`rs-${k}`}>{label}</label><input id={`rs-${k}`} value={f[k]} required onInput={(e) => setF({ ...f, [k]: e.currentTarget.value })} {...more} /></div>
  );
  const secret = { type: 'password', autoComplete: 'new-password', minLength: PASSWORD_MIN, maxLength: 72 };
  return (
    <form class="login" onSubmit={submit}>
      <Brand />
      <div>
        <h1>New password</h1>
        <p class="muted" style={{ margin: 0 }}>Ask your company admin or Galamane for a reset code.</p>
      </div>
      {field('code', 'Reset code', { class: 'code', maxLength: 20, placeholder: 'XXXX-XXXX-XXXX', autoComplete: 'off', spellcheck: false })}
      {field('next', `New password (at least ${PASSWORD_MIN} characters)`, secret)}
      {field('again', 'New password again', secret)}
      {err && <ErrorCard error={err} />}
      <button class="btn btn-primary btn-block" style={{ marginTop: '6px' }} disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      <button type="button" class="link" style={{ padding: '8px', alignSelf: 'center' }} onClick={onBack}>Back to sign in</button>
    </form>
  );
}

/** The code decides what comes next: join an existing company, or set up a new one. */
function Signup({ apiUrl, onLogin, onBack }: { apiUrl: string; onLogin: (a: Auth) => void; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState<{ company: string | null } | null>(null);
  const [me, setMe] = useState({ name: '', email: '', password: '' });
  const [company, setCompany] = useState('');
  const [err, setErr] = useState<GenieError | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (!joining) setJoining(await api.checkInvite(apiUrl, code));
      else onLogin(await api.signup(apiUrl, { code, ...me, company: joining.company ? undefined : { name: company } }));
    } catch (x) {
      const error = toGenieError(x);
      if (error.code === 'INVITE_INVALID') setJoining(null);
      setErr(error);
    } finally { setBusy(false); }
  };
  const mine = (k: keyof typeof me, label: string, more: Record<string, unknown>) => (
    <div class="field"><label for={`su-${k}`}>{label}</label><input id={`su-${k}`} value={me[k]} required onInput={(e) => setMe({ ...me, [k]: e.currentTarget.value })} {...more} /></div>
  );
  return (
    <form class="login" onSubmit={submit}>
      <Brand />
      <div>
        <h1>{!joining ? 'Sign up' : joining.company ? `Join ${joining.company}` : 'Create your account'}</h1>
        <p class="muted" style={{ margin: 0 }}>{!joining ? 'Enter the invite code Galamane or your company gave you.' : joining.company ? 'Create your own login.' : 'You are the first person from your company, so you will be its admin.'}</p>
      </div>
      {!joining ? (
        <div class="field" style={{ marginTop: '14px' }}><label for="su-code">Invite code</label>
          <input id="su-code" class="code" value={code} required maxLength={20} placeholder="XXXX-XXXX-XXXX" autoComplete="off" spellcheck={false} onInput={(e) => setCode(e.currentTarget.value.toUpperCase())} />
        </div>
      ) : (
        <>
          {!joining.company && <div class="field" style={{ marginTop: '14px' }}><label for="su-company">Company name</label>
            <input id="su-company" value={company} required pattern=".*\S.*" maxLength={120} autoComplete="organization" onInput={(e) => setCompany(e.currentTarget.value)} />
          </div>}
          {mine('name', 'Your name', { autoComplete: 'name', maxLength: 120 })}
          {mine('email', 'Email', { type: 'email', autoComplete: 'username' })}
          {mine('password', `Password (at least ${PASSWORD_MIN} characters)`, { type: 'password', autoComplete: 'new-password', minLength: PASSWORD_MIN, maxLength: 72 })}
        </>
      )}
      {err && <ErrorCard error={err} />}
      <button class="btn btn-primary btn-block" style={{ marginTop: '6px' }} disabled={busy}>{busy ? 'One moment…' : joining ? 'Create account' : 'Continue'}</button>
      <button type="button" class="link" style={{ padding: '8px', alignSelf: 'center' }} onClick={onBack}>Back to sign in</button>
    </form>
  );
}
