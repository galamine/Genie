/**
 * The "Genie is reading" moment: a scan over the operator's own photos, then the real fields dropping in.
 * The API sends one reply at the end, so while waiting this never claims progress, a percentage or a check.
 */
import { useEffect, useState } from 'preact/hooks';
import { Icon, SparkGlyph } from './icons';

export interface RevealRow { label: string; value: string; word: string; icon: 'check' | 'alert' | 'minus'; cls: string }

const STAGGER_MS = 160;
const HOLD_MS = 1400;
const SLOW_MS = 12_000;

export function Reading({ images }: { images: { front: string | null; last: string | null } }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), SLOW_MS); return () => clearTimeout(t); }, []);
  return (
    <section class="reading">
      <div class={`scan ${images.last ? '' : 'one'}`} aria-hidden="true">
        {[images.front, images.last].map((src) => src && <img src={src} alt="" />)}
        <span class="beam" />
      </div>
      <div class="reading-status" role="status">
        <span class="pulse"><SparkGlyph size={20} /></span>
        <div>
          <div class="reading-title">Reading your passport</div>
          <div class="reading-sub">{slow ? 'Still working. This can take up to a minute.' : images.last ? 'Genie is looking at both pages.' : 'Genie is looking at the front page.'}</div>
        </div>
      </div>
    </section>
  );
}

export function Reveal({ rows, summary, onDone }: { rows: RevealRow[]; summary: string; onDone: () => void }) {
  // Runs once: the panel re-renders every 1.5 s while it watches the portal tab, which must not restart the timer.
  useEffect(() => { const t = setTimeout(onDone, rows.length * STAGGER_MS + HOLD_MS); return () => clearTimeout(t); }, []);
  return (
    <section class="reading reveal" onClick={onDone}>
      <ul>
        {rows.map((r, i) => (
          <li style={{ animationDelay: `${i * STAGGER_MS}ms` }}>
            <span class="k">{r.label}</span><span class="v">{r.value}</span>
            <span class={`w ${r.cls}`}><Icon name={r.icon} size={12} stroke-width="2.6" />{r.word}</span>
          </li>
        ))}
      </ul>
      <div class="reveal-end" style={{ animationDelay: `${rows.length * STAGGER_MS}ms` }}>
        <span class="glyph"><SparkGlyph size={16} /></span><span class="grow" role="status">{summary}</span>
        <button type="button" class="btn btn-sm">Continue</button>
      </div>
    </section>
  );
}
