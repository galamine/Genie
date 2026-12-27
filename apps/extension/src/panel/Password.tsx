import { goodPassword, PASSWORD_MIN } from '@genie/profile';
import { useState } from 'preact/hooks';
import * as api from './api';
import { GenieError, toGenieError } from './errors';
import { Icon } from './icons';
import { ErrorCard } from './ui';

const EMPTY = { current: '', next: '', again: '' };

export function PasswordCard({ apiUrl, token, email, onChanged }: { apiUrl: string; token: string; email: string; onChanged: (token: string) => void }) {
  const [f, setF] = useState(EMPTY);
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [err, setErr] = useState<GenieError | null>(null);
  const save = async (e: Event) => {
    e.preventDefault(); setErr(null); setState('busy');
    try {
      if (f.next !== f.again) throw new GenieError('PASSWORD_MISMATCH');
      if (!goodPassword(f.next, email) || f.next === f.current) throw new GenieError('PASSWORD_WEAK');
      onChanged((await api.changePassword(apiUrl, token, f.current, f.next)).token);
      setF(EMPTY); setState('saved');
    } catch (x) { setErr(toGenieError(x)); setState('idle'); }
  };
  const field = (k: keyof typeof EMPTY, label: string, autoComplete: string) => (
    <div class="field"><label for={`pw-${k}`}>{label}</label>
      <input id={`pw-${k}`} type="password" autoComplete={autoComplete} required maxLength={72} value={f[k]} onInput={(e) => { setF({ ...f, [k]: e.currentTarget.value }); setState('idle'); }} />
    </div>
  );
  return (
    <details class="card" style={{ marginTop: '8px' }}>
      <summary class="card-head" style={{ padding: '10px' }}><Icon name="lock" /><span class="grow">Change password</span><Icon name="chevron" /></summary>
      <form class="list" style={{ padding: '6px 6px 10px' }} onSubmit={save}>
        {field('current', 'Current password', 'current-password')}
        {field('next', `New password (at least ${PASSWORD_MIN} characters)`, 'new-password')}
        {field('again', 'New password again', 'new-password')}
        {err && <ErrorCard error={err} />}
        <div style={{ margin: '10px 6px 0' }}><button class="btn btn-primary btn-sm" disabled={state === 'busy'}>{state === 'busy' ? 'Saving…' : 'Change password'}</button></div>
        <p class="tiny" role="status" style={{ margin: '8px 6px 0' }}>{state === 'saved' ? 'Password changed. Other devices are signed out.' : 'Other devices will be signed out.'}</p>
      </form>
    </details>
  );
}
