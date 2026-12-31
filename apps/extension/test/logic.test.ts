import { describe, expect, it } from 'vitest';
import type { Profile } from '@genie/profile';
import { applyEdit, approvedArabic, arabicKey, blockers, canConfirm, effectiveStatus, logStage, pageState, pageValues, portalStarted, startView, surnameChoice } from '../src/panel/logic';
import { letterKey, letterValues } from '../src/panel/letter';
import { omanEvisa } from '../src/portals/oman-evisa';
import type { Applicant } from '../src/panel/store';

const TODAY = new Date('2026-12-24T00:00:00Z');
const profile: Profile = {
  surname: 'NAIR', givenNames: 'RAHUL KRISHNAN', sex: 'M', dateOfBirth: '1990-03-14',
  placeOfBirth: 'KOCHI', countryOfBirth: 'IND', nationality: 'IND', passportNumber: 'Z4821937',
  passportType: 'P', issuingCountry: 'IND', dateOfIssue: '2019-06-21', dateOfExpiry: '2029-06-20',
  placeOfIssue: 'COCHIN', motherName: 'LATHA NAIR', fatherName: null, spouseName: null, address: null, maritalStatus: 'Single',
};
const applicant = (over: Partial<Applicant> = {}): Applicant => ({
  images: { front: null, last: null }, result: null, profile, confirmed: [],
  status: { dateOfExpiry: { status: 'verified', reason: '' }, dateOfIssue: { status: 'review', reason: 'Printed page only' } },
  extra: { email: '', phone: '', phoneCode: '+91' }, ...over,
});
describe('logStage', () => {
  const logged = (filled?: boolean, billed = false) => ({ result: { passenger: { id: 'p1', billed, filled } } }) as unknown as Partial<Applicant>;
  const page = (step: string, id: string, outcome: 'filled' | 'rejected') => ({ fills: { [step]: { items: [{ id, label: '', outcome, detail: '' }], values: '' } } });
  it('counts as filled only when the passport number went in', () => {
    expect(portalStarted(applicant(page('1', 'passportNo', 'filled')))).toBe(true);
    for (const other of [page('1', 'passportNo', 'rejected'), page('1', 'givenName', 'filled'), page('2', 'passportNo', 'filled'), {}]) expect(portalStarted(applicant(other))).toBe(false);
  });
  it('follows the passport log', () => {
    expect(logStage(applicant(logged(false)))).toBe('read');
    expect(logStage(applicant({ ...logged(false), ...page('1', 'passportNo', 'filled') }))).toBe('unbilled');
    expect(logStage(applicant({ ...logged(false), fillLogged: true }))).toBe('unbilled');
    expect(logStage(applicant(logged(true)))).toBe('unbilled');
    expect(logStage(applicant(logged(undefined)))).toBe('unbilled'); // an older server
    expect(logStage(applicant(logged(false, true)))).toBe('billed');
    expect(logStage(applicant({ charge: { agency: 'A', amount: '1' } }))).toBe('billed');
    expect(logStage(applicant())).toBe('missing');
  });
});
const blocked = (a: Applicant) =>
  blockers(a, null, { profile: a.profile!, extra: a.extra, defaults: { applying: 'OMN', lastDest: 'OMN', residence: 'IND' } });

