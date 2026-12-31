/**
 * Runs the real fill engine in Chromium against the anonymised portal fixtures (steps 1 to 3),
 * with the real Oman adapter and a fake applicant. No chrome.* APIs involved.
 */
import { build } from 'esbuild';
import { chromium, type Browser, type Page } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Profile } from '@genie/profile';
import { omanEvisa } from '../src/portals/oman-evisa';
import type { FieldResult, FillSource } from '../src/portals/types';
import type { FillRequest } from '../src/content/fill-engine';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (n: string) => pathToFileURL(resolve(here, 'fixtures', n)).href;

const profile: Profile = {
  surname: 'NAIR', givenNames: 'RAHUL KRISHNAN', sex: 'M', dateOfBirth: '1990-03-14',
  placeOfBirth: 'KOCHI', countryOfBirth: 'IND', nationality: 'IND', passportNumber: 'Z4821937',
  passportType: 'P', issuingCountry: 'IND', dateOfIssue: '2019-06-21', dateOfExpiry: '2029-06-20',
  placeOfIssue: 'COCHIN', motherName: 'LATHA NAIR', fatherName: 'KRISHNAN NAIR', spouseName: null,
  address: null, maritalStatus: 'Single',
};
const source: FillSource = {
  profile, extra: { email: 'rahul.test@example.com', phone: '9876543210', phoneCode: '+91' },
  defaults: { applying: 'OMN', lastDest: 'OMN', residence: 'IND' },
};

let browser: Browser;
let engineJs: string;

beforeAll(async () => {
  const out = await build({
    stdin: { contents: "export * from './fill-engine'; export * from './attach';", resolveDir: resolve(here, '../src/content') }, bundle: true, write: false,
    format: 'iife', globalName: 'genie', platform: 'browser', target: 'chrome120',
  });
  engineJs = out.outputFiles[0].text;
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => { await browser?.close(); });

async function open(name: string): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(fixture(name));
  await page.addScriptTag({ content: engineJs });
  return page;
}

async function fillStep(page: Page, key: string, src = source): Promise<FieldResult[]> {
  const step = omanEvisa.steps.find((s) => s.key === key)!;
  const reqs: FillRequest[] = step.fields.map((f) => ({ id: f.id, label: f.label, kind: f.kind, value: f.value(src), maxLength: f.maxLength, allowed: f.allowed }));
  return page.evaluate((rs) => rs.map((r) => (window as any).genie.fillField(r)), reqs);
}

const val = (page: Page, id: string) => page.$eval(`#${id}`, (e) => (e as HTMLInputElement).value);
const json = async (page: Page, id: string) => JSON.parse(await val(page, id));

