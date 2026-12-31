import { describe, expect, it } from 'vitest';
import type { RawExtraction } from './gemini.js';
import { mrzDateToIso, normalizeMrzLine, verify } from './verify.js';

// ICAO 9303 check digit, to build synthetic (fake-person) MRZs with correct digits.
const cd = (s: string) => {
  const val = (c: string) => (c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55);
  return String([...s].reduce((sum, c, i) => sum + val(c) * [7, 3, 1][i % 3], 0) % 10);
};
function makeMrz(o: { last: string; first: string; doc: string; dob: string; sex: string; exp: string }) {
  const l1 = (`P<IND${o.last}<<${o.first.replace(/ /g, '<')}`).padEnd(44, '<').slice(0, 44);
  const doc = o.doc.padEnd(9, '<');
  const personal = '<'.repeat(14);
  const body = doc + cd(doc) + 'IND' + o.dob + cd(o.dob) + o.sex + o.exp + cd(o.exp) + personal + cd(personal);
  const composite = cd(body.slice(0, 10) + body.slice(13, 20) + body.slice(21, 43));
  return [l1, body + composite];
}

const TODAY = new Date('2026-12-24T00:00:00Z');
function raw(over: Partial<RawExtraction['data_page']> = {}, last: Partial<RawExtraction['last_page']> = {}): RawExtraction {
  const [l1, l2] = makeMrz({ last: 'NAIR', first: 'RAHUL KRISHNAN', doc: 'Z4821937', dob: '940312', sex: 'M', exp: '290619' });
  return {
    images: [{ index: 1, page_type: 'data_page' }, { index: 2, page_type: 'last_page' }],
    data_page: {
      surname: 'NAIR', given_names: 'RAHUL KRISHNAN', sex: 'M', date_of_birth: '1994-03-12', place_of_birth: 'KOCHI, KERALA',
      country_of_birth_iso3: 'IND', nationality_iso3: 'IND', passport_number: 'Z4821937', passport_type: 'P',
      issuing_country_iso3: 'IND', date_of_issue: '2019-06-20', date_of_expiry: '2029-06-19', place_of_issue: 'COCHIN',
      mrz_line1: l1, mrz_line2: l2, ...over,
    },
    last_page: { mother_name: 'LATHA NAIR', father_name: 'KRISHNAN NAIR', spouse_name: null, address: null, ...last },
    quality_issues: [],
  };
}

describe('mrz helpers', () => {
  it('normalises OCR noise and pads to 44', () => {
    const n = normalizeMrzLine('p<ind nair«<rahul krishnan<<<<<<<<<<<')!;
    expect(n.length).toBe(44);
    expect(n.startsWith('P<INDNAIR<<RAHULKRISHNAN')).toBe(true);
    expect(normalizeMrzLine('short')).toBeNull();
  });
  it('picks the century for dates', () => {
    expect(mrzDateToIso('940312', 'birth', TODAY)).toBe('1994-03-12');
    expect(mrzDateToIso('050101', 'birth', TODAY)).toBe('2005-01-01');
    expect(mrzDateToIso('290619', 'expiry', TODAY)).toBe('2029-06-19');
  });
});

