/** Small pieces shared by the panel's screens. */
import { ERRORS } from '@genie/profile';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { errorReport, type GenieError } from './errors';
import { Icon } from './icons';

export const VERSION = chrome.runtime.getManifest().version;
export const COUNTRIES: [string, string][] = [['OMN', 'Oman'], ['IND', 'India'], ['ARE', 'United Arab Emirates'], ['SAU', 'Saudi Arabia'], ['QAT', 'Qatar'], ['KWT', 'Kuwait'], ['BHR', 'Bahrain'], ['PAK', 'Pakistan'], ['BGD', 'Bangladesh'], ['LKA', 'Sri Lanka'], ['NPL', 'Nepal'], ['PHL', 'Philippines'], ['GBR', 'United Kingdom'], ['USA', 'United States']];
export const PHONE_CODES = ['+91', '+968', '+971', '+92', '+880', '+94', '+977', '+63'];
export const countryName = (iso: string | null) => COUNTRIES.find(([c]) => c === iso)?.[1] ?? iso ?? '—';

export function ErrorCard({ error, onClose, onRetry }: { error: GenieError; onClose?: () => void; onRetry?: () => void }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  useEffect(() => setCopied(null), [error]);
  const info = ERRORS[error.code];
  const copy = () => navigator.clipboard.writeText(errorReport(error, VERSION)).then(() => setCopied('yes'), () => setCopied('no'));
  return (
    <div class="error-card" role="alert">
      <div class="t"><Icon name="alert" size={16} /><span class="grow">{info.title}</span>
        {onClose && <button type="button" class="x" aria-label="Dismiss" onClick={onClose}><Icon name="x" size={14} /></button>}
      </div>
      <p>{info.help}</p>
      <div class="row">
        {info.action === 'retry' && onRetry && <button type="button" class="btn btn-primary btn-sm" onClick={onRetry}><Icon name="refresh" size={13} />Try again</button>}
        <button type="button" class="btn btn-light btn-sm" onClick={copy}><Icon name={copied === 'yes' ? 'check' : 'copy'} size={13} />{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : 'Copy details'}</button>
        <span class="grow" />{error.ref && <span class="ref">Ref {error.ref}</span>}
      </div>
    </div>
  );
}

/** Native modal dialog: traps focus, closes on Esc or a click outside. */
export function Modal({ title, children, onClose }: { title: string; children: ComponentChildren; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} class="modal" aria-labelledby="modal-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div class="modal-body"><h2 id="modal-title">{title}</h2>{children}</div>
    </dialog>
  );
}

export function Banner({ kind, children, onClose }: { kind: 'bad' | 'warn' | 'ok'; children: ComponentChildren; onClose?: () => void }) {
  return (
    <div class={`banner banner-${kind}`} role={kind === 'bad' ? 'alert' : kind === 'ok' ? 'status' : undefined}>
      <Icon name={kind === 'ok' ? 'check' : 'alert'} size={15} /><span>{children}</span>
      {onClose && <button class="x" aria-label="Dismiss" onClick={onClose}><Icon name="x" size={14} /></button>}
    </div>
  );
}