describe('Oman eVisa fill engine (fixtures)', () => {
  it('detects each step by its ids', async () => {
    for (const [file, key] of [['oman-step1.html', '1'], ['oman-step2.html', '2'], ['oman-step3.html', '3']] as const) {
      const page = await open(file);
      const step = await page.evaluate((steps) => (window as any).genie.detectStep(steps), omanEvisa.steps.map((s) => ({ key: s.key, detectIds: s.detectIds })));
      expect(step).toBe(key);
      const missing = await page.evaluate((f) => (window as any).genie.missingIds(f), omanEvisa.steps.filter((s) => s.key === key).flatMap((s) => [...s.fields, ...(s.docs ?? [])]).map((x) => ({ id: x.id })));
      expect(missing).toEqual([]);
      await page.close();
    }
  });

  it('fills step 1: Travel Document Details', async () => {
    const page = await open('oman-step1.html');
    const res = await fillStep(page, '1');
    const bad = res.filter((r) => r.outcome !== 'filled' && r.outcome !== 'skipped');
    expect(bad, JSON.stringify(bad)).toEqual([]);
    expect((await json(page, 'nationalityDataGson')).countryISO3).toBe('IND');
    expect((await json(page, 'issuingStateDataGson')).countryISO3).toBe('IND');
    expect((await json(page, 'countryOfBirthDataGson')).countryISO3).toBe('IND');
    expect((await json(page, 'travelDocDataGson')).code).toBe('P');
    expect(await val(page, 'passportNo')).toBe('Z4821937');
    expect(await val(page, 'issueDate')).toBe('21-06-2019');
    expect(await val(page, 'expiryDate')).toBe('20-06-2029');
    expect(await val(page, 'dateOfBirth')).toBe('14-03-1990');
    expect(await val(page, 'givenName')).toBe('RAHUL KRISHNAN');
    expect(await val(page, 'familyName')).toBe('NAIR');
    expect(await page.$eval('#gender', (e) => (e as HTMLSelectElement).selectedOptions[0].text.trim())).toBe('Male');
    expect(await val(page, 'placeOFBirth')).toBe('KOCHI');
    expect(await val(page, 'placeOfIssue')).toBe('COCHIN');
    await page.close();
  });

  it('fills step 2: Additional Details incl. phone widget', async () => {
    const page = await open('oman-step2.html');
    const res = await fillStep(page, '2');
    const bad = res.filter((r) => r.outcome !== 'filled' && r.outcome !== 'skipped');
    expect(bad, JSON.stringify(bad)).toEqual([]);
    expect(await val(page, 'motherFirstName')).toBe('LATHA NAIR');
    expect(await page.$eval('#maritalStatus', (e) => (e as HTMLSelectElement).selectedOptions[0].text.trim())).toBe('Single');
    expect((await json(page, 'applicantApplyingCountryDataGson')).countryISO3).toBe('OMN');
    expect((await json(page, 'applicantLastDepCountryDataGson')).countryISO3).toBe('OMN');
    expect(await val(page, 'applicantEmail')).toBe('rahul.test@example.com');
    expect(await val(page, 'country_selector')).toBe('+91');
    expect(await val(page, 'phoneNumber')).toBe('9876543210');
    // What the portal will build on Next:
    expect(`${await val(page, 'country_selector')}-${await val(page, 'phoneNumber')}`).toBe('+91-9876543210');
    await page.close();
  });

  it('fills the approved Arabic, and the Latin text where there is none', async () => {
    const src = { ...source, arabic: { givenNames: 'راهول كريشنان', surname: 'ناير', placeOfBirth: null, placeOfIssue: 'كوتشي', motherName: 'لاثا ناير' } };
    const page = await open('oman-step1.html');
    expect((await fillStep(page, '1', src)).filter((r) => r.outcome !== 'filled' && r.outcome !== 'skipped')).toEqual([]);
    expect(await Promise.all(['givenName', 'familyName', 'placeOFBirth', 'placeOfIssue', 'passportNo'].map((id) => val(page, id)))).toEqual(['راهول كريشنان', 'ناير', 'KOCHI', 'كوتشي', 'Z4821937']);
    await page.close();
    const two = await open('oman-step2.html');
    await fillStep(two, '2', src);
    expect(await val(two, 'motherFirstName')).toBe('لاثا ناير');
    await two.close();
  });

  it('overwrites on a second fill (safe re-run after reload)', async () => {
    const page = await open('oman-step1.html');
    await fillStep(page, '1');
    await fillStep(page, '1', { ...source, profile: { ...profile, passportNumber: 'Y1234567' } });
    expect(await val(page, 'passportNo')).toBe('Y1234567');
    await page.close();
  });

  it('flags too-long values instead of truncating, strips disallowed characters', async () => {
    const page = await open('oman-step1.html');
    const r = await page.evaluate(() => [
      (window as any).genie.fillField({ id: 'placeOfIssue', label: 'Place of issue', kind: 'text', value: 'X'.repeat(41), maxLength: 40, allowed: 'A-Za-z ' }),
      (window as any).genie.fillField({ id: 'givenName', label: 'Given name', kind: 'text', value: "O'BRIEN-SMITH", maxLength: 110, allowed: 'A-Za-z ' }),
    ]);
    expect(r[0].outcome).toBe('rejected');
    expect(await val(page, 'placeOfIssue')).toBe('');
    expect(r[1].outcome).toBe('filled');
    expect(await val(page, 'givenName')).toBe('O BRIEN SMITH');
    await page.close();
  });

  it('pauses when a portal dialog is open, and reports missing fields', async () => {
    const page = await open('oman-step1.html');
    await page.evaluate(() => { const d = document.querySelector<HTMLElement>('.ui-dialog')!; d.style.display = 'block'; });
    const r = await page.evaluate(() => (window as any).genie.fillField({ id: 'passportNo', label: 'Passport', kind: 'text', value: 'Z1' }));
    expect(r.outcome).toBe('rejected');
    const nf = await page.evaluate(() => (window as any).genie.fillField({ id: 'nope', label: 'Nope', kind: 'text', value: 'x' }));
    expect(nf.outcome).toBe('not_found');
    await page.close();
  });
});