describe('date edits are re-checked', () => {
  it.each([
    ['dateOfExpiry', '01-01-2020', /expired/],
    ['dateOfExpiry', '10-04-2027', /6 months/],
    ['dateOfBirth', '01-01-2030', /future/],
    ['dateOfIssue', '01-01-2027', /future/],
    ['dateOfExpiry', '31-02-2030', /not a valid date/],
    ['dateOfExpiry', '2030/01/01', /not a valid date/],
  ] as const)('%s = %s is flagged and blocks filling', (key, input, reason) => {
    const a = applyEdit(applicant(), key, input, TODAY);
    expect(a.status[key]).toMatchObject({ status: 'flagged', reason: expect.stringMatching(reason) });
    expect(blocked(a).length).toBeGreaterThan(0);
  });

  it('accepts a good date', () => {
    const a = applyEdit(applicant(), 'dateOfExpiry', '20-06-2030', TODAY);
    expect(a.profile!.dateOfExpiry).toBe('2030-06-20');
    expect(blocked(a)).toEqual([]);
  });

  it('an expiry edit flags the issue date, and a corrected one clears it', () => {
    const start = applicant({ profile: { ...profile, dateOfIssue: '2026-06-21', dateOfExpiry: '2036-06-20' } });
    const bad = applyEdit(start, 'dateOfExpiry', '20-06-2026', TODAY);
    expect(bad.status.dateOfIssue.status).toBe('flagged');
    const good = applyEdit(bad, 'dateOfExpiry', '20-06-2036', TODAY);
    expect(good.status.dateOfIssue.status).toBe('review');
    expect(blocked(good)).toEqual([]);
  });

  it('needs a fresh confirmation after another edit', () => {
    const a = { ...applyEdit(applicant(), 'dateOfExpiry', '10-04-2027', TODAY), confirmed: ['dateOfExpiry'] };
    expect(blocked(a)).toEqual([]);
    expect(blocked(applyEdit(a, 'dateOfExpiry', '11-04-2027', TODAY))).toHaveLength(1);
  });

  it('an invalid date never leaves the old value to be confirmed', () => {
    const a = applyEdit(applicant(), 'dateOfExpiry', '99-99-2030', TODAY);
    expect(a.profile!.dateOfExpiry).toBeNull();
    expect(canConfirm(a, 'dateOfExpiry')).toBe(false);
  });
});

describe('empty fields cannot be confirmed', () => {
  const flagged = { passportNumber: { status: 'flagged' as const, reason: 'Not readable' } };
  it('stays blocked with no value, even if marked confirmed', () => {
    const a = applicant({ profile: { ...profile, passportNumber: null }, status: flagged, confirmed: ['passportNumber'] });
    expect(effectiveStatus(a, 'passportNumber')?.status).toBe('flagged');
    expect(blocked(a)).toHaveLength(1);
  });
  it('can be confirmed when there is a value', () => {
    expect(blocked(applicant({ status: flagged, confirmed: ['passportNumber'] }))).toEqual([]);
  });
  it.each(['issuingCountry', 'passportType'] as const)('clearing %s is flagged', (key) => {
    expect(applyEdit(applicant(), key, '', TODAY).status[key].status).toBe('flagged');
  });
});

describe('read without the last page', () => {
  const missing = { status: 'flagged' as const, reason: 'Not found' };
  const front = applicant({ profile: { ...profile, motherName: null, maritalStatus: null }, status: { motherName: missing, maritalStatus: missing } });
  it('blocks filling until the mother name is typed and the marital status is chosen', () => {
    expect(blocked(front)).toHaveLength(2);
    expect(canConfirm(front, 'maritalStatus')).toBe(false);
    const named = applyEdit(front, 'motherName', 'latha nair', TODAY);
    expect(blocked(named)).toHaveLength(1);
    const done = applyEdit(named, 'maritalStatus', 'Single', TODAY);
    expect(done.profile).toMatchObject({ motherName: 'LATHA NAIR', maritalStatus: 'Single' });
    expect(blocked(done)).toEqual([]);
  });
  it('never turns an unanswered marital status into Single', () => {
    const a = applyEdit(front, 'maritalStatus', '', TODAY);
    expect(a.profile!.maritalStatus).toBeNull();
    expect(a.status.maritalStatus.status).toBe('flagged');
  });
});

