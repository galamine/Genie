/**
 * Drives the built admin portal in Chromium against the real endpoints and an in-memory Postgres. No live data.
 *   npm run build -w @genie/portal; npx tsx apps/api/test/portal-smoke.ts [screenshot folder]
 */
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/pglite';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { setDb } from '../lib/db.js';
import * as schema from '../lib/schema.js';

process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] ?? '.';
const pg = new PGlite();
const db = drizzle(pg, { schema });
for (const s of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(s);
setDb(db);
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

const csp = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers[0].headers as { key: string; value: string }[];
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url!, 'http://x');
  for (const { key, value } of csp) res.setHeader(key, value);
  if (pathname.startsWith('/api/')) {
    const mod = await import(`../${pathname.slice(1)}.ts`);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const r: Response = await mod[req.method!](new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
    return;
  }
  const file = join(root, 'public', pathname === '/' ? 'index.html' : pathname);
  if (!existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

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
const toast = (text: string) => page.locator('[data-sonner-toast]', { hasText: text }).first().waitFor();
const signIn = async (p: typeof page, email: string, password: string) => { await p.fill('#email', email); await p.fill('#password', password); await p.click('text=Sign in'); };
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

// Someone who is not Galamane staff cannot use the portal.
const other = await browser.newPage();
await other.goto(url);
await signIn(other, 'asha@example.com', PASSWORD);
seen.companyAdminRefused = await other.getByRole('alert').innerText();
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
await pick('Status', 'Limit reached');
seen.limitReached = await names();
await pick('Status', 'All statuses');

// One company
await page.getByRole('link', { name: /Blue Travel/ }).click();
await page.getByRole('heading', { level: 1, name: /Blue Travel/ }).waitFor();
seen.nameShownAsText = (await page.locator('h1').innerText()).includes('<img') && (await page.title()).endsWith('Genie admin');
await page.getByLabel('Monthly read limit').fill('200');
await button('Save limit').click();
await page.getByText('of 200 reads this month').waitFor();
await row('omar@example.com').getByRole('combobox').click();
await page.getByRole('option', { name: 'Company admin' }).click();
await toast('Role of omar@example.com changed');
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
await row('admin@example.com').waitFor();
seen.ownCompanyHasNoOffButton = (await button('Turn off company').count()) === 0;
await open('Companies');
await page.getByRole('link', { name: 'Gulf Visa Services' }).click();
await page.locator('.recharts-bar-rectangle').first().waitFor();
await row('gulf@example.com').waitFor();
await shot('company');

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
await page.getByText(/^1–50 of/).waitFor();
await button('Next').click();
await page.getByText(/^51–100 of/).waitFor();
await pick('Result', 'Failed');
await page.getByText(/^1–50 of/).waitFor();
await shot('activity');
await pick('Result', 'All results');
await page.getByRole('searchbox').fill('The passport could not be read. Reference: AB03-0012 Time: now');
await page.getByText(/ matching read/).waitFor();
await page.waitForFunction(() => [...document.querySelectorAll('tbody code')].length > 0 && [...document.querySelectorAll('tbody code')].every((c) => c.textContent === 'AB03-0012'));
seen.foundByReference = await page.locator('tbody code').count();
await button('Clear filters').click();
await page.reload();
await page.getByRole('heading', { name: 'Activity' }).waitFor();

// Audit log
await open('Audit log');
await row('Invite code cancelled').waitFor();
seen.audit = (await page.locator('tbody tr').allInnerTexts()).map((t) => t.split('\t').slice(1).join(' | '));
await shot('audit');

// No table is cut off on a laptop.
const cut: string[] = [];
for (const path of ['companies', 'people', 'invites', 'activity', 'audit']) {
  await page.goto(`${url}/#/${path}`);
  await page.locator('tbody tr').first().waitFor();
  await page.locator('tbody [data-slot=skeleton]').first().waitFor({ state: 'detached' });
  if (await page.locator('[data-slot=table-container]').evaluate((t) => t.scrollWidth > t.clientWidth)) cut.push(path);
}
seen.cutTables = cut;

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
await button('Log out').click();
await page.getByText('Admin portal').waitFor();
seen.sessionCleared = await page.evaluate(() => sessionStorage.length);
console.log(JSON.stringify({ seen, errors }, null, 1));
await browser.close();
server.close();
process.exit(errors.length ? 1 : 0);
