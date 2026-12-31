/**
 * Drives the built admin portal in Chromium against the real endpoints and an in-memory Postgres. No live data.
 *   npm run build -w @genie/portal; npx tsx apps/api/test/portal-smoke.ts [screenshot folder]
 */
import bcrypt from 'bcryptjs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import * as schema from '../lib/schema.js';
import { startPortal } from './portal-server.js';

const shots = process.argv[2] ?? '.';
const { db, url, close } = await startPortal();
const PASSWORD = 'portal test password';
const [org] = await db.insert(schema.orgs).values({ name: 'Galamane Test' }).returning();
const [boss] = await db.insert(schema.users).values({ email: 'admin@example.com', name: 'Admin', passwordHash: await bcrypt.hash(PASSWORD, 4), role: 'genie_admin', orgId: org.id }).returning();

// Forty days of made-up usage for a busy company, one near its limit and one that has gone quiet.
const DAY = 86_400_000, FAILURES = ['SERVICE_BUSY: gemini busy (429)', 'TWO_FRONT_PAGES', 'NO_PHOTO_PAGE', 'SERVICE_TIMEOUT: gemini timeout'];
for (const [name, perDay, quietFor, cap] of [['Muscat Tours', 9, 0, null], ['Gulf Visa Services', 4, 0, 10], ['Salalah Travel', 2, 12, null]] as const) {
  const [o] = await db.insert(schema.orgs).values({ name, monthlyCap: cap, country: 'OMN', contactName: 'Contact', phone: '+968 9000 0000', email: 'office@example.com' }).returning();
  const [u] = await db.insert(schema.users).values({ email: `${name.split(' ')[0].toLowerCase()}@example.com`, name: `${name} operator`, passwordHash: 'x', orgId: o.id }).returning();
  const rows = Array.from({ length: (40 - quietFor) * perDay }, (_, i) => {
    const ok = i % 7 !== 3 && !(i < 8 && i % 2);
    return { userId: u.id, orgId: o.id, portal: 'oman-evisa', model: 'm', ok, durationMs: 6000 + (i % 9) * 700, verified: 9, review: 4, flagged: i % 3, createdAt: new Date(Date.now() - (quietFor + i / perDay + (i % 5) * 0.3) * DAY - 60_000),
      error: ok ? null : `[AB${String(i % 100).padStart(2, '0')}-00${name.length}] ${FAILURES[i % FAILURES.length]}` };
  });
  await db.insert(schema.extractions).values(rows);
}
await db.insert(schema.fillEvents).values(Array.from({ length: 8 }, () => ({ userId: boss.id, portal: 'oman-evisa', step: 'step1', extensionVersion: '0.1.0', results: [{ field: 'placeOfIssue', outcome: 'not_found' as const }, { field: 'givenName', outcome: 'filled' as const }] })));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/40[0-9]/.test(m.text())) errors.push(m.text()); });
const post = async (body: unknown) => { const r = await fetch(`${url}/api/auth/signup`, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, body: (await r.json()) as any }; };
const shot = (name: string) => page.screenshot({ path: join(shots, `portal-${name}.png`), fullPage: true });
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const row = (text: string) => page.getByRole('row').filter({ hasText: text });
const dialog = page.getByRole('dialog'), confirm = page.getByRole('alertdialog');
const open = async (name: string) => { await page.getByRole('link', { name, exact: true }).first().click(); await page.getByRole('heading', { level: 1, name }).waitFor(); };
const pick = async (label: string, option: string) => { await page.getByRole('combobox', { name: label, exact: true }).click(); await page.getByRole('option', { name: option, exact: true }).click(); };
const view = (name: string) => page.locator('main [role=group] button').filter({ hasText: new RegExp(`^${name}`) }).click();
const tab = (name: string) => page.locator('main nav').getByRole('link', { name: new RegExp(`^${name}`) }).click();
const toast = (text: string) => page.locator('[data-sonner-toast]', { hasText: text }).first().waitFor();
const signIn = async (p: typeof page, email: string, password: string) => { await p.fill('#email', email); await p.fill('#password', password); await p.click('button:has-text("Sign in")'); };
const seen: Record<string, unknown> = {};

