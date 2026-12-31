// Smoke test of the built side panel with a mocked API (no backend, no real data).
// node apps/extension/test/tools/panel-smoke.mjs <dist> <screenshot-dir>
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
const [ext, shots] = process.argv.slice(2).map((p) => resolvePath(p));
const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 380, height: 760 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
const id = sw.url().split('/')[2];
const profile = { surname: null, givenNames: 'RAHUL KRISHNAN', sex: 'M', dateOfBirth: '1990-03-14', placeOfBirth: 'KOCHI', countryOfBirth: 'IND', nationality: 'IND', passportNumber: 'Z4821937', passportType: 'P', issuingCountry: 'IND', dateOfIssue: '2019-06-21', dateOfExpiry: '2029-06-20', placeOfIssue: 'COCHIN', motherName: 'LATHA', fatherName: 'KRISHNAN', spouseName: null, address: null, maritalStatus: 'Single' };
const v = (r) => ({ status: 'verified', reason: r });
const status = { surname: { status: 'flagged', reason: 'No surname printed: choose how to fill Family Name' }, givenNames: v('Matches MRZ'), sex: v('Matches MRZ'), dateOfBirth: v('MRZ check digit OK'), placeOfBirth: { status: 'review', reason: 'Page only' }, countryOfBirth: { status: 'review', reason: 'Guessed from place of birth' }, nationality: v('Matches MRZ'), passportNumber: v('MRZ check digit OK'), passportType: v('Matches MRZ'), issuingCountry: v('Matches MRZ'), dateOfIssue: { status: 'review', reason: 'Page only' }, dateOfExpiry: v('MRZ check digit OK'), placeOfIssue: { status: 'review', reason: 'Page only' }, motherName: { status: 'review', reason: 'Last page' }, fatherName: { status: 'review', reason: 'Last page' }, maritalStatus: { status: 'review', reason: 'No spouse printed' } };
let extractCalls = 0, foreign = false;
let letter = 'fail'; // the company's sponsor letter, or null for none
// What the API answers when only the front page was sent.
const frontOnly = () => {
  const need = (reason) => ({ status: 'flagged', reason });
  return { profile: { ...profile, surname: 'NAIR', motherName: null, fatherName: null, maritalStatus: null }, status: { ...status, surname: v('Matches MRZ'), motherName: need('Not found: type it in'), maritalStatus: need('No last page: choose it') },
    pages: { front: 'data_page', last: 'none' }, warnings: ["No last page (parents / address): type the mother's name and choose the marital status."], mrz: { present: true, checkDigitsValid: true } };
};
const signups = [], ledger = [];
let orgInfo = { company: { name: 'New Travel', country: null, contactName: null, phone: null, email: null, licenceNo: null, defaults: null }, complete: false, canEdit: true };
let holdExtract = null; // a promise keeps the next successful extract waiting, so the scan can be checked
let failWith = null; // { status, body } or { status, html } makes the next extract fail
await ctx.route('**/api/**', async (route) => {
  const u = new URL(route.request().url());
  if (failWith && u.pathname.endsWith('/extract')) {
    const f = failWith; failWith = null;
    return route.fulfill({ status: f.status, contentType: f.html ? 'text/html' : 'application/json', body: f.html ?? JSON.stringify(f.body) });
  }
  if (holdExtract && u.pathname.endsWith('/extract')) await holdExtract;
  const sent = route.request().postDataJSON?.bind(route.request());
  if (u.pathname.endsWith('/signup')) {
    const b = sent(); signups.push(b);
    if (b.code === 'BAD') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'x', code: 'INVITE_INVALID', ref: 'AA11-BB22' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b.email ? { token: 'test-token', user: { name: b.name, email: b.email, role: 'org_admin', org: b.company?.name } } : { company: b.code === 'JOIN' ? 'Blue Travel' : null }) });
  }
  if (u.pathname.endsWith('/password') && sent().code) {
    const ok = sent().code === 'GOOD-CODE';
    return route.fulfill({ status: ok ? 200 : 400, contentType: 'application/json', body: JSON.stringify(ok ? { email: 'asha@example.com' } : { error: 'x', code: 'RESET_INVALID' }) });
  }
  if (u.pathname.endsWith('/password')) {
    const ok = sent().current === 'long enough password';
    return route.fulfill({ status: ok ? 200 : 400, contentType: 'application/json', body: JSON.stringify(ok ? { token: 'new-token' } : { error: 'x', code: 'PASSWORD_WRONG' }) });
  }
  if (u.pathname.endsWith('/company') && u.searchParams.has('letter')) {
    if (letter === 'fail') return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ letter }) });
  }
  if (u.pathname.endsWith('/company') && u.searchParams.has('ledger')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ currency: 'INR', agencies: [{ id: 'a1', name: 'Blue Lagoon Travels', active: true, balance: 4500000, usualPrice: 850000, creditLimit: 5000000 }, { id: 'a2', name: 'Closed Agency', active: false, balance: 0, usualPrice: null, creditLimit: null }] }) });
  if (u.pathname.endsWith('/company') && route.request().method() === 'POST') {
    const b = sent(); ledger.push(b);
    if (b.do === 'filled' && ledger.filter((x) => x.do === 'filled').length === 1) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }); // lost once: the next fill sends it again
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b.do === 'addCharge' && !b.repeatOk ? { saved: false, repeat: { date: '2026-12-18', agency: 'Crescent Holidays' } } : { saved: true }) });
  }
  if (u.pathname.endsWith('/company')) {
    if (route.request().method() === 'PUT') orgInfo = { company: sent(), complete: true, canEdit: true };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(orgInfo) });
  }
  const body = u.pathname.endsWith('/login') ? { token: 'test-token', user: { email: 'operator@example.com', role: 'operator', org: 'Test Org' } }
    : u.pathname.endsWith('/health') ? { ok: true, minExtensionVersion: '0.0.0', latestExtensionVersion: '0.1.0' }
    : u.pathname.endsWith('/extract') && foreign ? { profile: { ...profile, surname: 'KC', nationality: 'NPL' }, status: { nationality: v('Matches MRZ') }, pages: { front: 'data_page', last: 'last_page' }, warnings: [], mrz: { present: true, checkDigitsValid: true }, arabic: { givenNames: 'راهول', surname: 'كي سي', placeOfBirth: 'كوتشي', placeOfIssue: null, motherName: 'لاثا' } }
    : u.pathname.endsWith('/extract') && !route.request().postDataBuffer()?.includes('name="last"') ? frontOnly()
    : u.pathname.endsWith('/extract') ? (extractCalls++, { profile, status, pages: { front: 'data_page', last: 'last_page' }, warnings: [], mrz: { present: true, checkDigitsValid: true }, passenger: { id: 'p1', billed: false, filled: false } })
    : {};
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});
const page = await ctx.newPage();
page.setDefaultTimeout(15_000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`chrome-extension://${id}/src/panel/index.html`);
// Sign up: a wrong code, joining a company, then setting up a new one.
const signup = {};
await page.click('text=Have an invite code?');
await page.fill('#su-code', 'bad'); await page.click('button:has-text("Continue")');
await page.waitForSelector('text=This invite code does not work');
await page.fill('#su-code', 'join'); await page.click('button:has-text("Continue")');
signup.join = await page.innerText('h1:has-text("Join")');
signup.joinAsksCompany = await page.locator('#co-name').count();
await page.click('text=Back to sign in'); await page.click('text=Have an invite code?');
await page.fill('#su-code', 'new1'); await page.click('button:has-text("Continue")');
await page.waitForSelector('text=Create your account');
signup.fieldsAsked = await page.locator('form.login input').count();
await page.screenshot({ path: `${shots}/panel-signup.png`, fullPage: true });
await page.fill('#su-company', 'New Travel'); await page.fill('#su-name', 'Asha Test'); await page.fill('#su-email', 'asha@example.com'); await page.fill('#su-password', 'long enough password');
await page.click('button:has-text("Create account")');
// The first screen is the company form, with what is already known filled in.
await page.waitForSelector('text=Complete your company profile');
signup.sent = signups.at(-1);
signup.prefilled = [await page.inputValue('#co-name'), await page.inputValue('#co-contactName'), await page.inputValue('#co-email')];
await page.screenshot({ path: `${shots}/panel-setup.png`, fullPage: true });
// "Later" opens passport reading with a reminder, and the reminder opens the form again.
await page.click('button:has-text("Later")');
await page.waitForSelector('text=Add a passport');
await page.screenshot({ path: `${shots}/panel-setup-later.png` });
await page.click('text=Complete it');
await page.fill('#co-phone', '12'); await page.selectOption('#co-country', 'IND');
await page.click('button:has-text("Save and continue")');
await page.waitForSelector('text=The company profile is not complete');
await page.fill('#co-phone', '+968 9000 0000');
await page.click('button:has-text("Save and continue")');
await page.waitForSelector('text=Add a passport');
signup.bannerGone = (await page.locator('text=Complete it').count()) === 0;
// Settings is its own page. The company is edited there.
await page.click('button[aria-label="Settings"]');
await page.waitForSelector('h1:has-text("Settings")');
signup.settingsAlone = !(await page.locator('text=Add a passport').isVisible()) && !(await page.locator('button[aria-label="Log out"]').isVisible());
await page.fill('#co-name', 'New Travel LLC'); await page.fill('#co-phone', '+968 9111 1111');
await page.click('.trip summary'); await page.selectOption('#co-residence', 'PAK'); await page.selectOption('#co-code', '+92');
await page.click('button:has-text("Save company")');
await page.waitForSelector('button:has-text("Saved")');
await page.screenshot({ path: `${shots}/panel-settings.png`, fullPage: true });
signup.saved = orgInfo.company;
orgInfo = { ...orgInfo, company: { ...orgInfo.company, defaults: { ...orgInfo.company.defaults, phoneCode: '+968' } } };
await page.click('summary:has-text("Change password")');
await page.fill('#pw-current', 'nope'); await page.fill('#pw-next', 'my asha password'); await page.fill('#pw-again', 'different');
await page.click('button:has-text("Change password")'); await page.waitForSelector('text=do not match');
await page.fill('#pw-again', 'my asha password');
await page.click('button:has-text("Change password")'); await page.waitForSelector('text=Choose a stronger password');
await page.fill('#pw-next', 'a fresh long secret'); await page.fill('#pw-again', 'a fresh long secret');
await page.click('button:has-text("Change password")'); await page.waitForSelector('text=current password is not right');
await page.screenshot({ path: `${shots}/panel-password.png` });
await page.fill('#pw-current', 'long enough password');
await page.click('button:has-text("Change password")'); await page.waitForSelector('text=Password changed');
signup.newTokenKept = (await page.evaluate(() => chrome.storage.local.get('auth'))).auth.token;
await page.click('button[aria-label="Back"]');
await page.click('button[aria-label="Log out"]'); await page.click('dialog.modal button:has-text("Log out")');
await page.waitForSelector('text=Welcome back');
signup.companyForgotten = !(await page.evaluate(() => chrome.storage.local.get('company'))).company;
// Forgot password: a wrong code, then a good one, and back to signing in with the email filled in.
await page.click('text=Forgot password?');
await page.fill('#rs-code', 'nope'); await page.fill('#rs-next', 'a fresh long secret'); await page.fill('#rs-again', 'a fresh long secret');
await page.click('button:has-text("Save password")'); await page.waitForSelector('.error-card');
signup.badReset = await page.locator('.error-card').innerText();
await page.screenshot({ path: `${shots}/panel-reset.png` });
await page.fill('#rs-code', 'GOOD-CODE'); await page.click('button:has-text("Save password")');
await page.waitForSelector('text=Password changed');
signup.resetEmail = await page.inputValue('input[type=email]');
// An operator is never asked, even when the company is not complete.
const finished = { ...orgInfo, ledger: true }; orgInfo = { ...finished, complete: false, canEdit: false };
await page.fill('input[type=email]', 'operator@example.com');
await page.fill('input[type=password]', 'x');
await page.click('button:has-text("Sign in")');
await page.waitForSelector('text=Passport pages');
signup.operatorNotAsked = (await page.locator('text=/Complete (it|your company)/').count()) === 0;
await page.click('button[aria-label="Settings"]');
signup.operatorReadsOnly = (await page.locator('text=New Travel LLC').isVisible()) && (await page.locator('#co-name').count()) === 0;
await page.click('button[aria-label="Back"]');
orgInfo = finished;
// Monthly limit reached: the upload section is covered as soon as the panel opens, and opens up once the limit is raised.
orgInfo = { ...finished, limitReached: true };
await Promise.all([page.waitForNavigation(), page.click('button[aria-label="Refresh"]')]);
await page.waitForSelector('.limit-cover');
signup.limitBlocksUpload = await page.locator('.limit-under').evaluate((e) => e.inert);
await page.click('.limit-cover button'); await page.waitForSelector('text=Still at the limit');
await page.screenshot({ path: `${shots}/panel-limit.png` });
orgInfo = finished;
await page.click('.limit-cover button'); await page.waitForSelector('.limit-cover', { state: 'detached' });
// 1x1 PNG
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const inputs = await page.$$('input[type=file]');
await inputs[0].setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('.drop.has');
const lastInput = async () => (await page.$$('input[type=file]'))[1];
const card = () => page.locator('.error-card');
const seen = {};
// The same photo in both slots is refused before anything is uploaded.
await (await lastInput()).setInputFiles({ name: 'last.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('.error-card');
seen.sameImage = await card().innerText();
seen.sameImageNotAdded = (await page.locator('.drop.has').count()) === 1;
await page.screenshot({ path: `${shots}/panel-error-same-image.png` });
await (await lastInput()).setInputFiles({ name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: png });
await page.waitForSelector('text=HEIC photos are not supported');
const other = Buffer.from(await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = c.height = 40;
  c.getContext('2d').fillRect(0, 0, 20, 40);
  return c.toDataURL('image/png').split(',')[1];
}), 'base64');
await (await lastInput()).setInputFiles({ name: 'last.png', mimeType: 'image/png', buffer: other });
await page.waitForFunction(() => document.querySelectorAll('.drop.has').length === 2);
// Server errors: text comes from the shared catalogue, with a reference and a copyable report.
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
failWith = { status: 502, body: { error: 'x', code: 'SERVICE_SETUP', ref: 'AB12-CD34' } };
await page.click('button:has-text("Read passport")');
await page.waitForSelector('text=not set up correctly');
seen.setupHasRetry = await card().locator('button:has-text("Try again")').count();
await page.screenshot({ path: `${shots}/panel-error-setup.png` });
await card().locator('button:has-text("Copy details")').click();
await page.waitForSelector('text=Copied');
seen.report = await page.evaluate(() => navigator.clipboard.readText());
failWith = { status: 504, html: '<h1>FUNCTION_INVOCATION_TIMEOUT</h1>' };
await page.click('button:has-text("Read passport")');
await page.waitForSelector('text=Reading took too long');
seen.timeoutHasRetry = await card().locator('button:has-text("Try again")').count();
// The limit can also run out while someone works: the images stay, and the cover replaces the error card.
failWith = { status: 402, body: { error: 'x', code: 'LIMIT_REACHED', ref: 'CC12-CD34' } };
await card().locator('button:has-text("Try again")').click();
await page.waitForSelector('.limit-cover');
seen.limitWhileWorking = [await card().count(), await page.locator('.drop.has').count()];
await page.screenshot({ path: `${shots}/panel-limit-images.png` });
await page.click('.limit-cover button'); await page.waitForSelector('.limit-cover', { state: 'detached' });
failWith = { status: 504, html: '' };
await page.click('button:has-text("Read passport")'); await page.waitForSelector('text=Reading took too long');
failWith = { status: 401, body: { error: 'x', code: 'SESSION_EXPIRED', ref: 'EE12-CD34' } };
await card().locator('button:has-text("Try again")').click();
await page.waitForSelector('form.login .error-card');
seen.sessionNoticeOnLogin = await card().innerText();
await page.fill('input[type=email]', 'operator@example.com');
await page.fill('input[type=password]', 'x');
await page.click('button:has-text("Sign in")');
await page.waitForSelector('.drop.has');
seen.imagesKept = await page.locator('.drop.has').count();
seen.errorGone = (await card().count()) === 0;
// Logging out mid-read: the late reply must not bring the applicant's data back.
let release; holdExtract = new Promise((r) => { release = r; });
await page.click('button:has-text("Read passport")');
await page.waitForSelector('text=Reading your passport');
await page.click('button[aria-label="Refresh"]');
seen.refreshAsksWhileReading = await page.locator('dialog.modal p').innerText();
await page.click('dialog.modal button:has-text("Cancel")');
await page.click('button[aria-label="Log out"]');
await page.waitForSelector('dialog.modal[open]');
await page.screenshot({ path: `${shots}/panel-logout.png` });
await page.keyboard.press('Escape');
await page.waitForSelector('dialog.modal', { state: 'detached' });
seen.escKeepsLogin = (await page.locator('form.login').count()) === 0;
await page.click('button[aria-label="Log out"]');
await page.click('dialog.modal button:has-text("Log out")');
await page.waitForSelector('form.login');
const lateReply = page.waitForResponse('**/api/extract**');
release(); await lateReply; await page.waitForTimeout(300);
seen.lateReplyDropped = !(await page.evaluate(() => chrome.storage.session.get('applicant'))).applicant?.profile;
await page.fill('input[type=email]', 'operator@example.com');
await page.fill('input[type=password]', 'x');
await page.click('button:has-text("Sign in")');
await page.waitForSelector('text=Passport pages');
await (await page.$$('input[type=file]'))[0].setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('.drop.has');
await (await lastInput()).setInputFiles({ name: 'last.png', mimeType: 'image/png', buffer: other });
await page.waitForFunction(() => document.querySelectorAll('.drop.has').length === 2);
// Scan while waiting, then the reveal with real statuses, then auto-continue.
holdExtract = new Promise((r) => { release = r; });
await page.click('button:has-text("Read passport")');
await page.waitForSelector('.scan .beam');
seen.scanImages = await page.locator('.scan img').count();
await page.waitForTimeout(900);
await page.screenshot({ path: `${shots}/panel-reading.png` });
release(); holdExtract = null;
await page.waitForSelector('.reveal');
const revealStart = Date.now();
seen.reveal = await page.locator('.reveal').innerText();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${shots}/panel-reveal.png` });
await page.waitForSelector('text=Passport details');
seen.revealMs = Date.now() - revealStart;
await page.screenshot({ path: `${shots}/panel-review.png`, fullPage: true });
seen.logNotice = [await page.locator('.banner-ok').innerText(), await page.locator('.banner-ok a').getAttribute('href')];
await page.locator('.banner-ok .x').click(); seen.logNoticeCloses = (await page.locator('.banner-ok').count()) === 0;
const flaggedBefore = await page.locator('.alert-card').count();
await page.evaluate(() => document.querySelector('main').scrollTo(0, 400));
await page.waitForTimeout(100);
seen.stepperPinned = await page.evaluate(() => Math.round(document.querySelector('.stepper').getBoundingClientRect().top - document.querySelector('main').getBoundingClientRect().top));
await page.screenshot({ path: `${shots}/panel-scrolled.png` });
seen.companyTrip = [await page.locator('summary:has-text("Trip defaults") .chip').innerText(), await page.locator('select[aria-label="Country code"]').inputValue()];
seen.countOnStep = await page.locator('.step .dot.bad').innerText();
seen.continueBlocked = await page.locator('.dock .btn-primary').isDisabled();
await page.click('button:has-text("Use last given name")');
const surname = await page.locator('.list input[aria-label="Surname"]').inputValue();
await page.fill('input[placeholder="name@example.com"]', 'rahul.test@example.com'); await page.locator('input[placeholder="name@example.com"]').blur();
await page.fill('input[placeholder="9876543210"]', '98765 43210'); await page.locator('input[placeholder="9876543210"]').blur();
const stored = await page.evaluate(() => chrome.storage.session.get('applicant'));
seen.continueOpen = await page.locator('.dock .btn-primary').isEnabled();
// Settings opened and closed mid-applicant: same step, same scroll, same details.
const spot = () => page.evaluate(() => { const m = document.querySelector('main:not([hidden])'); return [Math.round(m.scrollTop), m.querySelector('#phone')?.value]; });
await page.evaluate(() => document.querySelector('main').scrollTo(0, 300));
const before = await spot();
await page.click('button[aria-label="Settings"]'); await page.waitForSelector('h1:has-text("Settings")');
seen.dockHiddenInSettings = (await page.locator('.dock').count()) === 0;
await page.click('button[aria-label="Back"]'); await page.waitForSelector('text=Passport details');
seen.settingsKeepsApplicant = [before, await spot()];
await page.fill('#phone', '9123456780'); // typed but not blurred: Refresh must still keep it
await Promise.all([page.waitForNavigation(), page.click('button[aria-label="Refresh"]')]);
await page.waitForSelector('.page-card'); // nothing left to check, so it opens on Fill
seen.stageAfterRead = await page.locator('.ledger .chip').innerText();
await page.click('.step:has-text("Check")');
await page.waitForSelector('text=Passport details');
seen.refreshKeepsTyping = await page.locator('#phone').inputValue();
await page.waitForSelector('text=Passport details');
// A company that is not complete: an applicant in progress is not covered, only reminded.
orgInfo = { ...finished, complete: false, canEdit: true };
await Promise.all([page.waitForNavigation(), page.click('button[aria-label="Refresh"]')]);
await page.waitForSelector('text=Complete it');
seen.setupWaitsForApplicant = (await page.locator('text=Complete your company profile').count()) === 0 && (await page.locator('.hero').innerText()).includes('RAHUL');
orgInfo = finished;
await Promise.all([page.waitForNavigation(), page.click('button[aria-label="Refresh"]')]);
await page.waitForSelector('text=Complete it', { state: 'detached' });
await page.click('.step:has-text("Check")');
await page.waitForSelector('text=Passport details');
const afterReload = await page.locator('.hero').innerText();
await page.screenshot({ path: `${shots}/panel-after-edits.png`, fullPage: true });
// Real fill through the extension. The portal address is answered with the anonymised fixtures, so nothing reaches the site.
const fixture = (n) => readFileSync(resolvePath(dirname(fileURLToPath(import.meta.url)), '../fixtures', n), 'utf8');
await ctx.route('https://evisa.rop.gov.om/**', (r) => r.fulfill({ contentType: 'text/html', body: fixture(`oman-${/step\d/.exec(r.request().url())?.[0] ?? 'step1'}.html`) }));
await page.click('.dock button:has-text("Continue to Fill")');
const portal = await ctx.newPage();
const fillReady = (text) => page.waitForFunction((t) => document.querySelector('.dock .btn-primary:not(:disabled)')?.innerText.toLowerCase().includes(t.toLowerCase()), text, { polling: 250, timeout: 20000 });
seen.fill = {};
for (const [n, title] of [['step1', 'Travel Document Details'], ['step2', 'Additional Details']]) {
  await portal.goto(`https://evisa.rop.gov.om/en/${n}`);
  await portal.bringToFront();
  await fillReady(title);
  await page.evaluate(() => document.querySelector('.dock .btn-primary').click());
  await page.waitForFunction(() => / of \d+ filled/.test(document.querySelector('.page-card.here .fill-results summary')?.innerText ?? ''), null, { polling: 250, timeout: 30000 });
  seen.fill[n] = (await page.locator('.page-card.here').innerText()).replace(/\n+/g, ' | ');
}
seen.portalPhone = await portal.inputValue('#phoneNumber');
// Required Documents: the letter fails to load once, must be approved, and approval is lost after an edit.
letter = { image: await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 620; c.height = 877; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 620, 877); g.fillStyle = '#888'; g.font = '14px Arial'; g.fillText('TEST LETTER, NOT REAL', 220, 60);
  return c.toDataURL('image/png');
}), layout: { name: { x: 0.8, y: 0.45 }, nationality: { x: 0.8, y: 0.48 }, passportNumber: { x: 0.8, y: 0.51 }, dateOfBirth: { x: 0.8, y: 0.54 }, size: 0.016, left: 0.1 } };
const goodLetter = letter; letter = 'fail';
const main = () => page.locator('.dock .btn-primary');
await portal.goto('https://evisa.rop.gov.om/en/step3'); await portal.bringToFront();
await page.waitForSelector('text=The letter could not be loaded', { state: 'attached' });
letter = goodLetter;
await page.evaluate(() => document.querySelector('.letter .link').click());
await page.waitForSelector('.letter img', { state: 'attached' });
seen.letterNeedsLook = [await main().innerText(), await main().isDisabled()];
await page.evaluate(() => document.querySelector('.approve input').click());
await fillReady('Attach documents');
await page.waitForTimeout(300);
seen.letterInView = await page.evaluate(() => { const m = document.querySelector('main').getBoundingClientRect(), i = document.querySelector('.approve').getBoundingClientRect(); return i.top >= m.top && i.bottom <= m.bottom; });
seen.letterClosed = !(await page.locator('.letter img').isVisible());
await page.screenshot({ path: `${shots}/panel-letter.png` });
await page.evaluate(() => document.querySelector('.letter summary').click()); await page.waitForTimeout(200);
seen.letterSmallView = await page.locator('.letter img').evaluate((e) => e.getBoundingClientRect().width);
await page.screenshot({ path: `${shots}/panel-letter-open.png` });
await page.evaluate(() => document.querySelector('.letter summary').click());
await page.evaluate(() => document.querySelector('.dock .btn-primary').click());
await page.waitForFunction(() => / of \d+ attached/.test(document.querySelector('.page-card.here .fill-results summary')?.innerText ?? ''), null, { polling: 250, timeout: 30000 });
seen.attached = (await page.locator('.page-card.here').innerText()).replace(/\n+/g, ' | ');
seen.portalDocs = await portal.locator('#requireddocs .uploadedfilename').allInnerTexts();
seen.portalNextLocked = await portal.locator('#submitattachments').isDisabled();
await portal.screenshot({ path: `${shots}/portal-documents.png` });
await page.evaluate(() => { document.querySelector('.step:nth-child(2)').click(); });
await page.locator('.list input[aria-label="Surname"]').evaluate((e) => { e.value = 'NAYAR'; e.dispatchEvent(new Event('change', { bubbles: true })); });
await page.evaluate(() => { document.querySelector('.step:nth-child(3)').click(); });
await page.waitForFunction(() => document.querySelector('.approve input')?.checked === false, null, { polling: 250 });
seen.editNeedsNewLook = await main().innerText();
await page.screenshot({ path: `${shots}/panel-filled.png` });
await page.bringToFront();
await portal.goto('https://evisa.rop.gov.om/en/step2');
const chips = () => page.locator('.page-card .chip').allInnerTexts();
await Promise.all([page.waitForNavigation(), page.click('button[aria-label="Refresh"]')]);
await page.waitForSelector('.page-card');
seen.fillsSurviveRefresh = await chips();
await page.click('.step:has-text("Check")');
await page.fill('#phone', '9000000001'); await page.locator('#phone').blur();
await page.click('.step:has-text("Fill")');
seen.editNoticed = await chips();
// Agency account: the fill sent the operator's corrections to the passport log, then the charge is added and a repeat is asked about.
seen.filledSent = ledger.filter((b) => b.do === 'filled');
seen.stageAfterFill = await page.locator('.ledger .chip').innerText();
seen.logUpdated = ledger.filter((b) => b.do === 'updatePassenger').at(-1);
await page.waitForSelector('#lg-agency option[value="a1"]', { state: 'attached' });
seen.agencyChoices = await page.locator('#lg-agency option').allInnerTexts();
await page.click('button:has-text("New applicant")');
seen.unbilledWarning = (await page.locator('dialog.modal').innerText()).replace(/\n+/g, ' | ');
await page.waitForTimeout(200); await page.screenshot({ path: `${shots}/panel-unbilled.png` });
await page.keyboard.press('Escape'); await page.waitForSelector('dialog.modal', { state: 'detached' });
seen.escKeepsApplicant = (await page.locator('.hero').innerText()).includes('RAHUL');
await page.click('.step:has-text("Check")'); await page.click('button:has-text("New applicant")'); await page.click('dialog.modal button:has-text("Bill now")');
await page.selectOption('#lg-agency', 'a1');
seen.usualPrice = await page.inputValue('#lg-amount');
seen.overLimit = await page.locator('.ledger .banner-warn').innerText();
await page.locator('.ledger').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/panel-ledger-limit.png` });
await page.fill('#lg-amount', '8,500.123');
await page.click('button:has-text("Add visa charge")'); await page.waitForSelector('text=Some details are missing or not right');
await page.fill('#lg-amount', '8,500');
await page.locator('.ledger').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/panel-ledger.png` });
await page.click('button:has-text("Add visa charge")'); await page.waitForSelector('text=Is this a second visa?');
await page.screenshot({ path: `${shots}/panel-ledger-repeat.png` });
await page.click('button:has-text("Yes, charge again")'); await page.waitForSelector('.ledger .chip-ok');
seen.charges = ledger.filter((b) => b.do === 'addCharge');
seen.chargesShareId = new Set(seen.charges.map((c) => c.id)).size === 1;
await Promise.all([page.waitForNavigation(), page.click('button[aria-label="Refresh"]')]);
await page.waitForSelector('.ledger');
seen.billedAfterRefresh = (await page.locator('.ledger').innerText()).replace(/\n+/g, ' | ');
await page.click('.step:has-text("Passport")');
seen.passportStep = await page.locator('.drop.has img').count();
await page.click('button:has-text("New applicant")');
await page.click('dialog.modal button:has-text("Start new")');
await page.waitForSelector('text=Passport pages');
const cleared = await page.evaluate(() => chrome.storage.session.get('applicant'));
// Front page only: the last page can be removed, reading works, and the two missing answers are asked for.
await page.locator('input[type=file]').nth(0).setInputFiles({ name: 'front.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('.drop.has');
await (await lastInput()).setInputFiles({ name: 'last.png', mimeType: 'image/png', buffer: other });
await page.click('button:has-text("Remove last page")');
await page.waitForFunction(() => document.querySelectorAll('.drop.has').length === 1);
await page.waitForTimeout(400); // the emptied box fades back
await page.screenshot({ path: `${shots}/panel-front-only.png` });
await page.click('button:has-text("Read passport")');
await page.waitForSelector('text=Passport details');
seen.notLogged = await page.locator('.banner-warn').first().innerText();
seen.frontOnlyAsks = await page.locator('.alert-card .t').allInnerTexts();
await page.screenshot({ path: `${shots}/panel-front-only-check.png`, fullPage: true });
await page.fill('.alert-card input[aria-label="Mother\'s name"]', 'LATHA NAIR'); await page.keyboard.press('Tab');
await page.selectOption('.alert-card select[aria-label="Marital status"]', 'Single');
seen.frontOnlyContinues = await page.locator('.dock .btn-primary').isEnabled();
await page.click('.step:has-text("Passport")');
seen.frontOnlyImages = await page.locator('.drop.has img').count();
// Another nationality: Arabic is suggested, and used only once the operator ticks it.
foreign = true;
await page.click('button:has-text("Re-upload")');
await page.click('dialog.modal button:has-text("Start over")');
await page.click('button:has-text("Read passport")');
await page.waitForSelector('.arabic');
const tick = page.locator('.arabic input[type=checkbox]');
await tick.check(); seen.arabicTicked = await page.locator('.arabic .chip').innerText();
await page.fill('.arabic input[aria-label="Surname in Arabic"]', 'كَيسي 1'); await page.locator('.arabic input[aria-label="Surname in Arabic"]').blur();
seen.arabicEdit = [await page.inputValue('.arabic input[aria-label="Surname in Arabic"]'), await tick.isChecked()];
await page.locator('.arabic').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/panel-arabic.png` });
await page.fill('input[placeholder="name@example.com"]', 'x@example.com'); await page.locator('input[placeholder="name@example.com"]').blur();
await page.fill('#phone', '9876543210'); await page.locator('#phone').blur();
await page.click('.step:has-text("Fill")');
seen.arabicReminder = await page.locator('text=Arabic is not confirmed').count();
await page.click('text=Check the Arabic'); await tick.check(); await page.click('.step:has-text("Fill")');
seen.arabicReminderGone = (await page.locator('text=Arabic is not confirmed').count()) === 0;
// No charge from the question: a filled test is marked and cleared without opening the portal.
await page.evaluate((s) => chrome.storage.session.set({ applicant: { ...s.applicant, fillLogged: true } }), stored);
await Promise.all([page.waitForNavigation(), page.reload()]);
await page.click('button:has-text("New applicant")'); await page.click('dialog.modal button:has-text("No charge")');
await page.waitForSelector('text=Passport pages'); seen.noCharge = ledger.at(-1);
console.log(JSON.stringify({ signup, seen, extractCalls, flaggedBefore, flaggedAfter: await page.locator('.alert-card').count(), surname,
  storedPhone: stored.applicant?.extra.phone, storedImagesAreJpeg: stored.applicant?.images.front?.startsWith('data:image/jpeg'),
  afterReload, clearedImages: cleared.applicant?.images, errors }, null, 1));
await ctx.close();
