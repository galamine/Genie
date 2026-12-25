import { describe, expect, it, vi } from 'vitest';
import type { RawExtraction } from './gemini.js';
import { readPassport } from './read.js';
import { repairLine2Filler } from './verify.js';

const L1 = 'P<INDNAIR<<RAHUL<KRISHNAN'.padEnd(44, '<');
const L2 = 'Z4821937<3IND9003141M2906209<<<<<<<<<<<<<<06';
const raw = (line2: string, pages: RawExtraction['images'][number]['page_type'][] = ['data_page', 'last_page']): RawExtraction => ({
  images: pages.map((page_type, index) => ({ index, page_type })),
  data_page: { surname: 'NAIR', given_names: 'RAHUL KRISHNAN', sex: 'M', date_of_birth: '1990-03-14', place_of_birth: 'KOCHI', country_of_birth_iso3: 'IND', nationality_iso3: 'IND', passport_number: 'Z4821937', passport_type: 'P', issuing_country_iso3: 'IND', date_of_issue: '2019-06-21', date_of_expiry: '2029-06-20', place_of_issue: 'COCHIN', mrz_line1: L1, mrz_line2: line2 },
  last_page: { mother_name: 'LATHA NAIR', father_name: null, spouse_name: null, address: null }, quality_issues: [],
});
const usage = () => ({ tokensIn: 10, tokensOut: 5, model: 'test' });
const WRONG = L2.replace('Z4821937', 'Z4821931');

describe('repairLine2Filler', () => {
  it('fixes one filler too many or too few', () => {
    expect(repairLine2Filler(L2.replace('<<<', '<<<<'))).toBe(L2);
    expect(repairLine2Filler(L2.replace('<<<', '<<'))).toBe(L2);
  });
  it('leaves correct lines, and lines whose length is off for another reason', () => {
    expect(repairLine2Filler(L2)).toBe(L2);
    const noFiller = 'Z4821937<3IND9003141M2906209123456789012345<06';
    expect(repairLine2Filler(noFiller)).toBe(noFiller);
    expect(repairLine2Filler(null)).toBeNull();
  });
});

describe('readPassport', () => {
  it('stops after the fast read when the check digits hold, even with a miscounted filler', async () => {
    const extract = vi.fn(async () => ({ raw: raw(L2.replace('<<<', '<<<<')), usage: usage() }));
    const r = await readPassport([], extract);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ careful: false, verified: { mrz: { checkDigitsValid: true } } });
  });
  it('reads again carefully when a check digit fails, and adds up the tokens', async () => {
    const extract = vi.fn(async (_i: unknown, o?: { careful?: boolean }) => ({ raw: raw(o?.careful ? L2 : WRONG), usage: usage() }));
    const r = await readPassport([], extract);
    expect(r).toMatchObject({ careful: true, usage: { tokensIn: 20, tokensOut: 10 }, verified: { mrz: { checkDigitsValid: true } } });
  });
  it('keeps the fast result, still flagged, if the careful read fails', async () => {
    const extract = vi.fn(async (_i: unknown, o?: { careful?: boolean }) => { if (o?.careful) throw new Error('x'); return { raw: raw(WRONG), usage: usage() }; });
    const r = await readPassport([], extract);
    expect(r.careful).toBe(false);
    expect(r.verified.status.passportNumber?.status).toBe('flagged');
  });
  it('does not waste a careful read on the wrong pages, or retry a rejected key', async () => {
    const wrongPages = vi.fn(async () => ({ raw: raw(WRONG, ['data_page', 'data_page']), usage: usage() }));
    await readPassport([], wrongPages);
    expect(wrongPages).toHaveBeenCalledTimes(1);
    const badKey = vi.fn(async () => { throw Object.assign(new Error('API key not valid'), { status: 400 }); });
    await expect(readPassport([], badKey)).rejects.toThrow();
    expect(badKey).toHaveBeenCalledTimes(1);
  });
});