// Sign in
await page.goto(url);
await signIn(page, 'admin@example.com', 'wrong');
seen.badLogin = await page.getByRole('alert').innerText();
await shot('login');
await signIn(page, 'admin@example.com', PASSWORD);

// Dashboard
await page.getByRole('heading', { name: 'Dashboard' }).waitFor();
await page.locator('.recharts-bar-rectangle').first().waitFor();
seen.attention = await page.locator('ul.divide-y > li').allInnerTexts();
await shot('dashboard');
await button('7 days').click();
await page.getByText('in the 7 days before').first().waitFor();
const chart = (await page.locator('.recharts-wrapper').boundingBox())!;
await page.mouse.move(chart.x + chart.width - 60, chart.y + 120);
seen.tooltip = (await page.locator('.recharts-tooltip-wrapper').innerText()).replace(/\s+/g, ' ');
await shot('dashboard-7');
await button('Show table').click();
seen.tableRows = await page.getByRole('row').count();

// Invite a new company, whose name tries to be HTML
await open('Companies');
await button('New invite code').click();
await button('Create code').click();
const code = await page.getByTestId('code').innerText();
await shot('code');
await dialog.getByRole('button', { name: 'Done' }).click();
const XSS = '<img src=x onerror=document.title="hacked">';
const company = { name: `Blue Travel ${XSS}`, country: 'OMN', contactName: 'Asha', phone: '+968 9000 0000', email: 'office@example.com', licenceNo: 'CR-1', defaults: null };
const a = await post({ code, name: 'Asha', email: 'asha@example.com', password: PASSWORD, company });
const b = await post({ code, name: 'Omar', email: 'omar@example.com', password: PASSWORD });
seen.roles = [a.body.user.role, b.body.user.role];

// A company admin without accounts gets the Staff page only; an operator is refused.
const other = await browser.newPage();
await other.goto(url);
await signIn(other, 'omar@example.com', PASSWORD);
seen.operatorRefused = await other.getByRole('alert').innerText();
await signIn(other, 'asha@example.com', PASSWORD);
await other.getByRole('heading', { name: 'Staff' }).waitFor();
seen.companyAdminPages = await other.getByRole('navigation').first().getByRole('link').allInnerTexts();
await other.close();

// Companies: sort, search, filter
await button('Refresh').click();
await row('Blue Travel').waitFor();
const names = () => page.locator('tbody tr td:first-child a').allInnerTexts();
await button('Reads this month').click();
await button('Reads this month').click();
seen.sorted = await names();
await shot('companies');
await page.getByRole('searchbox').fill('asha blue');
seen.searched = (await names()).length;
await page.getByRole('searchbox').fill('');
await view('Limit reached');
seen.limitReached = await names();
seen.limitInAddress = page.url().endsWith('?status=Limit+reached');
await pick('Sponsor letter', 'Added');
await page.getByText('No company matches these filters').waitFor();
await shot('filters');
await button('Clear filters').first().click();
await row('Blue Travel').waitFor();

