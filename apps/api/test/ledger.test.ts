/** Agency accounts against an in-memory Postgres. Never touches a real database. */
import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../lib/schema.js';

const pg = new PGlite();
const testDb = drizzle(pg, { schema });
vi.mock('../lib/db.js', () => ({ db: () => testDb, schema }));
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
const read = vi.fn();
vi.mock('../lib/read.js', () => ({ readPassport: () => read() }));

const company = await import('../api/company.js');
const extract = await import('../api/extract.js');
const health = await import('../api/health.js');
const companies = await import('../api/admin/companies.js');
const { signToken } = await import('../lib/http.js');

const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const noTerms = { usualPrice: null, creditLimit: null };
const uuid = () => crypto.randomUUID();
let admin = '', operator = '', stranger = '', staff = '', orgId = '';

async function send(method: 'GET' | 'POST', token: string, query: string, body?: unknown) {
  const h = method === 'GET' ? company.GET : company.POST;
  const res = await h(new Request(`http://test/${query}`, { method, headers: { authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }));
  return { status: res.status, body: (await res.json()) as any };
}
const get = async (query: string, token = operator) => (await send('GET', token, `?ledger=${query}`)).body;
const post = (token: string, body: object) => send('POST', token, '', body);
const agencyNamed = async (name: string) => (await get('agencies')).agencies.find((a: { name: string }) => a.name === name);
const newAgency = async (name: string, opening = 0, date = day(-60)) => {
  expect((await post(admin, { do: 'addAgency', ...noTerms, name, opening: { amount: opening, date } })).status).toBe(200);
  return (await agencyNamed(name)).id as string;
};
let n = 0;
const charge = (agencyId: string, more: object = {}) => ({ do: 'addCharge', id: uuid(), passengerId: null, agencyId, amount: 850_000, date: day(), name: 'RAVI SAMPLE', passportNumber: `X${1000 + n++}`, nationality: 'IND', ...more });
const payment = (agencyId: string, more: object = {}) => ({ do: 'addPayment', id: uuid(), agencyId, amount: 1_000_000, date: day(), mode: 'Cash', note: '', ...more });

async function readPassport(token: string, passportNumber: string | null, givenNames = 'RAVI', query = '') {
  read.mockResolvedValue({
    raw: { images: [{ index: 0, page_type: 'data_page' }], data_page: { passport_number: 'X1', mrz_line2: 'X' } },
    verified: { profile: { givenNames, surname: 'SAMPLE', passportNumber, nationality: 'IND', dateOfBirth: '1990-01-01', motherName: 'SECRET' }, status: {}, warnings: [], mrz: { present: true, checkDigitsValid: true } },
    usage: { model: 'test', tokensIn: 1, tokensOut: 1 },
  });
  const form = new FormData();
  form.append('front', new File(['x'], 'front.jpg', { type: 'image/jpeg' }));
  const res = await extract.POST(new Request(`http://test/?portal=t${query}`, { method: 'POST', body: form, headers: { authorization: `Bearer ${token}` } }));
  return (await res.json()) as any;
}

beforeAll(async () => {
  for (const s of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(s);
  const [a, b] = await testDb.insert(schema.orgs).values([{ name: 'Visa Co', ledger: true }, { name: 'Other Co', ledger: true }]).returning();
  orgId = a.id;
  const people = await testDb.insert(schema.users).values([
    { email: 'admin@a.com', name: 'Asha', passwordHash: 'x', role: 'org_admin', orgId: a.id }, { email: 'op@a.com', name: 'Omar', passwordHash: 'x', orgId: a.id },
    { email: 'admin@b.com', passwordHash: 'x', role: 'org_admin', orgId: b.id }, { email: 'staff@g.com', passwordHash: 'x', role: 'genie_admin', orgId: a.id },
  ]).returning();
  [admin, operator, stranger, staff] = await Promise.all(people.map((p) => signToken(p.id)));
}, 60_000);

describe('who can use the accounts', () => {
  it('refuses Galamane staff, signed-out people and companies that have not turned accounts on', async () => {
    expect((await send('GET', staff, '?ledger=agencies')).body.code).toBe('NOT_ALLOWED');
    expect((await post(staff, charge(uuid()))).body.code).toBe('NOT_ALLOWED');
    expect((await send('GET', 'nonsense', '?ledger=agencies')).status).toBe(401);
    await testDb.update(schema.orgs).set({ ledger: false }).where(eq(schema.orgs.id, orgId));
    expect((await send('GET', admin, '?ledger=agencies')).body.code).toBe('LEDGER_OFF');
    expect((await send('GET', admin, '')).body.ledger).toBe(false);
    expect((await readPassport(operator, 'OFF1')).passenger).toBeNull();
    expect(await testDb.select().from(schema.passengers)).toHaveLength(0); // nothing is kept
    const on = await companies.PATCH(new Request('http://test/', { method: 'PATCH', body: JSON.stringify({ id: orgId, ledger: true }), headers: { authorization: `Bearer ${staff}` } }));
    expect(on.status).toBe(200);
    expect(await testDb.select().from(schema.adminAudit)).toEqual([expect.objectContaining({ action: 'company.ledger', before: false, after: true })]);
    expect((await send('GET', operator, '')).body.ledger).toBe(true);
  });

  it('an operator adds charges and payments, but cannot correct, cancel, or change agencies and settings', async () => {
    const id = await newAgency('Rights');
    const c = charge(id), p = payment(id);
    expect((await post(operator, c)).body).toEqual({ saved: true });
    expect((await post(operator, p)).body).toEqual({ saved: true });
    for (const body of [
      { do: 'cancel', id: c.id, reason: 'x' }, { do: 'correct', id: p.id, set: { kind: 'payment', agencyId: id, amount: 1, date: day(), mode: 'Cash', note: null } },
      { do: 'addAgency', ...noTerms, name: 'Mine', opening: { amount: 0, date: day() } }, { do: 'changeAgency', ...noTerms, id, name: 'Renamed', active: false },
      { do: 'settings', currency: 'OMR', address: null, bankDetails: null, logo: null }, { do: 'importAgencies', agencies: [{ name: 'Mine', amount: 0, date: day() }] },
    ]) expect(await post(operator, body)).toMatchObject({ status: 403, body: { code: 'NOT_ALLOWED' } });
    expect((await agencyNamed('Rights')).balance).toBe(850_000 - 1_000_000);
  });

  it('one company can neither see nor touch the accounts of another', async () => {
    const id = await newAgency('Private');
    const c = charge(id), { passenger } = await readPassport(operator, 'PRIV1');
    await post(operator, c);
    expect((await get('agencies', stranger)).agencies).toEqual([]);
    expect((await get('passengers', stranger)).rows).toEqual([]);
    expect((await get(`statement&agency=${id}`, stranger)).code).toBe('AGENCY_GONE');
    expect((await get(`changes&agency=${id}`, stranger)).rows).toEqual([]);
    const theirs = (await post(stranger, { do: 'addAgency', ...noTerms, name: 'Private', opening: { amount: 0, date: day() } }), (await get('agencies', stranger)).agencies[0].id);
    expect((await post(stranger, charge(id))).body.code).toBe('AGENCY_GONE');
    expect((await post(stranger, payment(id))).body.code).toBe('AGENCY_GONE');
    expect((await post(stranger, charge(theirs, { passengerId: passenger.id }))).body.code).toBe('ENTRY_GONE');
    expect((await post(stranger, { do: 'cancel', id: c.id, reason: 'x' })).body.code).toBe('ENTRY_GONE');
    expect((await post(stranger, { do: 'correct', id: c.id, set: { kind: 'charge', agencyId: theirs, amount: 1, date: day(), name: 'A', passportNumber: 'B', nationality: 'IND' } })).body.code).toBe('ENTRY_GONE');
    expect((await post(stranger, { do: 'noCharge', id: passenger.id, on: true })).body.code).toBe('ENTRY_GONE');
    expect((await post(stranger, { do: 'changeAgency', ...noTerms, id, name: 'Taken', active: false })).body.code).toBe('AGENCY_GONE');
    await post(stranger, { do: 'updatePassenger', id: passenger.id, name: 'HACK', passportNumber: 'H', nationality: 'IND' });
    // Nor can an admin move an entry to another company's agency.
    expect((await post(admin, { do: 'correct', id: c.id, set: { kind: 'charge', agencyId: theirs, amount: 1, date: day(), name: 'A', passportNumber: 'B', nationality: 'IND' } })).body.code).toBe('AGENCY_GONE');
    expect((await get('passengers&search=priv1')).rows[0]).toMatchObject({ name: 'RAVI SAMPLE', status: 'unbilled' });
    expect((await agencyNamed('Private')).balance).toBe(850_000);
  });
});

describe('invoice numbers and visa types', () => {
  const rows = async (id: string) => (await get(`statement&agency=${id}`)).rows as { id: string; visaType: string | null; invoiceNumber: number | null }[];

  it('gives each charge the next number of the company, once, and keeps it after a correction', async () => {
    const id = await newAgency('Numbers'), other = await newAgency('Numbers 2');
    const a = charge(id, { visaType: 'Oman 10 days visa' }), b = charge(other), c = charge(id);
    for (const x of [a, a, b]) expect((await post(operator, x)).body).toEqual({ saved: true }); // a is sent twice
    await post(operator, payment(id)); await post(operator, c);
    const [first, paid, last] = await rows(id), [middle] = await rows(other);
    expect([middle.invoiceNumber! - first.invoiceNumber!, last.invoiceNumber! - first.invoiceNumber!, paid.invoiceNumber]).toEqual([1, 2, null]);
    expect([first.visaType, middle.visaType]).toEqual(['Oman 10 days visa', null]);
    const set = { kind: 'charge', agencyId: id, amount: 1, date: day(), name: 'A', passportNumber: 'B', nationality: 'IND' };
    await post(admin, { do: 'correct', id: a.id, set }); // a page from before visa types leaves it as it is
    expect((await rows(id))[0]).toMatchObject({ visaType: 'Oman 10 days visa', invoiceNumber: first.invoiceNumber });
    await post(admin, { do: 'correct', id: a.id, set: { ...set, visaType: 'Oman 30 days visa' } });
    expect((await rows(id))[0]).toMatchObject({ visaType: 'Oman 30 days visa', invoiceNumber: first.invoiceNumber });
    expect((await get(`changes&agency=${id}`)).rows[0]).toMatchObject({ before: { visaType: 'Oman 10 days visa' }, after: { visaType: 'Oman 30 days visa' } });
    expect((await post(operator, charge(id, { visaType: 'Moon visa' }))).status).toBe(400);
  });

  it('a refused charge uses no number, and charges at the same time get different ones', async () => {
    const id = await newAgency('Together'), off = await newAgency('Switched off');
    await post(admin, { do: 'changeAgency', ...noTerms, id: off, name: 'Switched off', active: false });
    await post(operator, charge(id));
    expect((await post(operator, charge(off))).body.code).toBe('AGENCY_GONE');
    await Promise.all([1, 2, 3].map(() => post(operator, charge(id))));
    const got = (await rows(id)).map((r) => r.invoiceNumber!).sort((x, y) => x - y);
    expect(got.map((x) => x - got[0])).toEqual([0, 1, 2, 3]);
  });

  it('numbers old charges once, oldest first, and goes on from there', async () => {
    const id = await newAgency('Old charges'), old = [charge(id), charge(id)];
    for (const c of old) await post(operator, c);
    const { numberOldCharges } = await import('../lib/ledger.js');
    expect(await numberOldCharges()).toBe(0);
    await testDb.update(schema.ledgerEntries).set({ invoiceNumber: null }).where(eq(schema.ledgerEntries.agencyId, id));
    expect(await numberOldCharges()).toBe(2);
    await post(operator, charge(id));
    const got = await rows(id);
    expect(got.map((r) => r.id).slice(0, 2)).toEqual(old.map((c) => c.id));
    expect(got.map((r) => r.invoiceNumber! - got[0].invoiceNumber!)).toEqual([0, 1, 2]);
  });
});

describe('balances and statements', () => {
  it('follows the example: two visas at 8,500, a payment of 10,000, balance 7,000', async () => {
    const id = await newAgency('Example');
    await post(operator, charge(id)); await post(operator, charge(id)); await post(operator, payment(id));
    expect(await agencyNamed('Example')).toMatchObject({ visas: 2, charged: 1_700_000, paid: 1_000_000, balance: 700_000 });
    await post(operator, payment(id, { amount: 1_000_000 }));
    expect((await agencyNamed('Example')).balance).toBe(-300_000); // an advance
    await post(operator, charge(id));
    expect((await agencyNamed('Example')).balance).toBe(550_000); // used up by the next visa
  });

  it('shows a period with what was owed before it, and the same totals as the agency list', async () => {
    const id = await newAgency('Period', 500_000, day(-30));
    await post(operator, charge(id, { date: day(-20) }));
    await post(operator, payment(id, { date: day(-10), note: 'Part payment', mode: 'UPI' }));
    await post(operator, charge(id, { date: day(-5), amount: 900_001 }));
    const all = await get(`statement&agency=${id}`);
    expect(all.rows.map((r: any) => [r.kind, r.debit, r.credit, r.balance])).toEqual([
      ['opening', 500_000, 0, 500_000], ['charge', 850_000, 0, 1_350_000], ['payment', 0, 1_000_000, 350_000], ['charge', 900_001, 0, 1_250_001],
    ]);
    expect(all.totals).toEqual({ debit: 2_250_001, credit: 1_000_000, balance: 1_250_001 });
    expect((await agencyNamed('Period')).balance).toBe(all.totals.balance);
    expect(all.rows[2]).toMatchObject({ mode: 'UPI', note: 'Part payment', addedBy: 'Omar', date: day(-10) });
    const part = await get(`statement&agency=${id}&from=${day(-10)}&to=${day(-6)}`);
    expect(part).toMatchObject({ broughtForward: 1_350_000, totals: { debit: 0, credit: 1_000_000, balance: 350_000 } });
    expect(part.rows).toHaveLength(1);
  });

  it('an opening advance counts as a credit', async () => {
    const id = await newAgency('Early payer', -200_000);
    expect((await get(`statement&agency=${id}`)).totals).toEqual({ debit: 0, credit: 200_000, balance: -200_000 });
  });

  it('saves an entry once when it is sent twice', async () => {
    const id = await newAgency('Twice'), c = charge(id), p = payment(id);
    for (const body of [c, c, p, p]) expect((await post(operator, body)).body.saved).toBe(true);
    expect(await agencyNamed('Twice')).toMatchObject({ visas: 1, charged: 850_000, paid: 1_000_000 });
  });

  it('refuses bad amounts, dates and details', async () => {
    const id = await newAgency('Strict');
    for (const more of [{ amount: 0 }, { amount: -5 }, { amount: 1.5 }, { date: day(3) }, { date: '2026-02-31' }, { name: ' ' }, { passportNumber: '--' }, { nationality: 'India' }])
      expect((await post(operator, charge(id, more))).body.code).toBe('LEDGER_DETAILS');
    expect((await post(operator, payment(id, { mode: 'Gold' }))).body.code).toBe('LEDGER_DETAILS');
    expect((await agencyNamed('Strict')).balance).toBe(0);
  });
});

describe('corrections', () => {
  it('a cancelled entry stays with its reason and stops counting', async () => {
    const id = await newAgency('Cancel'), c = charge(id);
    await post(operator, c);
    expect((await post(admin, { do: 'cancel', id: c.id, reason: ' ' })).body.code).toBe('LEDGER_DETAILS');
    expect((await post(admin, { do: 'cancel', id: c.id, reason: 'Wrong person' })).status).toBe(200);
    expect(await agencyNamed('Cancel')).toMatchObject({ visas: 0, balance: 0 });
    const s = await get(`statement&agency=${id}`);
    expect(s.rows).toEqual([expect.objectContaining({ id: c.id, cancelReason: 'Wrong person', debit: 850_000, balance: 0 })]);
    expect(s.totals).toEqual({ debit: 0, credit: 0, balance: 0 });
    expect((await post(admin, { do: 'cancel', id: c.id, reason: 'again' })).body.code).toBe('ENTRY_GONE');
    expect((await get(`changes&agency=${id}`)).rows).toEqual([expect.objectContaining({ action: 'cancel', by: 'Asha', before: expect.objectContaining({ amount: 850_000 }), after: { reason: 'Wrong person' } })]);
  });

  it('keeps the old values, who and when, and can move a charge to the right agency', async () => {
    const wrong = await newAgency('Wrong'), right = await newAgency('Right'), c = charge(wrong);
    await post(operator, c);
    const set = { kind: 'charge', agencyId: right, amount: 900_000, date: day(-1), name: 'RAVI KUMAR', passportNumber: c.passportNumber, nationality: 'NPL' };
    for (let i = 0; i < 2; i++) expect((await post(admin, { do: 'correct', id: c.id, set })).status).toBe(200);
    expect([(await agencyNamed('Wrong')).balance, (await agencyNamed('Right')).balance]).toEqual([0, 900_000]);
    for (const a of [wrong, right]) {
      const { rows } = await get(`changes&agency=${a}`);
      expect(rows).toHaveLength(1); // the second time changed nothing
      expect(rows[0]).toMatchObject({ action: 'correct', by: 'Asha', before: { agency: 'Wrong', amount: 850_000, date: day(), name: 'RAVI SAMPLE' }, after: { agency: 'Right', amount: 900_000, date: day(-1), name: 'RAVI KUMAR' } });
    }
    expect((await post(admin, { do: 'correct', id: c.id, set: { kind: 'payment', agencyId: right, amount: 1, date: day(), mode: 'Cash', note: null } })).body.code).toBe('ENTRY_GONE');
  });

  it('an opening balance can be corrected but not cancelled', async () => {
    const id = await newAgency('Opening', 100);
    const { opening } = await get(`statement&agency=${id}`);
    expect((await post(admin, { do: 'cancel', id: opening.id, reason: 'x' })).body.code).toBe('ENTRY_GONE');
    await post(admin, { do: 'correct', id: opening.id, set: { kind: 'opening', amount: 0, date: day(-1) } });
    expect(await get(`statement&agency=${id}`)).toMatchObject({ rows: [], opening: { amount: 0 }, totals: { balance: 0 } });
  });

  it('agency names are unique, and an agency that is off takes no new entries', async () => {
    const id = await newAgency('Unique');
    expect((await post(admin, { do: 'addAgency', ...noTerms, name: 'UNIQUE', opening: { amount: 0, date: day() } })).body.code).toBe('AGENCY_EXISTS');
    await post(admin, { do: 'changeAgency', ...noTerms, id, name: 'Unique Tours', active: false });
    expect((await post(operator, charge(id))).body.code).toBe('AGENCY_GONE');
    expect((await post(operator, payment(id))).body.code).toBe('AGENCY_GONE');
    expect((await get(`changes&agency=${id}`)).rows[0]).toMatchObject({ action: 'agency', before: { agency: 'Unique', active: true }, after: { agency: 'Unique Tours', active: false } });
  });

  it('the currency is fixed once there are amounts', async () => {
    const logo = 'data:image/png;base64,AAAA', set = { do: 'settings', address: 'Kochi', bankDetails: 'IBAN', logo };
    expect((await post(admin, { ...set, currency: 'OMR' })).body.code).toBe('CURRENCY_LOCKED');
    expect((await post(admin, { ...set, currency: 'INR' })).status).toBe(200);
    expect(await get('settings')).toMatchObject({ company: 'Visa Co', currency: 'INR', address: 'Kochi', bankDetails: 'IBAN', logo });
    expect((await post(stranger, { ...set, currency: 'OMR' })).status).toBe(200);
    expect((await get('agencies', stranger)).currency).toBe('OMR');
    expect((await post(admin, { ...set, currency: 'INR', logo: 'data:image/svg+xml;base64,AAAA' })).body.code).toBe('LEDGER_DETAILS');
  });
});

describe('passport log', () => {
  const find = async (number: string) => (await get(`passengers&search=${number}`)).rows;

  it('a read from an older extension appears as Not billed, with three details only, and becomes Billed', async () => {
    const id = await newAgency('Log'), before = (await get('agencies')).unbilled;
    const { passenger } = await readPassport(operator, 'l 100-1');
    expect(passenger).toEqual({ id: expect.any(String), billed: false, filled: true });
    expect((await get('agencies')).unbilled).toBe(before + 1);
    expect(await find('L1001')).toEqual([expect.objectContaining({ id: passenger.id, name: 'RAVI SAMPLE', nationality: 'IND', status: 'unbilled', readBy: 'Omar' })]);
    expect(JSON.stringify(await testDb.select().from(schema.passengers))).not.toMatch(/SECRET|1990/);
    // The operator corrected the name before billing.
    await post(operator, charge(id, { passengerId: passenger.id, passportNumber: 'L1001', name: 'RAVI S SAMPLE' }));
    expect(await find('L1001')).toEqual([expect.objectContaining({ name: 'RAVI S SAMPLE', status: 'billed', agency: 'Log', amount: 850_000 })]);
    expect((await get('passengers&status=unbilled&search=L1001')).total).toBe(0);
    expect((await get('passengers&status=billed&search=l1001')).total).toBe(1);
  });

  it('allows one active charge per passenger, even at the same moment', async () => {
    const id = await newAgency('Single'), { passenger } = await readPassport(operator, 'S1');
    const tries = await Promise.all([1, 2, 3].map(() => post(operator, charge(id, { passengerId: passenger.id, passportNumber: 'S1' }))));
    expect(tries.map((t) => t.body.code ?? 'ok').sort()).toEqual(['ALREADY_BILLED', 'ALREADY_BILLED', 'ok']);
    expect((await post(operator, { do: 'noCharge', id: passenger.id, on: true })).body.code).toBe('ENTRY_GONE');
    const [entry] = (await get(`statement&agency=${id}`)).rows;
    await post(admin, { do: 'cancel', id: entry.id, reason: 'Wrong amount' });
    expect((await find('S1'))[0].status).toBe('unbilled');
    expect((await post(operator, charge(id, { passengerId: passenger.id, passportNumber: 'S1' }))).body.saved).toBe(true);
  });

  it('warns about the same passport within 30 days, and continues when told to', async () => {
    const id = await newAgency('Repeat');
    await post(operator, charge(id, { passportNumber: 'R1', date: day(-30) }));
    const again = charge(id, { passportNumber: 'r 1' });
    expect((await post(operator, again)).body).toEqual({ saved: false, repeat: { date: day(-30), agency: 'Repeat' } });
    expect((await agencyNamed('Repeat')).visas).toBe(1);
    expect((await post(operator, { ...again, repeatOk: true })).body.saved).toBe(true);
    await post(operator, charge(id, { passportNumber: 'R2', date: day(-31) }));
    expect((await post(operator, charge(id, { passportNumber: 'R2' }))).body.saved).toBe(true);
  });

  it('No charge can be set and taken back', async () => {
    const { passenger } = await readPassport(operator, 'N1');
    await post(operator, { do: 'noCharge', id: passenger.id, on: true });
    expect((await find('N1'))[0].status).toBe('free');
    expect((await get('passengers&status=free&search=N1')).total).toBe(1);
    await post(operator, { do: 'noCharge', id: passenger.id, on: false });
    expect((await find('N1'))[0].status).toBe('unbilled');
  });

  it('reading the same passport again does not add a second passenger', async () => {
    const id = await newAgency('Again'), first = await readPassport(operator, 'A1');
    const second = await readPassport(operator, 'A1', 'RAVI K');
    expect(second.passenger).toEqual(first.passenger);
    expect(await find('A1')).toEqual([expect.objectContaining({ name: 'RAVI K SAMPLE' })]);
    await post(operator, charge(id, { passengerId: first.passenger.id, passportNumber: 'A1' }));
    expect((await readPassport(operator, 'A1', 'OTHER')).passenger).toEqual({ ...first.passenger, billed: true });
    expect((await find('A1'))[0].name).toBe('RAVI SAMPLE');
    await testDb.update(schema.passengers).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(schema.passengers.id, first.passenger.id));
    expect((await readPassport(operator, 'A1')).passenger.id).not.toBe(first.passenger.id);
    // Two unreadable numbers are two passengers.
    expect((await readPassport(operator, null)).passenger.id).not.toBe((await readPassport(operator, null)).passenger.id);
  });

  const readNew = async (number: string, name?: string) => (await readPassport(operator, number, name, '&fills=1')).passenger;
  const status = async (number: string) => (await find(number)).map((p: any) => p.status);
  const reads = async (number: string, view: string) => (await get(`passengers&status=${view}&search=${number}`)).total;

  it('a read is Read only and not counted until the portal is filled, and never goes back', async () => {
    const before = (await get('agencies')).unbilled, first = await readNew('F1');
    expect(first).toEqual({ id: expect.any(String), billed: false, filled: false });
    expect(await status('F1')).toEqual(['read']);
    expect([await reads('F1', 'read'), await reads('F1', 'unbilled'), (await get('agencies')).unbilled]).toEqual([1, 0, before]);
    expect(await readNew('F1')).toEqual(first);
    // Edits alone do not count, and another company cannot fill it.
    await post(operator, { do: 'updatePassenger', id: first.id, name: 'RAVI S', passportNumber: 'F1', nationality: 'IND' });
    expect((await post(stranger, { do: 'filled', id: first.id })).body.code).toBe('ENTRY_GONE');
    expect((await post(staff, { do: 'filled', id: first.id })).body.code).toBe('NOT_ALLOWED');
    expect(await status('F1')).toEqual(['read']);
    for (let i = 0; i < 2; i++) expect((await post(operator, { do: 'filled', id: first.id })).body).toEqual({ saved: true });
    expect([await reads('F1', 'read'), await reads('F1', 'unbilled'), (await get('agencies')).unbilled]).toEqual([0, 1, before + 1]);
    expect(await readNew('F1')).toEqual({ ...first, filled: true });
    expect(await status('F1')).toEqual(['unbilled']);
  });

  it('a second read by an older extension moves Read only to Not billed', async () => {
    const { id } = await readNew('F2');
    expect((await readPassport(operator, 'F2')).passenger).toEqual({ id, billed: false, filled: true });
    expect(await status('F2')).toEqual(['unbilled']);
  });

  it('a Read only passenger can be billed or marked No charge, and undoing either leaves Not billed', async () => {
    const agency = await newAgency('Read only'), a = await readNew('F3'), b = await readNew('F4');
    expect((await post(operator, charge(agency, { passengerId: a.id, passportNumber: 'F3' }))).body.saved).toBe(true);
    expect(await status('F3')).toEqual(['billed']);
    await post(admin, { do: 'cancel', id: (await get(`statement&agency=${agency}`)).rows[0].id, reason: 'Wrong' });
    await post(operator, { do: 'noCharge', id: b.id, on: true });
    expect(await status('F4')).toEqual(['free']);
    await post(operator, { do: 'noCharge', id: b.id, on: false });
    expect([await status('F3'), await status('F4')]).toEqual([['unbilled'], ['unbilled']]);
  });

  it('removes Read only passengers after 30 days, and keeps filled and marked ones for 90', async () => {
    const ids = [];
    for (const number of ['KEEP1', 'KEEP2', 'KEEP3', 'KEEP4']) ids.push((await readNew(number)).id);
    await post(operator, { do: 'filled', id: ids[1] }); await post(operator, { do: 'noCharge', id: ids[2], on: true });
    const age = (days: number, who: string) => testDb.update(schema.passengers).set({ createdAt: sql`now() - ${`${days} days`}::interval` }).where(eq(schema.passengers.id, who));
    await age(31, ids[0]); await age(31, ids[1]); await age(31, ids[2]); await age(29, ids[3]);
    await health.GET(new Request('http://test/', { headers: { 'user-agent': 'vercel-cron/1.0' } }));
    expect((await find('KEEP')).map((p: any) => p.passportNumber).sort()).toEqual(['KEEP2', 'KEEP3', 'KEEP4']);
  });

  it('removes passengers who were never billed after 90 days, and keeps the others', async () => {
    const id = await newAgency('Old');
    const ids: string[] = [];
    for (const number of ['OLD1', 'OLD2', 'OLD3']) ids.push((await readPassport(operator, number)).passenger.id);
    await post(operator, charge(id, { passengerId: ids[1], passportNumber: 'OLD2' }));
    const age = (days: number, who: string) => testDb.update(schema.passengers).set({ createdAt: sql`now() - ${`${days} days`}::interval` }).where(eq(schema.passengers.id, who));
    await age(91, ids[0]); await age(91, ids[1]); await age(89, ids[2]);
    await health.GET(new Request('http://test/'));
    expect(await find('OLD')).toHaveLength(3); // only the daily job cleans up
    expect((await health.GET(new Request('http://test/', { headers: { 'user-agent': 'vercel-cron/1.0' } }))).status).toBe(200);
    expect((await find('OLD')).map((p: any) => p.passportNumber).sort()).toEqual(['OLD2', 'OLD3']);
  });
});

describe('import, prices and limits', () => {
  it('adds every agency with its opening balance, or none of them', async () => {
    const before = (await get('agencies')).agencies.length, date = day(-3);
    const send = (...names: [string, number][]) => post(admin, { do: 'importAgencies', agencies: names.map(([name, amount]) => ({ name, amount, date })) });
    await newAgency('Imported before');
    expect((await send(['Import A', 100], ['IMPORTED BEFORE', 5])).body.code).toBe('AGENCY_EXISTS');
    expect((await send(['Import A', 100], ['import a', 5])).body.code).toBe('AGENCY_EXISTS');
    expect((await send(['Import A', 1.5])).body.code).toBe('LEDGER_DETAILS');
    expect((await send()).body.code).toBe('LEDGER_DETAILS');
    expect((await get('agencies')).agencies).toHaveLength(before + 1);
    expect((await send(['Import A', 100], ["Import'; B", -250], ['Import C', 0])).body).toEqual({ saved: true });
    expect([(await agencyNamed('Import A')).balance, (await agencyNamed("Import'; B")).balance, (await agencyNamed('Import C')).balance]).toEqual([100, -250, 0]);
    expect((await get(`statement&agency=${(await agencyNamed('Import C')).id}`)).opening).toMatchObject({ amount: 0, date }); // can be corrected later
    expect((await get('agencies', stranger)).agencies.map((a: any) => a.name)).not.toContain('Import A');
  });

  it('keeps a usual price and a credit limit, with their history, and they fix the currency too', async () => {
    const id = await newAgency('Terms');
    await post(admin, { do: 'changeAgency', id, name: 'Terms', active: true, usualPrice: 850_000, creditLimit: 5_000_000 });
    expect(await agencyNamed('Terms')).toMatchObject({ usualPrice: 850_000, creditLimit: 5_000_000 });
    expect((await get(`statement&agency=${id}`)).agency).toMatchObject({ usualPrice: 850_000, creditLimit: 5_000_000 });
    expect((await get(`changes&agency=${id}`)).rows).toEqual([expect.objectContaining({ before: { agency: 'Terms', active: true, ...noTerms }, after: { agency: 'Terms', active: true, usualPrice: 850_000, creditLimit: 5_000_000 } })]);
    expect((await post(admin, { do: 'changeAgency', id, name: 'Terms', active: true, usualPrice: 0, creditLimit: null })).body.code).toBe('LEDGER_DETAILS');
    // Going over the limit is only a warning on the screen.
    expect((await post(operator, charge(id, { amount: 6_000_000 }))).body.saved).toBe(true);
    const [c] = await testDb.insert(schema.orgs).values({ name: 'Fresh Co', ledger: true }).returning();
    const [u] = await testDb.insert(schema.users).values({ email: 'admin@c.com', passwordHash: 'x', role: 'org_admin', orgId: c.id }).returning();
    const fresh = await signToken(u.id), settings = { do: 'settings', currency: 'OMR', address: null, bankDetails: null, logo: null };
    await post(fresh, { do: 'addAgency', name: 'Priced', usualPrice: 100, creditLimit: null, opening: { amount: 0, date: day() } });
    expect((await post(fresh, settings)).body.code).toBe('CURRENCY_LOCKED');
  });
});

describe('reports', () => {
  const aged = async (name: string, on = day()) => (await get(`ages&on=${on}`)).rows.find((r: any) => r.name === name);

  it('payments clear the oldest charges first', async () => {
    const id = await newAgency('Ages', 1000, day(-120));
    for (const [age, amount] of [[90, 200], [61, 300], [60, 400], [31, 500], [30, 600], [0, 700]]) await post(operator, charge(id, { amount, date: day(-age) }));
    expect(await aged('Ages')).toEqual({ id, name: 'Ages', balance: 3700, d30: 1300, d60: 900, d90: 500, older: 1000 });
    await post(operator, payment(id, { amount: 1100, date: day() }));
    expect(await aged('Ages')).toMatchObject({ balance: 2600, d30: 1300, d60: 900, d90: 400, older: 0 });
    const c = charge(id, { amount: 999 });
    await post(operator, c); await post(admin, { do: 'cancel', id: c.id, reason: 'x' });
    expect(await aged('Ages')).toMatchObject({ balance: 2600 }); // cancelled entries do not count
    expect(await aged('Ages', day(-45))).toMatchObject({ balance: 1900, d30: 700, d60: 200, d90: 1000, older: 0 }); // as it was that day
    expect(await aged('Ages', day(-200))).toBeUndefined();
  });

  it('an advance is used up before anything counts as owed, and shows below zero', async () => {
    const id = await newAgency('Ahead', -500, day(-100));
    expect(await aged('Ahead')).toMatchObject({ balance: -500, d30: 0, older: 0 });
    await post(operator, charge(id, { amount: 800, date: day(-40) }));
    expect(await aged('Ahead')).toMatchObject({ balance: 300, d30: 0, d60: 300 });
    await post(operator, payment(id, { amount: 300 }));
    expect(await aged('Ahead')).toBeUndefined(); // settled
  });

  it('the ages always add up to what the agencies owe', async () => {
    const { rows } = await get(`ages&on=${day(1)}`), { agencies } = await get('agencies');
    for (const r of rows) {
      expect(r.balance).toBe(agencies.find((a: any) => a.id === r.id).balance);
      expect(r.d30 + r.d60 + r.d90 + r.older).toBe(Math.max(0, r.balance));
    }
    expect(rows).toHaveLength(agencies.filter((a: any) => a.balance).length);
  });

  it('adds up a month per agency and per person', async () => {
    const id = await newAgency('Month', 5000, '2024-02-01');
    await post(operator, charge(id, { amount: 100, date: '2024-02-01' })); await post(admin, charge(id, { amount: 200, date: '2024-02-29' }));
    await post(operator, payment(id, { amount: 50, date: '2024-02-15' }));
    await post(operator, charge(id, { amount: 999, date: '2024-01-31' })); await post(operator, charge(id, { amount: 999, date: '2024-03-01' }));
    expect(await get('month&month=2024-02')).toEqual({
      currency: 'INR', month: '2024-02', agencies: [{ id, name: 'Month', visas: 2, charged: 300, paid: 50 }],
      people: [expect.objectContaining({ name: 'Asha', visas: 1, charged: 200, paid: 0 }), expect.objectContaining({ name: 'Omar', visas: 1, charged: 100, paid: 50 })],
    });
    expect((await get('month&month=2024-02', stranger)).agencies).toEqual([]);
    expect((await get(`ages&on=${day()}`, stranger)).rows).toEqual([]);
    expect((await send('GET', operator, '?ledger=month&month=2024-13')).body.code).toBe('BAD_REQUEST');
  });
});
