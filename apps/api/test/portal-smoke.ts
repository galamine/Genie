/**
 * Drives the admin portal in Chromium against the real endpoints and an in-memory Postgres. No live data.
 *   npx tsx apps/api/test/portal-smoke.ts [screenshot folder]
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
await db.insert(schema.users).values({ email: 'admin@example.com', name: 'Admin', passwordHash: await bcrypt.hash(PASSWORD, 4), role: 'genie_admin', orgId: org.id });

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
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errors.push(m.text()); });
const post = async (body: unknown) => { const r = await fetch(`${url}/api/auth/signup`, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, body: (await r.json()) as any }; };
const seen: Record<string, unknown> = {};

await page.goto(url);
await page.fill('input[type=email]', 'admin@example.com');
await page.fill('input[type=password]', 'wrong');
await page.click('text=Sign in');
seen.badLogin = await page.innerText('.error');
await page.screenshot({ path: join(shots, 'portal-login.png') });
await page.fill('input[type=email]', 'admin@example.com');
await page.fill('input[type=password]', PASSWORD);
await page.click('text=Sign in');
await page.waitForSelector('h1:has-text("Companies")');

await page.click('.head >> text=New invite code');
await page.click('dialog >> text=Create code');
const code = await page.innerText('.code');
await page.screenshot({ path: join(shots, 'portal-code.png') });
await page.click('dialog >> text=Done');
const XSS = '<img src=x onerror=document.title="hacked">';
const company = { name: `Blue Travel ${XSS}`, country: 'OMN', contactName: 'Asha', phone: '+968 9000 0000', email: 'office@example.com', licenceNo: 'CR-1', defaults: null };
const a = await post({ code, name: 'Asha', email: 'asha@example.com', password: PASSWORD, company });
const b = await post({ code, name: 'Omar', email: 'omar@example.com', password: PASSWORD });
seen.roles = [a.body.user.role, b.body.user.role];

// Someone who is not Galamane staff cannot use the portal.
const other = await browser.newPage();
await other.goto(url);
await other.fill('input[type=email]', 'asha@example.com');
await other.fill('input[type=password]', PASSWORD);
await other.click('text=Sign in');
seen.companyAdminRefused = await other.innerText('.error');

await page.click('text=Refresh');
await page.click('.company >> text=Blue Travel');
await page.screenshot({ path: join(shots, 'portal-companies.png') });
seen.nameShownAsText = (await page.innerText('.company summary b >> nth=0')).includes('<img') && (await page.title()) === 'Genie admin';
const blue = page.locator('.company', { hasText: 'Blue Travel' });
await blue.locator('.cap input').fill('200');
await blue.locator('.cap button').click();
await page.waitForSelector('text=0 of 200 reads');
await blue.locator('select').nth(1).selectOption('org_admin');
await page.waitForTimeout(300);
await blue.locator('text=Turn off company').click();
await page.click('dialog >> .btn.danger');
await page.waitForSelector('.chip.bad:has-text("Off")');
const status = async () => (await fetch(`${url}/api/company`, { headers: { authorization: `Bearer ${b.body.token}` } })).status;
seen.offLocksOut = await status();
await blue.locator('text=Turn on company').click();
await page.waitForSelector('.chip.bad', { state: 'detached' });
seen.onLetsIn = await status();
seen.ownCompanyHasNoOffButton = (await page.locator('.company', { hasText: 'Galamane Test' }).locator('text=Turn off company').count()) === 0;

await page.click('text=Invite codes');
await page.click('td >> text=Cancel');
await page.click('dialog >> text=Cancel code');
await page.waitForSelector('text=Cancelled');
seen.cancelledCode = (await post({ code })).body.code;
await page.screenshot({ path: join(shots, 'portal-invites.png') });
await page.reload();
await page.waitForSelector('h1:has-text("Companies")');
const second = await fetch(`${url}/api/auth/login`, { method: 'POST', body: JSON.stringify({ email: 'admin@example.com', password: PASSWORD }) }).then((r) => r.json() as any);
await page.click('.bar >> text=Change password');
const pw = page.locator('dialog input');
await pw.nth(0).fill('not it'); await pw.nth(1).fill('a brand new secret'); await pw.nth(2).fill('a brand new secret');
await page.click('dialog >> .btn.primary');
await page.waitForSelector('dialog >> text=current password is not right');
await page.screenshot({ path: join(shots, 'portal-password.png') });
await pw.nth(0).fill(PASSWORD);
await page.click('dialog >> .btn.primary');
await page.waitForSelector('text=Password changed');
await page.click('dialog >> text=Done');
await page.click('text=Refresh');
await page.waitForTimeout(500);
seen.stillSignedIn = await page.locator('h1:has-text("Companies")').count();
seen.otherDevice = (await fetch(`${url}/api/company`, { headers: { authorization: `Bearer ${second.token}` } })).status;
await page.click('text=Log out');
await page.waitForSelector('text=Admin portal');
console.log(JSON.stringify({ seen, errors }, null, 1));
await browser.close();
server.close();
process.exit(errors.length ? 1 : 0);