describe('verify', () => {
  it('verifies a clean passport', () => {
    const v = verify(raw(), TODAY);
    expect(v.mrz).toEqual({ present: true, checkDigitsValid: true });
    for (const k of ['passportNumber', 'dateOfBirth', 'dateOfExpiry', 'sex', 'nationality', 'surname', 'givenNames'] as const) {
      expect(v.status[k]?.status, k).toBe('verified');
    }
    expect(v.status.placeOfBirth?.status).toBe('review');
    expect(v.profile.maritalStatus).toBe('Single');
    expect(Object.values(v.status).some((s) => s?.status === 'flagged')).toBe(false);
  });

  it('suggests Arabic names, except for an Indian passport and where the Latin text is missing', () => {
    const arabic = { given_names: 'رَاهُول  كریشنان', surname: 'ناير', place_of_birth: 'Kochi', place_of_issue: 'كوتشي', mother_name: 'لاثا' };
    expect(verify({ ...raw(), arabic }, TODAY).arabic).toBeNull();
    expect(verify({ ...raw({ nationality_iso3: 'NPL' }, { mother_name: null }), arabic }, TODAY).arabic).toEqual({ givenNames: 'راهول كريشنان', surname: 'ناير', placeOfBirth: null, placeOfIssue: 'كوتشي', motherName: null });
    expect(verify(raw({ nationality_iso3: 'NPL' }), TODAY).arabic).toMatchObject({ surname: null }); // the reading may leave it out
  });

  it('flags a printed/MRZ passport number mismatch', () => {
    const v = verify(raw({ passport_number: 'Z4821987' }), TODAY);
    expect(v.status.passportNumber?.status).toBe('flagged');
  });

  it('flags a failed check digit', () => {
    const r = raw();
    r.data_page.mrz_line2 = r.data_page.mrz_line2!.slice(0, 9) + '0' + r.data_page.mrz_line2!.slice(10); // corrupt doc check digit
    const v = verify(r, TODAY);
    expect(v.status.passportNumber?.status).toBe('flagged');
    expect(v.mrz.checkDigitsValid).toBe(false);
  });

  it('flags expiry under 6 months', () => {
    const r = raw();
    const [l1, l2] = makeMrz({ last: 'NAIR', first: 'RAHUL KRISHNAN', doc: 'Z4821937', dob: '940312', sex: 'M', exp: '270410' });
    Object.assign(r.data_page, { date_of_expiry: '2027-04-10', mrz_line1: l1, mrz_line2: l2 });
    expect(verify(r, TODAY).status.dateOfExpiry).toMatchObject({ status: 'flagged' });
  });

  it('flags an empty surname instead of guessing', () => {
    const r = raw({ surname: null, given_names: 'RAHUL KRISHNAN NAIR' });
    const [l1, l2] = makeMrz({ last: '', first: 'RAHUL KRISHNAN NAIR', doc: 'Z4821937', dob: '940312', sex: 'M', exp: '290619' });
    Object.assign(r.data_page, { mrz_line1: l1, mrz_line2: l2 });
    const v = verify(r, TODAY);
    expect(v.profile.surname).toBeNull();
    expect(v.status.surname?.status).toBe('flagged');
  });

  it('derives Married from a spouse name (review, not verified)', () => {
    const v = verify(raw({}, { spouse_name: 'ANJALI NAIR' }), TODAY);
    expect(v.profile.maritalStatus).toBe('Married');
    expect(v.status.maritalStatus?.status).toBe('review');
  });

  it('downgrades everything to review when the MRZ is unreadable', () => {
    const v = verify(raw({ mrz_line1: null, mrz_line2: null }), TODAY);
    expect(v.mrz.present).toBe(false);
    expect(v.status.passportNumber?.status).toBe('review');
    expect(v.warnings.join(' ')).toMatch(/MRZ/);
  });

  it('flags a missing mother name and missing last page', () => {
    const r = raw({}, { mother_name: null, father_name: null });
    r.images = [{ index: 1, page_type: 'data_page' }, { index: 2, page_type: 'other' }];
    const v = verify(r, TODAY);
    expect(v.status.motherName?.status).toBe('flagged');
    expect(v.warnings.join(' ')).toMatch(/last page/);
  });

  it('front page only: asks for the mother name and marital status instead of assuming Single', () => {
    const r = raw({}, { mother_name: null, father_name: null });
    r.images = [{ index: 1, page_type: 'data_page' }];
    const v = verify(r, TODAY);
    expect(v.profile.maritalStatus).toBeNull();
    expect(Object.keys(v.status).filter((k) => v.status[k as keyof typeof v.status]?.status === 'flagged').sort()).toEqual(['maritalStatus', 'motherName']);
    expect(v.status.passportNumber?.status).toBe('verified');
    expect(v.warnings).toHaveLength(1);
  });
});