describe('attaching documents on step 3 (the fixture uploads with a stand-in, not the portal\'s code)', () => {
  const docs = omanEvisa.steps.find((s) => s.key === '3')!.docs!;
  const JPG = 'data:image/jpeg;base64,' + Buffer.from('not a real photo').toString('base64');
  const attach = (page: Page, over: object = {}, opts: object = {}) => page.evaluate(([r, o]) => (window as any).genie.attachFile(r, o),
    [{ id: docs[0].id, label: docs[0].label, name: 'passportZ4821937.jpg', dataUrl: JPG, passportNumber: 'Z4821937', ...over }, opts]) as Promise<FieldResult>;
  const names = (page: Page) => page.$$eval('#requireddocs .uploadedfilename', (c) => c.map((x) => x.textContent!.trim()));
  // The saved page shows the applicant above the documents; the fixture leaves that out.
  const showApplicant = (page: Page, no: string) => page.evaluate((n) => document.body.insertAdjacentHTML('afterbegin', `<fieldset class="field-box"><div class="form-group"><span>RAHUL</span></div><div class="form-group"><span> ${n} </span></div></fieldset>`), no);

  it('puts each file in its own row and leaves the photo and Next to the operator', async () => {
    const page = await open('oman-step3.html');
    await showApplicant(page, 'Z4821937');
    expect(await attach(page)).toMatchObject({ outcome: 'filled', detail: 'passportZ4821937.jpg' });
    expect((await attach(page, { id: docs[1].id, name: 'sponsorletterZ4821937.jpg' })).outcome).toBe('filled');
    expect(await names(page)).toEqual(['passportZ4821937.jpg', '', 'sponsorletterZ4821937.jpg']);
    expect(await page.isDisabled('#submitattachments')).toBe(true);
    await page.close();
  });

  it('refuses a page that belongs to another passport', async () => {
    const page = await open('oman-step3.html');
    await showApplicant(page, 'A1111111');
    expect((await attach(page)).outcome).toBe('rejected');
    expect(await names(page)).toEqual(['', '', '']);
    await page.close();
  });

  it('never replaces a file that is already there', async () => {
    const page = await open('oman-step3.html');
    await attach(page);
    expect(await attach(page, { name: 'other.jpg' })).toMatchObject({ outcome: 'skipped' });
    expect((await names(page))[0]).toBe('passportZ4821937.jpg');
    await page.close();
  });

  it('does not claim success when the file is too large, refused, or never shown', async () => {
    const page = await open('oman-step3.html');
    const big = 'data:image/jpeg;base64,' + Buffer.alloc(513 * 1024).toString('base64');
    expect(await attach(page, { dataUrl: big })).toMatchObject({ outcome: 'rejected', detail: expect.stringContaining('512 KB') });
    expect((await attach(page, { id: 'doc_missing' })).outcome).toBe('not_found');
    await page.evaluate(() => { (window as any).uploadFile = () => true; });
    expect((await attach(page, {}, { timeoutMs: 400 })).outcome).toBe('rejected');
    // The portal's dialogs are position: fixed.
    await page.evaluate(() => { (window as any).uploadFile = () => { const d = document.querySelector<HTMLElement>('.ui-dialog')!; d.style.cssText = 'display:block;position:fixed'; }; });
    expect(await attach(page)).toMatchObject({ outcome: 'rejected', detail: expect.stringContaining('Warning') });
    await page.close();
  });
});
