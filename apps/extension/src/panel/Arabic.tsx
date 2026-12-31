/** The Arabic for the portal's "(only in arabic)" fields. Suggested by the reading; used only after the operator ticks it. */
import { ARABIC_KEYS, cleanArabic, FIELD_LABELS, NO_ARABIC, type ArabicKey } from '@genie/profile';
import { approvedArabic, arabicKey } from './logic';
import type { Applicant } from './store';

export function ArabicCard({ a, update }: { a: Applicant; update: (x: Applicant) => void }) {
  const names = a.arabic ?? NO_ARABIC, ok = !!approvedArabic(a);
  const edit = (k: ArabicKey, input: HTMLInputElement) => {
    const value = cleanArabic(input.value);
    input.value = value ?? ''; // also when nothing changed: what is shown is what will be filled
    update({ ...a, arabic: { ...names, [k]: value } });
  };
  return (
    <section class="section">
      <div class="card arabic">
        <div class="card-head">Arabic for the portal<span class={`chip ${ok ? 'chip-ok' : 'chip-warn'}`}>{ok ? 'Checked' : 'Check'}</span></div>
        <div class="list">
          {ARABIC_KEYS.map((k) => (
            <div class="item"><span class="k">{FIELD_LABELS[k]}</span>
              <span class="v"><input aria-label={`${FIELD_LABELS[k]} in Arabic`} dir="rtl" lang="ar" value={names[k] ?? ''} placeholder={a.profile?.[k] ?? ''} onChange={(e) => edit(k, e.currentTarget)} /></span>
            </div>
          ))}
        </div>
        <label class="approve"><input type="checkbox" checked={ok} disabled={!ARABIC_KEYS.some((k) => names[k])} onChange={(e) => update({ ...a, arabicOk: e.currentTarget.checked ? arabicKey(a) : undefined })} />The Arabic spelling is correct</label>
        <p class="tiny">These are suggestions. Until you tick the box, and for any empty line, Genie fills the Latin text.</p>
      </div>
    </section>
  );
}
