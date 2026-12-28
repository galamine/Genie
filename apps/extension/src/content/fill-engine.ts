/**
 * DOM fill engine: runs inside the portal page (content script). Fills ONE field per call so the
 * side panel can orchestrate, stop, and survive reloads. Pure DOM, no chrome.* APIs: testable with Playwright.
 */
import type { FieldResult, FieldSpec, MatchKind } from '../portals/types';

export interface FillRequest { id: string; label: string; kind: MatchKind; value: string; maxLength?: number; allowed?: string }

const PHONE_ISO: Record<string, string> = { '+91': 'IND', '+968': 'OMN', '+971': 'ARE', '+92': 'PAK', '+880': 'BGD', '+94': 'LKA', '+977': 'NPL', '+63': 'PHL' };

/** Brand moment on the portal: a gold ring that settles to a quiet one, so the operator sees what Genie filled. */
function glow(el: HTMLElement) {
  el.style.transition = 'box-shadow .6s ease';
  el.style.boxShadow = '0 0 0 3px rgba(233,185,73,.85)';
  setTimeout(() => { el.style.boxShadow = '0 0 0 2px rgba(233,185,73,.35)'; }, 900);
}

function fire(el: HTMLElement) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
}

/** A visible jQuery UI dialog (portal warning / notice) blocks filling. They are position: fixed, so offsetParent is always null. */
export function visibleDialog(doc: Document = document): string | null {
  const d = [...doc.querySelectorAll<HTMLElement>('.ui-dialog')].find((x) => x.getClientRects().length > 0);
  return d ? (d.querySelector('.ui-dialog-title')?.textContent?.trim() || 'Portal message') : null;
}

export function sanitize(value: string, spec: Pick<FillRequest, 'allowed' | 'maxLength'>): { value: string; removed: string; tooLong: boolean } {
  let v = value.replace(/\s+/g, ' ').trim();
  let removed = '';
  if (spec.allowed) {
    const bad = new RegExp(`[^${spec.allowed}]`, 'g');
    removed = [...new Set(v.match(bad) ?? [])].join('');
    v = v.replace(bad, ' ').replace(/\s+/g, ' ').trim();
  }
  const tooLong = !!spec.maxLength && v.length > spec.maxLength;
  return { value: v, removed, tooLong };
}

export function fillField(req: FillRequest, doc: Document = document): FieldResult {
  const base = { id: req.id, label: req.label };
  if (!req.value) return { ...base, outcome: 'skipped', detail: 'no value, left as is' };
  const el = doc.getElementById(req.id) as HTMLInputElement | HTMLSelectElement | null;
  if (!el) return { ...base, outcome: 'not_found', detail: 'field not on this page' };
  const dialog = visibleDialog(doc);
  if (dialog) return { ...base, outcome: 'rejected', detail: `portal is showing “${dialog}”` };

  if (req.kind === 'phone-code') return fillPhoneCode(req, el as HTMLInputElement, doc);

  if (el instanceof HTMLSelectElement) {
    if (el.disabled) return compareOnly(req, el);
    const opts = [...el.options];
    const json = (o: HTMLOptionElement) => { try { return JSON.parse(o.value); } catch { return null; } };
    let match: HTMLOptionElement | undefined;
    if (req.kind === 'country-json') match = opts.find((o) => json(o)?.countryISO3 === req.value);
    else if (req.kind === 'doctype-json') match = opts.find((o) => json(o)?.code === req.value);
    else match = opts.find((o) => o.value === req.value) ?? opts.find((o) => o.text.trim().toLowerCase() === req.value.toLowerCase());
    if (!match) return { ...base, outcome: 'no_option', detail: `no option for “${req.value}”` };
    el.value = match.value;
    fire(el);
    if (el.value !== match.value) return { ...base, outcome: 'rejected', detail: 'portal reset the value' };
    glow(el);
    return { ...base, outcome: 'filled', detail: match.text.trim() };
  }

  if (el.readOnly || el.disabled) return compareOnly(req, el);
  const s = req.kind === 'date' ? { value: req.value, removed: '', tooLong: false } : sanitize(req.value, req);
  if (s.tooLong) return { ...base, outcome: 'rejected', detail: `too long for portal (max ${req.maxLength}): shorten it in Genie` };
  el.focus();
  el.value = s.value;
  fire(el);
  if (el.value !== s.value) return { ...base, outcome: 'rejected', detail: `portal changed it to “${el.value}”` };
  glow(el);
  return { ...base, outcome: 'filled', detail: s.removed ? `${s.value} (removed “${s.removed}”)` : s.value };
}

function compareOnly(req: FillRequest, el: HTMLInputElement | HTMLSelectElement): FieldResult {
  const shown = el instanceof HTMLSelectElement ? el.options[el.selectedIndex]?.text.trim() ?? '' : el.value;
  return { id: req.id, label: req.label, outcome: 'skipped', detail: `locked by portal (shows “${shown}”)` };
}

function fillPhoneCode(req: FillRequest, selector: HTMLInputElement, doc: Document): FieldResult {
  const base = { id: req.id, label: req.label };
  const iso = PHONE_ISO[req.value];
  const li = (iso && doc.querySelector<HTMLElement>(`li.country[data-country-code="${iso}"]`))
    || [...doc.querySelectorAll<HTMLElement>('li.country')].find((x) => x.querySelector('.countryTelCode')?.textContent?.trim() === req.value);
  if (li) li.click(); // let the portal's own widget update the flag + selector
  if (selector.value.trim() !== req.value) {
    selector.value = req.value; // fallback: the portal builds "<code>-<number>" from this on Next
    fire(selector);
  }
  if (selector.value.trim() !== req.value) return { ...base, outcome: 'rejected', detail: `code stayed ${selector.value}` };
  return { ...base, outcome: 'filled', detail: req.value };
}

/** Which adapter step is on screen: by presence of key field ids (language-independent). */
export function detectStep(steps: { key: string; detectIds: string[] }[], doc: Document = document): string | null {
  return steps.find((s) => s.detectIds.every((id) => doc.getElementById(id)))?.key ?? null;
}

/** Ids the adapter expects on this step but the page lacks: "Genie may be outdated" warning. */
export function missingIds(fields: Pick<FieldSpec, 'id'>[], doc: Document = document): string[] {
  return fields.map((f) => f.id).filter((id) => !doc.getElementById(id));
}

/** Debug: dump every form control on the page (for fixing adapters during screen share). */
export function scanPage(doc: Document = document) {
  return [...doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select,textarea')]
    .filter((e) => e.type !== 'hidden')
    .map((e) => ({
      tag: e.tagName.toLowerCase(), type: (e as HTMLInputElement).type, id: e.id, name: e.name,
      label: (e.id && doc.querySelector(`label[for="${e.id}"]`)?.textContent?.replace(/\s+/g, ' ').trim())
        || e.closest('.form-group')?.querySelector('label')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      options: e instanceof HTMLSelectElement ? e.options.length : undefined,
      disabled: e.disabled || undefined, readOnly: (e as HTMLInputElement).readOnly || undefined,
    }));
}
