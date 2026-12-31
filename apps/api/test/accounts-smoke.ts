/**
 * Drives a company's agency accounts in Chromium against the real endpoints and an in-memory Postgres. No live data.
 *   npm run build -w @genie/portal; npx tsx apps/api/test/accounts-smoke.ts [folder for screenshots and files]
 */
import bcrypt from 'bcryptjs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import * as schema from '../lib/schema.js';
import { startPortal } from './portal-server.js';

const shots = process.argv[2] ?? '.', PASSWORD = 'portal test password';
const { db, url, close } = await startPortal();
const passwordHash = await bcrypt.hash(PASSWORD, 4);
const [org] = await db.insert(schema.orgs).values({ name: 'Gulf Visa Services', phone: '+968 9000 0000', email: 'office@example.com' }).returning();
const [, op] = await db.insert(schema.users).values([
  { email: 'admin@example.com', name: 'Asha', passwordHash, role: 'org_admin', orgId: org.id }, { email: 'operator@example.com', name: 'Omar', passwordHash, orgId: org.id },
  { email: 'staff@example.com', name: 'Staff', passwordHash, role: 'genie_admin' },
]).returning();
await db.insert(schema.passengers).values(['ONE', 'TWO', 'THREE'].map((n, i) => ({ orgId: org.id, createdBy: op.id, name: `TEST PASSENGER ${n}`, passportNumber: `X000000${i + 1}`, nationality: i === 2 ? 'NPL' : 'IND', createdAt: new Date(Date.now() - i * 3_600_000) })));

const browser = await chromium.launch();
const errors: string[] = [], seen: Record<string, unknown> = {};
const day = (offset = 0) => { const d = new Date(Date.now() + offset * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function signIn(email: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/40[0-9]/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.fill('#email', email); await page.fill('#password', PASSWORD); await page.click('button:has-text("Sign in")');
  return page;
}
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const row = (p: Page, text: string) => p.getByRole('row').filter({ hasText: text });
const dialog = (p: Page) => p.getByRole('dialog');
const submit = async (p: Page, name: string) => { await dialog(p).getByRole('button', { name, exact: true }).click(); await dialog(p).waitFor({ state: 'detached' }); };
const go = (p: Page, name: RegExp) => p.getByRole('link', { name }).first().click();
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `accounts-${name}.png`), fullPage: true });
const balance = (p: Page, text: string) => p.getByTestId('balance').filter({ hasText: text }).waitFor();

// Accounts are off until Galamane turns them on.
const refused = await signIn('admin@example.com');
seen.off = await refused.getByRole('alert').innerText();
const staff = await signIn('staff@example.com');
await go(staff, /^Companies/); await staff.getByRole('link', { name: 'Gulf Visa Services' }).click();
await button(staff, 'Turn on accounts').click();
await staff.getByRole('alertdialog').getByRole('button', { name: 'Turn on' }).click();
await button(staff, 'Turn off accounts').waitFor();
await shot(staff, 'switch');

