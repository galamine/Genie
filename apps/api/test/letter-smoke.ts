/**
 * Drives the sponsor letter screen in Chromium against the real endpoints and an in-memory Postgres. No live data; the letters are made up.
 *   npm run build -w @genie/portal; npx tsx apps/api/test/letter-smoke.ts [screenshot folder]
 */
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import * as schema from '../lib/schema.js';
import { startPortal } from './portal-server.js';

const shots = process.argv[2] ?? '.', PASSWORD = 'portal test password';
const { db, url, close } = await startPortal();
const passwordHash = await bcrypt.hash(PASSWORD, 4);
const [org] = await db.insert(schema.orgs).values({ name: 'Gulf Visa Services', ledger: true }).returning();
await db.insert(schema.users).values([
  { email: 'staff@example.com', name: 'Staff', passwordHash, role: 'genie_admin' }, { email: 'operator@example.com', name: 'Omar', passwordHash, orgId: org.id },
]);

const browser = await chromium.launch();
const errors: string[] = [];
async function signIn(email: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  await page.goto(url);
  await page.fill('#email', email); await page.fill('#password', PASSWORD); await page.click('button:has-text("Sign in")');
  return page;
}

// A made-up letter, as an image and as a PDF of three pages with the letter on the second.
const maker = await browser.newPage({ viewport: { width: 1000, height: 1414 } });
const letter = (title: string) => `<div style="height:1414px;padding:90px;box-sizing:border-box;font:24px Arial;break-after:page"><h1>${title}</h1><p>SPECIMEN, not a real letter</p>
  <div style="margin-top:380px;line-height:56px;text-align:right">${['Name', 'Nationality', 'Passport', 'Born'].map((t) => `<div>______________________________ :${t}</div>`).join('')}</div></div>`;
await maker.setContent(`<body style="margin:0">${letter('SPONSOR LETTER ONE')}</body>`);
const png = await maker.screenshot({ type: 'png' });
await maker.setContent(`<body style="margin:0">${['Cover', 'SPONSOR LETTER TWO', 'Back'].map(letter).join('')}</body>`);
const pdf = await maker.pdf({ width: '1000px', height: '1414px', printBackground: true });
await maker.close();

const page = await signIn('staff@example.com');
const button = (name: string) => page.getByRole('button', { name, exact: true });
const dialog = page.getByRole('dialog'), confirm = page.getByRole('alertdialog');
const inDialog = (name: string | RegExp) => dialog.getByRole('button', { name, exact: true });
const choose = (file: { name: string; mimeType: string; buffer: Buffer }) => dialog.getByLabel('Letter file').setInputFiles(file);
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `letter-${name}.png`) });
const stored = async () => (await db.select().from(schema.orgLetters))[0];
const drag = async (name: string, dx: number, dy: number) => {
  const handle = inDialog(`Move ${name}`);
  await handle.scrollIntoViewIfNeeded();
  const b = (await handle.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2); await page.mouse.move(x + dx, y + dy); await page.mouse.up();
};

// Missing: the badge in the list, the warning on the company, the banner in the company's own portal.
await page.getByRole('link', { name: /^Companies/ }).first().click();
await page.getByRole('row').filter({ hasText: 'Gulf Visa Services' }).getByText('Letter missing').waitFor();
await shot(page, 'list');
await page.getByRole('link', { name: 'Gulf Visa Services' }).click();
await page.getByRole('link', { name: /^Sponsor letter/ }).click();
await page.getByText('Genie cannot attach a letter').waitFor();
const operator = await signIn('operator@example.com');
const banner = operator.getByText('Your sponsor letter is not set up. Contact Galamane to add it.');
await banner.waitFor();
await shot(operator, 'banner');

