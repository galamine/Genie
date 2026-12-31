import { ARABIC_KEYS, dateProblem, dmyToIso, FIELD_LABELS, needsArabic, type ArabicNames, type ProfileKey } from '@genie/profile';
import { sanitize } from '../content/fill-engine';
import { omanEvisa, requiredExtras } from '../portals/oman-evisa';
import type { FillSource, StepSpec } from '../portals/types';
import type { Applicant, PageFill } from './store';

export type UiStatus = 'verified' | 'review' | 'flagged' | 'ok';

/** "Confirm as is" needs a value to confirm: an empty field would be skipped on the portal. */
export const canConfirm = (a: Applicant, key: string) => a.profile?.[key as ProfileKey] != null;

export function effectiveStatus(a: Applicant, key: string): { status: UiStatus; reason: string } | null {
  const s = a.status[key];
  if (!s) return null;
  if (s.status === 'flagged' && a.confirmed.includes(key) && canConfirm(a, key)) return { status: 'ok', reason: 'Confirmed by operator' };
  return s as { status: UiStatus; reason: string };
}

export const flaggedCount = (a: Applicant) => Object.keys(a.status).filter((k) => effectiveStatus(a, k)?.status === 'flagged').length;
export const contactReady = (a: Applicant) => requiredExtras.email.test(a.extra.email) && requiredExtras.phone.test(a.extra.phone);

/** The names in both scripts. An edit to either one makes a new key, so an approval never covers something else. */
export const arabicKey = (a: Applicant) => JSON.stringify(ARABIC_KEYS.map((k) => [a.profile?.[k] ?? null, a.arabic?.[k] ?? null]));
/** The Arabic to fill: only for passports that need it, and only what the operator approved. */
export const approvedArabic = (a: Applicant): ArabicNames | null => (a.arabic && needsArabic(a.profile?.nationality) && a.arabicOk === arabicKey(a) ? a.arabic : null);

/** There are suggestions nobody has approved yet. */
const arabicOpen = (a: Applicant) => needsArabic(a.profile?.nationality) && !approvedArabic(a) && ARABIC_KEYS.some((k) => a.arabic?.[k]);

export type View = 0 | 1 | 2; // Passport, Check, Fill
/** The step to open on: the first one with something left to do. */
export const startView = (a: Applicant): View => (!a.result ? 0 : flaggedCount(a) > 0 || !contactReady(a) || arabicOpen(a) ? 1 : 2);

/** What a page would be filled with now. Compared with a past fill to notice later edits. */
export const pageValues = (step: StepSpec, source: FillSource) => JSON.stringify([...step.fields, ...(step.docs ?? [])].map((f) => f.value(source)));

export type PageState = 'todo' | 'filled' | 'problems' | 'changed';
export function pageState(fill: PageFill | undefined, valuesNow: string): PageState {
  if (!fill) return 'todo';
  if (fill.values !== valuesNow) return 'changed';
  return fill.end === 'done' && fill.items.every((i) => i.outcome === 'filled') ? 'filled' : 'problems';
}

/** Genie filled the field that makes this a real application (the passport number). */
export function portalStarted(a: Applicant): boolean {
  const { step, field } = omanEvisa.startedBy;
  return !!a.fills?.[step]?.items.some((i) => i.id === field && i.outcome === 'filled');
}

/** Where this applicant is in the company's passport log. 'missing' = the read could not be added to it. */
export function logStage(a: Applicant): 'billed' | 'missing' | 'read' | 'unbilled' {
  const logged = a.result?.passenger;
  if (a.charge || logged?.billed) return 'billed';
  if (!logged) return 'missing';
  // A server from before this status sends no `filled`: there, every read is Not billed.
  return logged.filled !== false || a.fillLogged || portalStarted(a) ? 'unbilled' : 'read';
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
export function applyEdit(a: Applicant, key: ProfileKey, input: string, today = new Date()): Applicant {
  const profile = { ...a.profile! };
  const status = { ...a.status };
  const raw = input.trim();
  if (/^date/.test(key)) {
    const iso = raw === '' ? null : dmyToIso(raw);
    (profile as Record<string, unknown>)[key] = iso;
    if (raw !== '' && !iso) {
      // Drop the old value too, so it can't be confirmed in place of what was typed.
      status[key] = { status: 'flagged', reason: `“${raw}” is not a valid date: use DD-MM-YYYY` };
      return { ...a, profile, status, confirmed: a.confirmed.filter((k) => k !== key) };
    }
  } else if (key === 'maritalStatus') {
    profile.maritalStatus = raw === 'Married' || raw === 'Single' ? raw : null;
  } else if (key === 'sex') {
    profile.sex = (['M', 'F', 'X'].includes(raw.toUpperCase()) ? raw.toUpperCase() : null) as 'M' | 'F' | 'X' | null;
  } else if (['nationality', 'issuingCountry', 'countryOfBirth'].includes(key)) {
    const c = raw.toUpperCase();
    (profile as Record<string, unknown>)[key] = /^[A-Z]{3}$/.test(c) ? c : null;
  } else {
    (profile as Record<string, unknown>)[key] = raw === '' ? null : raw.toUpperCase().replace(/\s+/g, ' ');
  }
  const empty = (profile as Record<string, unknown>)[key] == null;
  const required = ['surname', 'givenNames', 'passportNumber', 'dateOfBirth', 'dateOfExpiry', 'dateOfIssue', 'placeOfBirth', 'placeOfIssue', 'motherName', 'nationality', 'issuingCountry', 'passportType', 'countryOfBirth', 'sex', 'maritalStatus'];
  status[key] = empty && required.includes(key) && key !== 'surname'
    ? { status: 'flagged', reason: 'Required: type it in' }
    : { status: 'ok', reason: 'Edited by operator' };

  // Same date rules as extraction. The issue date is also checked against expiry, so an expiry edit can flag or clear it.
  let confirmed = a.confirmed.filter((k) => k !== key);
  const todayIso = today.toISOString().slice(0, 10);
  if (key === 'dateOfBirth' || key === 'dateOfIssue' || key === 'dateOfExpiry') {
    const problem = dateProblem(key, profile, todayIso);
    if (problem) status[key] = { status: 'flagged', reason: problem };
  }
  if (key === 'dateOfExpiry') {
    const before = dateProblem('dateOfIssue', a.profile!, todayIso);
    const after = dateProblem('dateOfIssue', profile, todayIso);
    if (after !== before) {
      status.dateOfIssue = after ? { status: 'flagged', reason: after } : { status: 'review', reason: 'Printed page only' };
      confirmed = confirmed.filter((k) => k !== 'dateOfIssue');
    }
  }
  return { ...a, profile, status, confirmed };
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
  const status: Applicant['status'] = { ...a.status, surname: { status: 'ok', reason } };
  // The shortened given names no longer match the MRZ, so they can't stay verified.
  if (how === 'last-given') status.givenNames = { status: 'ok', reason: 'Last name moved to Family Name' };
  return { ...a, profile: p, status };
}