describe('sponsor letter', () => {
  it('uses the passport details, with the nationality in Arabic', () => {
    expect(letterValues(profile)).toEqual({ name: 'RAHUL KRISHNAN NAIR', nationality: 'الهند', passportNumber: 'Z4821937', dateOfBirth: '14-03-1990' });
  });
  it('says a repeated name once, and leaves an unknown country empty', () => {
    expect(letterValues({ ...profile, givenNames: 'MEERA', surname: 'MEERA', nationality: 'PAK' })).toMatchObject({ name: 'MEERA', nationality: '' });
  });
  it('needs a new approval after any edit', () => {
    const spot = { x: 0.8, y: 0.5 }, t = { image: 'data:', layout: { name: spot, nationality: spot, passportNumber: spot, dateOfBirth: spot, size: 0.015, left: 0.1 } };
    expect(letterKey(t, letterValues(profile))).toBe(letterKey(t, letterValues({ ...profile, motherName: 'X' })));
    expect(letterKey(t, letterValues(profile))).not.toBe(letterKey(t, letterValues({ ...profile, surname: 'NAYAR' })));
  });
});

describe('Arabic names', () => {
  const arabic = { givenNames: 'راهول', surname: 'ناير', placeOfBirth: null, placeOfIssue: null, motherName: null };
  const foreign = () => applicant({ profile: { ...profile, nationality: 'NPL' }, arabic });
  it('are used only once approved, and any edit needs a new approval', () => {
    const a = foreign(), ok = { ...a, arabicOk: arabicKey(a) };
    expect(approvedArabic(a)).toBeNull();
    expect(approvedArabic(ok)).toEqual(arabic);
    expect(approvedArabic({ ...ok, arabic: { ...arabic, surname: 'نير' } })).toBeNull();
    expect(approvedArabic(applyEdit(ok, 'surname', 'NAYAR', TODAY))).toBeNull();
  });
  it('are never used for an Indian passport', () => {
    const a = applicant({ arabic });
    expect(approvedArabic({ ...a, arabicOk: arabicKey(a) })).toBeNull();
  });
});

describe('empty surname choices', () => {
  const single = applicant({
    profile: { ...profile, surname: null, givenNames: 'MEERA LAKSHMI' },
    status: { surname: { status: 'flagged', reason: '' }, givenNames: { status: 'verified', reason: 'Matches MRZ' } },
  });
  it('moving the last given name unverifies the shortened given names', () => {
    const a = surnameChoice(single, 'last-given');
    expect(a.profile).toMatchObject({ surname: 'LAKSHMI', givenNames: 'MEERA' });
    expect(effectiveStatus(a, 'givenNames')?.status).toBe('ok');
  });
  it('repeating leaves the given names verified', () => {
    const a = surnameChoice(single, 'repeat');
    expect(a.profile).toMatchObject({ surname: 'MEERA LAKSHMI', givenNames: 'MEERA LAKSHMI' });
    expect(effectiveStatus(a, 'givenNames')?.status).toBe('verified');
  });
});

describe('steps', () => {
  const read = { result: {} as Applicant['result'], extra: { email: 'a@example.com', phone: '9876543210', phoneCode: '+91' } };
  it('opens on the first step with something left to do', () => {
    expect(startView(applicant())).toBe(0);
    expect(startView(applicant({ ...read, status: { surname: { status: 'flagged', reason: '' } } }))).toBe(1);
    expect(startView(applicant({ ...read, extra: { email: '', phone: '', phoneCode: '+91' } }))).toBe(1);
    expect(startView(applicant(read))).toBe(2);
  });
  it('knows when a filled page is out of date', () => {
    const step = omanEvisa.steps[0], defaults = { applying: 'OMN', lastDest: 'OMN', residence: 'IND' };
    const now = pageValues(step, { profile, extra: read.extra, defaults });
    const ok = { items: [{ id: 'x', label: 'X', outcome: 'filled' as const }], end: 'done' as const, values: now };
    expect(pageState(undefined, now)).toBe('todo');
    expect(pageState(ok, now)).toBe('filled');
    expect(pageState({ ...ok, end: 'stopped' }, now)).toBe('problems');
    expect(pageState({ ...ok, items: [{ id: 'x', label: 'X', outcome: 'rejected' }] }, now)).toBe('problems');
    expect(pageState(ok, pageValues(step, { profile: { ...profile, passportNumber: 'A1' }, extra: read.extra, defaults }))).toBe('changed');
  });
});