// One company
await page.getByRole('link', { name: /Blue Travel/ }).click();
await page.getByRole('heading', { level: 1, name: /Blue Travel/ }).waitFor();
seen.nameShownAsText = (await page.locator('h1').innerText()).includes('<img') && (await page.title()).endsWith('Genie admin');
await shot('company-new');
await tab('Settings');
await page.getByLabel('Monthly read limit').fill('200');
await button('Save limit').click();
await page.getByText('of 200 reads this month').waitFor();
await shot('company-settings');
await tab('People');
await row('omar@example.com').getByRole('combobox').click();
await page.getByRole('option', { name: 'Company admin' }).click();
await toast('Role of omar@example.com changed');
await tab('Settings');
await button('Turn off company').click();
await confirm.getByRole('button', { name: 'Turn off' }).click();
await button('Turn on company').waitFor();
const status = async () => (await fetch(`${url}/api/company`, { headers: { authorization: `Bearer ${b.body.token}` } })).status;
seen.offLocksOut = await status();
await button('Turn on company').click();
await button('Turn off company').waitFor();
seen.onLetsIn = await status();
await open('Companies');
await page.getByRole('link', { name: 'Galamane Test' }).click();
await tab('People');
await row('admin@example.com').waitFor();
await tab('Settings');
await page.getByText('it cannot be turned off').waitFor();
seen.ownCompanyHasNoOffButton = (await button('Turn off company').count()) === 0;
await open('Companies');
await page.getByRole('link', { name: 'Gulf Visa Services' }).click();
await page.locator('.recharts-bar-rectangle').first().waitFor();
await shot('company');
await page.getByRole('link', { name: /busy|Genie|photo|pages/i }).first().waitFor();
for (const [name, text] of [['People', 'gulf@example.com'], ['Activity', 'Gulf Visa Services operator'], ['Sponsor letter', ''], ['Invite codes', '']] as const) {
  await tab(name);
  if (text) await row(text).first().waitFor();
  await page.waitForTimeout(200);
  await shot(`company-${name.split(' ')[0].toLowerCase()}`);
}
await page.goBack();
seen.backGoesToTheTabBefore = new URL(page.url()).hash.endsWith('tab=letter');

// People
await open('People');
await page.getByRole('searchbox').fill('omar');
await row('omar@example.com').getByRole('button', { name: 'Turn off' }).click();
await confirm.getByRole('button', { name: 'Turn off' }).click();
await row('omar@example.com').getByRole('button', { name: 'Turn on' }).waitFor();
await page.getByRole('searchbox').fill('');
await shot('people');

// Invite codes
await open('Invite codes');
await row(code.slice(-4)).getByRole('button', { name: 'Cancel code' }).click();
await confirm.getByRole('button', { name: 'Cancel code' }).click();
await row('Cancelled').waitFor();
seen.cancelledCode = (await post({ code })).body.code;
await shot('invites');

// Activity: pages, filters, a pasted error report
await open('Activity');
await page.getByText(/^1–25 of/).waitFor();
await button('Next page').click();
await page.getByText(/^26–50 of/).waitFor();
await button('Page 4').click();
await page.getByText(/^76–100 of/).waitFor();
await pick('Rows per page', '50');
await page.getByText(/^51–100 of/).waitFor(); // still the same rows
await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 50);
await shot('pages');
const box = page.locator('[data-slot=table-container]');
await box.evaluate((t) => t.scrollTo(0, 600));
seen.headerStays = await box.evaluate((t) => Math.abs(t.querySelector('th')!.getBoundingClientRect().top - t.getBoundingClientRect().top) < 2);
await page.reload();
await page.getByText(/^51–100 of/).waitFor(); // the page and the rows are remembered
await view('Failed');
await page.getByText(/^1–50 of/).waitFor();
await shot('activity');
await view('All reads');
await button('Dates: All dates').click();
await shot('dates');
await button('Last 7 days').click();
await button('Dates: Last 7 days').waitFor();
await page.waitForFunction(() => !document.querySelector('main [role=status]')?.textContent?.startsWith('0'));
seen.lastWeek = await page.locator('main [role=status]').innerText();
await button('Clear filters').first().click();
await page.getByRole('searchbox').fill('The passport could not be read. Reference: AB03-0012 Time: now');
await page.waitForFunction(() => [...document.querySelectorAll('tbody code')].length > 0 && [...document.querySelectorAll('tbody code')].every((c) => c.textContent === 'AB03-0012'));
seen.foundByReference = await page.locator('tbody code').count();
await button('Clear filters').first().click();
await page.reload();
await page.getByRole('heading', { name: 'Activity' }).waitFor();