// Files that are not a letter
await button('Add letter').click();
await choose({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
await dialog.getByText('This file type is not supported').waitFor();
await choose({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
await dialog.getByText('This image could not be opened').waitFor();
await choose({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
await dialog.getByText('This PDF could not be opened').waitFor();

// Add: nothing can be saved until all four values are placed.
await choose({ name: 'letter.png', mimeType: 'image/png', buffer: png });
await inDialog('Move name').waitFor();
await shot(page, 'new');
assert.equal(await inDialog('Save letter').isDisabled(), true);
const width = (await dialog.getByTestId('letter').boundingBox())!.width;
await drag('name', -width * 0.1, 40);
await dialog.getByText('1 of 4 values placed').waitFor();
await inDialog('Move nationality').focus();
await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Shift+ArrowDown');
await dialog.getByLabel('Passport number', { exact: true }).check();
assert.equal(await inDialog('Save letter').isDisabled(), true);
await dialog.getByLabel('Date of birth', { exact: true }).check();
await dialog.getByLabel('Try a long name').check();
const [name, limit] = [(await inDialog('Move name').boundingBox())!, await dialog.getByTestId('letter').boundingBox()];
assert.ok(name.x >= limit!.x + limit!.width * 0.1 - 8, 'a long name stays right of the limit');
await shot(page, 'placed');

// Closing asks first.
await page.keyboard.press('Escape');
await confirm.getByRole('button', { name: 'Keep working' }).click();
await inDialog('Save letter').click();
await dialog.waitFor({ state: 'detached' });
await page.getByText('Last changed').waitFor();
await shot(page, 'card');
const first = await stored();
assert.ok(Math.abs(first.layout.name.x - 0.7) < 0.005, `the name moved left: ${first.layout.name.x}`);
assert.deepEqual([first.layout.nationality, first.layout.passportNumber], [{ x: 0.769, y: 0.49 }, { x: 0.73, y: 0.52 }]);
assert.match(first.image, /^data:image\/jpeg;base64,\/9j\//);

// The company's banner goes away.
await operator.getByRole('button', { name: 'Refresh' }).first().click();
await banner.waitFor({ state: 'detached' });

// View: the saved positions come back, and can be moved without a new scan.
await button('View').click();
await inDialog('Move name').waitFor();
assert.equal(await inDialog('Save letter').isDisabled(), true);
await inDialog('Move date of birth').focus(); await page.keyboard.press('ArrowUp');
await inDialog('Save letter').click();
await dialog.waitFor({ state: 'detached' });
const moved = await stored();
assert.equal(moved.image, first.image); assert.equal(moved.layout.dateOfBirth.y, 0.549);

// Replace with page 2 of a PDF. It starts from the old positions, and each must be confirmed again.
await button('Replace').click();
await choose({ name: 'letter.pdf', mimeType: 'application/pdf', buffer: pdf });
await dialog.getByText('Which page is the letter?').waitFor();
await shot(page, 'pages');
await inDialog('Page 2').click();
await dialog.getByText('0 of 4 values placed').waitFor();
await shot(page, 'pdf');
const ink = await dialog.locator('canvas').evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height / 4).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n++; return n; });
assert.ok(ink > 500, 'the PDF page is drawn with its text');
assert.equal((await stored()).image, first.image, 'the old letter stays until Save');
for (const label of ['Name', 'Nationality', 'Passport number', 'Date of birth']) await dialog.getByLabel(label, { exact: true }).check();
await inDialog('Save letter').click();
await dialog.waitFor({ state: 'detached' });
const replaced = await stored();
assert.notEqual(replaced.image, first.image); assert.deepEqual(replaced.layout, moved.layout);

// Remove
await button('Remove').click();
await confirm.getByRole('button', { name: 'Remove' }).click();
await button('Add letter').waitFor();
assert.equal(await stored(), undefined);

// The log says what was done, and never holds the image.
await page.getByRole('link', { name: 'Audit log' }).first().click();
await page.getByRole('row').filter({ hasText: 'Removed' }).waitFor();
assert.deepEqual((await page.getByRole('row').filter({ hasText: 'Sponsor letter' }).allInnerTexts()).map((t) => t.split('\t')[4].trim()), ['Removed', 'Replaced', 'Values moved', 'Added']);
assert.ok(!JSON.stringify(await db.select().from(schema.adminAudit)).includes('base64'));

// Phone
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${url}/#/companies/${org.id}?tab=letter`);
await button('Add letter').click();
await choose({ name: 'letter.png', mimeType: 'image/png', buffer: png });
await inDialog('Move name').waitFor();
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
assert.equal(await dialog.evaluate((d) => d.scrollWidth > d.clientWidth), false);
const inView = await inDialog('Move name').evaluate((b) => { const r = b.getBoundingClientRect(), p = b.closest('.overflow-auto')!.getBoundingClientRect(); return r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom; });
assert.ok(inView, 'the letter opens at the values');
await shot(page, 'phone');

console.log(errors.length ? errors : 'Sponsor letter screen: all good');
await browser.close();
close();
process.exit(errors.length ? 1 : 0);
