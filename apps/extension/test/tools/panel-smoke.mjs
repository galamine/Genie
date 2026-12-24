// Smoke test of the built side panel with a mocked API (no backend, no real data).
// node apps/extension/test/tools/panel-smoke.mjs <dist> <screenshot-dir>
import { chromium } from 'playwright';
import { resolve as resolvePath } from 'node:path';
const [ext, shots] = process.argv.slice(2).map((p) => resolvePath(p));
const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 380, height: 760 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
const id = sw.url().split('/')[2];
const profile = { surname: null, givenNames: 'RAHUL KRISHNAN', sex: 'M', dateOfBirth: '1990-03-14', placeOfBirth: 'KOCHI', countryOfBirth: 'IND', nationality: 'IND', passportNumber: 'Z4821937', passportType: 'P', issuingCountry: 'IND', dateOfIssue: '2019-06-21', dateOfExpiry: '2029-06-20', placeOfIssue: 'COCHIN', motherName: 'LATHA', fatherName: 'KRISHNAN', spouseName: null, address: null, maritalStatus: 'Single' };
const v = (r) => ({ status: 'verified', reason: r });
const status = { surname: { status: 'flagged', reason: 'No surname printed: choose how to fill Family Name' }, givenNames: v('Matches MRZ'), sex: v('Matches MRZ'), dateOfBirth: v('MRZ check digit OK'), placeOfBirth: { status: 'review', reason: 'Page only' }, countryOfBirth: { status: 'review', reason: 'Guessed from place of birth' }, nationality: v('Matches MRZ'), passportNumber: v('MRZ check digit OK'), passportType: v('Matches MRZ'), issuingCountry: v('Matches MRZ'), dateOfIssue: { status: 'review', reason: 'Page only' }, dateOfExpiry: v('MRZ check digit OK'), placeOfIssue: { status: 'review', reason: 'Page only' }, motherName: { status: 'review', reason: 'Last page' }, fatherName: { status: 'review', reason: 'Last page' }, maritalStatus: { status: 'review', reason: 'No spouse printed' } };
let extractCalls = 0;
await ctx.route('http://localhost:3000/api/**', async (route) => {
  const u = new URL(route.request().url());
  const body = u.pathname.endsWith('/login') ? { token: 'test-token', user: { email: 'operator@example.com', role: 'operator', org: 'Test Org' } }
    : u.pathname.endsWith('/health') ? { ok: true, minExtensionVersion: '0.0.0', latestExtensionVersion: '0.1.0' }
    : u.pathname.endsWith('/extract') ? (extractCalls++, { profile, status, pages: { front: 'data_page', last: 'last_page' }, warnings: [], mrz: { present: true, checkDigitsValid: true } })
    : {};
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`chrome-extension://${id}/src/panel/index.html`);
await page.fill('input[type=email]', 'operator@example.com');
await page.fill('input[type=password]', 'x');
await page.click('button:has-text("Sign in")');
await page.waitForSelector('text=Passport images');
// 1x1 PNG
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const inputs = await page.$$('input[type=file]');
await inputs[0].setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('.drop.has');
await (await page.$$('input[type=file]'))[1].setInputFiles({ name: 'last.png', mimeType: 'image/png', buffer: png });
await page.waitForFunction(() => document.querySelectorAll('.drop.has').length === 2);
// HEIC rejected
await page.click('button:has-text("Extract details")');
await page.waitForSelector('text=Check details');
await page.screenshot({ path: `${shots}/panel-review.png`, fullPage: true });
const flaggedBefore = await page.locator('.pill.flagged').count();
await page.click('button:has-text("Use last given name")');
const surname = await page.locator('.field:has(label:text-is("Surname")) input').inputValue();
await page.fill('input[placeholder="name@example.com"]', 'rahul.test@example.com'); await page.locator('input[placeholder="name@example.com"]').blur();
await page.fill('input[placeholder="9876543210"]', '98765 43210'); await page.locator('input[placeholder="9876543210"]').blur();
const stored = await page.evaluate(() => chrome.storage.session.get('applicant'));
await page.reload(); // panel close/reopen or portal refresh must keep the applicant
await page.waitForSelector('text=Check details');
const afterReload = await page.locator('.applicant').innerText();
await page.screenshot({ path: `${shots}/panel-after-edits.png`, fullPage: true });
page.once('dialog', (d) => d.accept());
await page.click('button:has-text("New applicant")');
await page.waitForSelector('text=Passport images');
const cleared = await page.evaluate(() => chrome.storage.session.get('applicant'));
console.log(JSON.stringify({ extractCalls, flaggedBefore, flaggedAfter: await page.locator('.pill.flagged').count(), surname,
  storedPhone: stored.applicant?.extra.phone, storedImagesAreJpeg: stored.applicant?.images.front?.startsWith('data:image/jpeg'),
  afterReload, clearedImages: cleared.applicant?.images, errors }, null, 1));
await ctx.close();