// The admin sets up the statement and an agency that already owes money.
const admin = await signIn('admin@example.com');
await admin.getByText('No agencies yet').waitFor();
await go(admin, /Statement details/);
const png = Buffer.from(await admin.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 400; const g = c.getContext('2d')!; g.fillStyle = '#5b3df5'; g.fillRect(0, 0, 1200, 400); g.fillStyle = '#fff'; g.font = '200px sans-serif'; g.fillText('TEST LOGO', 60, 270); return c.toDataURL().split(',')[1]; }), 'base64');
await admin.getByLabel('Logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
await admin.getByAltText('Your logo').waitFor();
await admin.getByLabel('Address').fill('Test Street 1\nMuscat, Oman');
await admin.getByLabel('Bank details').fill('Test Bank\nAccount 000 111 222');
await button(admin, 'Save').click();
await admin.getByText('Statement details saved').waitFor();
await shot(admin, 'settings');
await go(admin, /^Agencies/);
await button(admin, 'Add agency').click();
await dialog(admin).getByLabel('Agency name').fill('Blue Lagoon Travels');
await dialog(admin).getByLabel(/Opening balance \(/).fill('1,500.50');
await dialog(admin).getByLabel('Opening balance date').fill(day(-40));
await submit(admin, 'Add agency');
await button(admin, 'Add agency').click();
await dialog(admin).getByLabel('Agency name').fill('Palm Route Tours');
await dialog(admin).getByLabel(/Opening balance \(/).fill('11500');
await dialog(admin).getByLabel('This is').selectOption('advance');
await submit(admin, 'Add agency');

// The operator bills from the passport log: nothing is typed twice.
const page = await signIn('operator@example.com');
await page.getByText('3 passengers are not billed yet').click();
await row(page, 'TEST PASSENGER THREE').getByRole('button', { name: 'No charge' }).click();
await row(page, 'TEST PASSENGER THREE').waitFor({ state: 'detached' });
for (const [who, amount] of [['ONE', '8500'], ['TWO', '8,500']]) {
  await row(page, `TEST PASSENGER ${who}`).getByRole('button', { name: 'Bill' }).click();
  await dialog(page).getByLabel('Agency').selectOption({ label: 'Blue Lagoon Travels' });
  await dialog(page).getByLabel(/Amount/).fill(amount);
  if (who === 'ONE') await shot(page, 'bill');
  await submit(page, 'Add visa charge');
}
await page.getByText('No passenger matches').waitFor();
await page.getByRole('combobox', { name: 'Status' }).click(); await page.getByRole('option', { name: 'All passengers' }).click();
await row(page, 'Billed').first().waitFor();
seen.log = (await page.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
await shot(page, 'log');

// The statement, a payment, and a second visa for the same passport.
await go(page, /^Agencies/); await page.getByTestId('total').waitFor(); await page.getByRole('link', { name: 'Blue Lagoon Travels' }).click();
await balance(page, '₹18,500.50');
await button(page, 'Add payment').click();
await dialog(page).getByLabel(/Amount/).fill('10000'); await dialog(page).getByLabel('Payment mode').selectOption('Bank transfer'); await dialog(page).getByLabel('Note').fill('=1+1 Part payment');
await submit(page, 'Add payment');
await balance(page, '₹8,500.50');
await button(page, 'Add charge').click();
await dialog(page).getByLabel(/Amount/).fill('abc'); await dialog(page).getByLabel('Passenger name').fill('test passenger one'); await dialog(page).getByLabel('Passport number').fill('x 0000001'); await dialog(page).getByLabel('Nationality').selectOption('IND');
await dialog(page).getByRole('button', { name: 'Add visa charge' }).click();
seen.badAmount = await dialog(page).getByRole('alert').innerText();
await dialog(page).getByLabel(/Amount/).fill('9000');
await dialog(page).getByRole('button', { name: 'Add visa charge' }).click();
seen.repeat = await dialog(page).getByText('Is this a second visa?').innerText();
await shot(page, 'repeat');
await submit(page, 'Yes, charge again');
await balance(page, '₹17,500.50');
seen.operatorCanChange = await page.getByRole('button', { name: /^(Correct|Cancel|Edit agency)$/ }).count();

// The admin corrects one entry and cancels another.
await button(admin, 'Refresh').click();
await admin.getByRole('link', { name: 'Blue Lagoon Travels' }).click();
await row(admin, '₹9,000').getByRole('button', { name: 'Correct' }).click();
await dialog(admin).getByLabel(/Amount/).fill('9250.25');
await submit(admin, 'Save correction');
await balance(admin, '₹17,750.75');
await row(admin, 'TEST PASSENGER TWO').getByRole('button', { name: 'Cancel' }).click();
await dialog(admin).getByLabel('Reason').fill('Wrong passenger');
await submit(admin, 'Cancel entry');
await balance(admin, '₹9,250.75');
await admin.getByLabel('Show cancelled').check();
await row(admin, 'Reason: Wrong passenger').waitFor();
await admin.locator('[data-sonner-toast]').first().waitFor({ state: 'detached' });
await shot(admin, 'statement');
await button(admin, 'Corrections').click();
await dialog(admin).getByText('Reason: Wrong passenger').waitFor();
seen.corrections = (await dialog(admin).locator('li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').replace(/ · .*/, ''));
await shot(admin, 'corrections');
await admin.keyboard.press('Escape');

// The files carry the numbers on the screen.
const save = async (name: string) => { const wait = admin.waitForEvent('download'); await button(admin, name).click(); const d = await wait; await d.saveAs(join(shots, `statement.${name === 'PDF' ? 'pdf' : 'xlsx'}`)); return d.suggestedFilename(); };
seen.files = [await save('PDF'), await save('Excel')];
seen.totals = (await admin.locator('tbody tr').last().innerText()).trim().split(/\s+/);
await admin.getByLabel('From').fill(day(-1));
await row(admin, 'Balance before this period').waitFor();
seen.period = [(await row(admin, 'Balance before this period').innerText()).trim().split(/\t/).at(-1), await admin.getByTestId('balance').innerText()];
await button(admin, 'Show all dates').click();
await row(admin, 'Balance before this period').waitFor({ state: 'detached' });

// Editing the agency: the opening balance becomes an advance.
await button(admin, 'Edit agency').click();
seen.openingShown = await dialog(admin).getByLabel(/Opening balance \(/).inputValue();
await dialog(admin).getByLabel('This is').selectOption('advance');
await submit(admin, 'Save');
await balance(admin, '₹6,249.75');
await go(admin, /^Agencies/);
await admin.getByTestId('total').filter({ hasText: '₹6,249.75' }).waitFor();
seen.agencies = (await admin.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
await shot(admin, 'agencies');

// Phone
await page.setViewportSize({ width: 390, height: 844 });
seen.phoneOverflow = [];
for (const path of ['', 'passports']) {
  await page.goto(`${url}/#/${path}`); await page.locator('tbody tr').first().waitFor(); await page.waitForTimeout(200);
  (seen.phoneOverflow as boolean[]).push(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
}
await page.goto(`${url}/#/`); await page.getByRole('link', { name: 'Blue Lagoon Travels' }).click(); await page.getByTestId('balance').waitFor(); await page.waitForTimeout(200);
(seen.phoneOverflow as boolean[]).push(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth));
await shot(page, 'phone');
console.log(JSON.stringify({ seen, errors }, null, 1));
await browser.close();
close();
process.exit(errors.length ? 1 : 0);
