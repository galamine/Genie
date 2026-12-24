import { dmyToIso, FIELD_LABELS, type ProfileKey } from '@genie/profile';
import { sanitize } from '../content/fill-engine';
import { requiredExtras } from '../portals/oman-evisa';
import type { FillSource, StepSpec } from '../portals/types';
import type { Applicant } from './store';

export type UiStatus = 'verified' | 'review' | 'flagged' | 'ok';

export function effectiveStatus(a: Applicant, key: string): { status: UiStatus; reason: string } | null {
  const s = a.status[key];
  if (!s) return null;
  if (s.status === 'flagged' && a.confirmed.includes(key)) return { status: 'ok', reason: 'Confirmed by operator' };
  return s as { status: UiStatus; reason: string };
}

/** Everything that must be fixed before "Fill" is allowed for this step. */
export function blockers(a: Applicant, step: StepSpec | null, source: FillSource | null): string[] {
  if (!a.profile || !source) return ['Extract a passport first'];
  const out: string[] = [];
  for (const key of Object.keys(a.status)) {
    const s = effectiveStatus(a, key);
    if (s?.status === 'flagged') out.push(`${FIELD_LABELS[key as ProfileKey] ?? key}: ${s.reason}`);
  }
  if (step?.key === '2') {
    if (!requiredExtras.email.test(a.extra.email)) out.push('Applicant email: required (name@example.com)');
    if (!requiredExtras.phone.test(a.extra.phone)) out.push('Applicant phone: required, 7–12 digits, no country code');
    if (!a.profile.motherName) out.push("Mother's name: required");
  }
  for (const f of step?.fields ?? []) {
    const v = f.value(source);
    if (f.maxLength && sanitize(v, f).value.length > f.maxLength) out.push(`${f.label}: too long for the portal (max ${f.maxLength})`);
  }
  return out;
}

/** Apply an operator edit. Dates are edited as DD-MM-YYYY. Returns the updated applicant. */
export function applyEdit(a: Applicant, key: ProfileKey, input: string): Applicant {
  const profile = { ...a.profile! };
  const status = { ...a.status };
  const raw = input.trim();
  if (/^date/.test(key)) {
    const iso = raw === '' ? null : dmyToIso(raw);
    if (raw !== '' && !iso) {
      status[key] = { status: 'flagged', reason: 'Use DD-MM-YYYY' };
      return { ...a, status };
    }
    (profile as Record<string, unknown>)[key] = iso;
  } else if (key === 'maritalStatus') {
    profile.maritalStatus = raw === 'Married' ? 'Married' : 'Single';
  } else if (key === 'sex') {
    profile.sex = (['M', 'F', 'X'].includes(raw.toUpperCase()) ? raw.toUpperCase() : null) as 'M' | 'F' | 'X' | null;
  } else if (['nationality', 'issuingCountry', 'countryOfBirth'].includes(key)) {
    const c = raw.toUpperCase();
    (profile as Record<string, unknown>)[key] = /^[A-Z]{3}$/.test(c) ? c : null;
  } else {
    (profile as Record<string, unknown>)[key] = raw === '' ? null : raw.toUpperCase().replace(/\s+/g, ' ');
  }
  const empty = (profile as Record<string, unknown>)[key] == null;
  const required = ['surname', 'givenNames', 'passportNumber', 'dateOfBirth', 'dateOfExpiry', 'dateOfIssue', 'placeOfBirth', 'placeOfIssue', 'motherName', 'nationality', 'countryOfBirth', 'sex'];
  status[key] = empty && required.includes(key) && key !== 'surname'
    ? { status: 'flagged', reason: 'Required: type it in' }
    : { status: 'ok', reason: 'Edited by operator' };
  return { ...a, profile, status, confirmed: a.confirmed.filter((k) => k !== key) };
}

/** Empty-surname quick choices. */
export function surnameChoice(a: Applicant, how: 'last-given' | 'repeat'): Applicant {
  const p = { ...a.profile! };
  const given = (p.givenNames ?? '').trim();
  if (how === 'last-given') {
    const parts = given.split(/\s+/);
    if (parts.length < 2) return a;
    p.surname = parts.pop()!;
    p.givenNames = parts.join(' ');
  } else p.surname = given;
  const reason = how === 'last-given' ? 'Last given name used as Family Name' : 'Given names repeated as Family Name';
  return { ...a, profile: p, status: { ...a.status, surname: { status: 'ok', reason } } };
}