// Audit log
await open('Audit log');
await row('Invite code cancelled').waitFor();
seen.audit = (await page.locator('tbody tr').allInnerTexts()).map((t) => t.split('\t').slice(1).join(' | '));
await shot('audit');

// No table is cut off on a laptop.
const cut: string[] = [];
const busy = (await db.select().from(schema.orgs)).find((o) => o.name === 'Gulf Visa Services')!.id;
for (const path of ['companies', 'people', 'invites', 'activity', 'audit', `companies/${busy}?tab=people`, `companies/${busy}?tab=activity`]) {
  await page.goto(`${url}/#/${path}`);
  await page.locator('tbody tr').first().waitFor();
  await page.locator('tbody [data-slot=skeleton]').first().waitFor({ state: 'detached' });
  if (await page.locator('[data-slot=table-container]').evaluate((t) => t.scrollWidth > t.clientWidth)) cut.push(path);
}
seen.cutTables = cut;

// A reset code from Galamane
await page.goto(`${url}/#/people`);
await button('Reset the password of gulf@example.com').click();
await button('Create reset code').click();
seen.resetCode = /^\w{4}-\w{4}-\w{4}$/.test(await page.getByTestId('code').innerText());
await dialog.getByRole('button', { name: 'Done' }).click();

// Phone
await page.setViewportSize({ width: 390, height: 844 });
const wide = async () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
await button('Menu').click();
await dialog.getByRole('link', { name: 'Dashboard' }).click();
await page.locator('.recharts-bar-rectangle').first().waitFor();
await page.waitForTimeout(300);
seen.phoneOverflow = [await wide()];
await shot('phone');
for (const path of ['companies', 'people', 'invites', 'activity', 'audit']) {
  await page.goto(`${url}/#/${path}`);
  await page.locator('tbody tr').first().waitFor();
  await page.locator('tbody [data-slot=skeleton]').first().waitFor({ state: 'detached' });
  if (path === 'people') { await button('Filters').click(); await shot('phone-filters'); }
  (seen.phoneOverflow as boolean[]).push(await wide());
}
await page.setViewportSize({ width: 1280, height: 860 });

// Change password: other sessions end, this one stays
const second = await fetch(`${url}/api/auth/login`, { method: 'POST', body: JSON.stringify({ email: 'admin@example.com', password: PASSWORD }) }).then((r) => r.json() as any);
await button('Change password').click();
const change = async (current: string) => {
  await page.fill('#current', current); await page.fill('#next', 'a brand new secret'); await page.fill('#again', 'a brand new secret');
  await dialog.getByRole('button', { name: 'Change password' }).click();
};
await change('not it');
await dialog.getByText('current password is not right').waitFor();
await shot('password');
await change(PASSWORD);
await dialog.getByText('Password changed').waitFor();
await dialog.getByRole('button', { name: 'Done' }).click();
await button('Refresh').click();
await page.waitForTimeout(500);
seen.stillSignedIn = await page.getByRole('heading', { name: 'Audit log' }).count();
seen.otherDevice = (await fetch(`${url}/api/company`, { headers: { authorization: `Bearer ${second.token}` } })).status;
// The next person in this tab has another kind of account
await page.goto(`${url}/#/companies/${busy}`);
await page.getByRole('heading', { name: 'Gulf Visa Services' }).waitFor();
await button('Log out').click();
await page.getByRole('heading', { name: 'Sign in to Genie' }).waitFor();
seen.sessionCleared = await page.evaluate(() => sessionStorage.length);
seen.addressCleared = new URL(page.url()).hash;
await page.goto(`${url}/#/companies/${busy}`);
await signIn(page, 'asha@example.com', PASSWORD);
await page.getByRole('heading', { name: 'Staff' }).waitFor();
console.log(JSON.stringify({ seen, errors }, null, 1));
await browser.close();
close();
process.exit(errors.length ? 1 : 0);
