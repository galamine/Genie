/** Signup, company profile and admin endpoints against an in-memory Postgres. Never touches a real database. */
import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../lib/schema.js';

const pg = new PGlite();
const testDb = drizzle(pg, { schema });
vi.mock('../lib/db.js', () => ({ db: () => testDb, schema }));
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';

// Stands in for Gemini: records how many images it was given.
const readImages = vi.fn();
vi.mock('../lib/read.js', () => ({ readPassport: (images: unknown[]) => readImages(images) }));

const signup = await import('../api/auth/signup.js');
const login = await import('../api/auth/login.js');
const password = await import('../api/auth/password.js');
const company = await import('../api/company.js');
const extract = await import('../api/extract.js');
const companies = await import('../api/admin/companies.js');
const users = await import('../api/admin/users.js');
const invites = await import('../api/admin/invites.js');
const stats = await import('../api/admin/stats.js');
const logs = await import('../api/admin/logs.js');
const { signToken } = await import('../lib/http.js');

type Handler = (r: Request) => Promise<Response>;
async function call(h: Handler, body?: unknown, token?: string, method = 'POST', query = '') {
  const headers = { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const res = await h(new Request(`http://test/${query}`, { method, body: method === 'GET' ? undefined : JSON.stringify(body), headers }));
  return { status: res.status, body: (await res.json()) as any };
}
const profile = {
  name: 'Blue Travel', country: 'OMN', contactName: 'Asha', phone: '+968 9000 0000', email: 'office@example.com', licenceNo: null,
  defaults: { applying: 'OMN', lastDest: 'ARE', residence: 'IND', phoneCode: '+91' },
};
const PASSWORD = 'long enough password';
const person = (n: string) => ({ name: n, email: `${n}@example.com`, password: PASSWORD });
let admin = '', adminId = '';
const invite = async (orgId: string | null = null, maxUses = 5): Promise<string> => (await call(invites.POST, { orgId, maxUses }, admin)).body.code;
const orgsNamed = (name: string) => testDb.select().from(schema.orgs).where(eq(schema.orgs.name, name));

beforeAll(async () => {
  for (const s of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(s);
  const [u] = await testDb.insert(schema.users).values({ email: 'boss@example.com', passwordHash: 'x', role: 'genie_admin' }).returning();
  adminId = u.id;
  admin = await signToken(u.id);
}, 60_000);

describe('signup', () => {
  it('first person sets up the company and becomes its admin; the next joins as operator', async () => {
    const code = await invite();
    expect((await call(signup.POST, { code: code.toLowerCase().replaceAll('-', ' ') })).body).toEqual({ company: null });
    expect((await call(signup.POST, { code, ...person('nocompany') })).body.code).toBe('COMPANY_DETAILS');
    const first = await call(signup.POST, { code, ...person('first'), company: profile });
    expect(first).toMatchObject({ status: 201, body: { user: { role: 'org_admin', org: 'Blue Travel' } } });
    expect((await call(signup.POST, { code })).body).toEqual({ company: 'Blue Travel' });
    const second = await call(signup.POST, { code, ...person('second'), company: { ...profile, name: 'Hijack' } });
    expect(second.body.user).toMatchObject({ role: 'operator', org: 'Blue Travel' });
    expect(await orgsNamed('Hijack')).toHaveLength(0);
    expect((await call(login.POST, { email: 'First@example.com', password: PASSWORD })).status).toBe(200);
  });

  it('a new company needs only its name; the admin completes the profile after signing in', async () => {
    const code = await invite();
    for (const bad of [{ name: ' ' }, { name: 'Short Co', phone: 'none' }]) expect((await call(signup.POST, { code, ...person('short'), company: bad })).body.code).toBe('COMPANY_DETAILS');
    const first = await call(signup.POST, { code, ...person('short'), company: { name: 'Short Co' } });
    expect(first).toMatchObject({ status: 201, body: { user: { role: 'org_admin', org: 'Short Co' } } });
    expect((await call(signup.POST, { code })).body).toEqual({ company: 'Short Co' });
    const op = (await call(signup.POST, { code, ...person('shortop') })).body.token;
    expect((await call(company.GET, undefined, op, 'GET')).body).toMatchObject({ complete: false, canEdit: false });
    expect((await call(company.GET, undefined, first.body.token, 'GET')).body).toMatchObject({ complete: false, canEdit: true, company: { name: 'Short Co', country: null } });
    expect((await call(company.PUT, { ...profile, name: 'Short Co' }, first.body.token, 'PUT')).body.complete).toBe(true);
    expect((await call(company.GET, undefined, op, 'GET')).body.complete).toBe(true);
  });

  it('people using a new code at the same time end up in one company', async () => {
    const code = await invite();
    const all = await Promise.all(['p1', 'p2', 'p3'].map((n) => call(signup.POST, { code, ...person(n), company: { ...profile, name: 'Race Co' } })));
    expect(all.map((r) => r.body.user.role).sort()).toEqual(['operator', 'operator', 'org_admin']);
    expect(await orgsNamed('Race Co')).toHaveLength(1);
  });

  it('a taken email changes nothing: no company, no code use', async () => {
    const code = await invite(null, 1);
    const r = await call(signup.POST, { code, ...person('first'), company: { ...profile, name: 'Ghost Co' } });
    expect(r).toMatchObject({ status: 409, body: { code: 'EMAIL_TAKEN' } });
    expect(await orgsNamed('Ghost Co')).toHaveLength(0);
    expect((await call(signup.POST, { code })).status).toBe(200);
  });

  it('refuses wrong, used up, expired and cancelled codes', async () => {
    expect((await call(signup.POST, { code: 'AAAA-BBBB-CCCC' })).body.code).toBe('INVITE_INVALID');
    const once = await invite(null, 1);
    await call(signup.POST, { code: once, ...person('once'), company: profile });
    expect((await call(signup.POST, { code: once, ...person('twice') })).body.code).toBe('INVITE_INVALID');
    for (const set of [{ expiresAt: new Date(0) }, { revokedAt: new Date() }]) {
      const code = await invite();
      await testDb.update(schema.invites).set(set).where(eq(schema.invites.hint, code.slice(-4)));
      expect((await call(signup.POST, { code, ...person('late'), company: profile })).body.code).toBe('INVITE_INVALID');
    }
  });

  it('refuses weak passwords, and never lets the caller choose a role', async () => {
    const code = await invite();
    expect((await call(signup.POST, { code, ...person('weak'), password: 'short', company: profile })).body.code).toBe('PASSWORD_WEAK');
    expect((await call(signup.POST, { code, ...person('galaxytravel'), password: 'galaxytravel1', company: profile })).body.code).toBe('PASSWORD_WEAK');
    const r = await call(signup.POST, { code, ...person('sneaky'), role: 'genie_admin', company: profile });
    expect(r.body.user.role).toBe('org_admin');
  });

  it('stores only a hash of the code', async () => {
    const code = await invite();
    expect(JSON.stringify(await testDb.select().from(schema.invites))).not.toContain(code);
    expect(JSON.stringify((await call(invites.GET, undefined, admin, 'GET')).body)).not.toContain('codeHash');
  });
});

describe('change password', () => {
  const NEW = 'another good secret';
  it('signs out every other device and keeps this one', async () => {
    const other = (await call(signup.POST, { code: await invite(), ...person('changer'), company: profile })).body.token;
    const mine = (await call(login.POST, { email: 'changer@example.com', password: PASSWORD })).body.token;
    const r = await call(password.POST, { current: PASSWORD, next: NEW }, mine);
    expect(r.status).toBe(200);
    expect((await call(company.GET, undefined, r.body.token, 'GET')).status).toBe(200);
    for (const old of [mine, other]) expect((await call(company.GET, undefined, old, 'GET')).body.code).toBe('SESSION_EXPIRED');
    expect((await call(login.POST, { email: 'changer@example.com', password: PASSWORD })).status).toBe(401);
    const again = await call(login.POST, { email: 'changer@example.com', password: NEW });
    expect((await call(company.GET, undefined, again.body.token, 'GET')).status).toBe(200);
  });

  it('refuses weak or unchanged passwords, needs a session, and locks after 5 wrong guesses', async () => {
    const token = (await call(signup.POST, { code: await invite(), ...person('guesser'), company: profile })).body.token;
    expect((await call(password.POST, { current: PASSWORD, next: NEW })).status).toBe(401);
    for (const next of ['short', 'xx-guesser-xx', PASSWORD]) expect((await call(password.POST, { current: PASSWORD, next }, token)).body.code).toBe('PASSWORD_WEAK');
    for (let i = 0; i < 5; i++) expect(await call(password.POST, { current: 'wrong', next: NEW }, token)).toMatchObject({ status: 400, body: { code: 'PASSWORD_WRONG' } });
    expect((await call(password.POST, { current: PASSWORD, next: NEW }, token)).body.code).toBe('LOGIN_LOCKED');
  });

  it('tokens from before this feature keep working until the password changes', async () => {
    const { SignJWT } = await import('jose');
    const [u] = await testDb.select().from(schema.users).where(eq(schema.users.email, 'guesser@example.com'));
    const old = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(u.id).setExpirationTime('1h').sign(new TextEncoder().encode(process.env.JWT_SECRET));
    expect((await call(company.GET, undefined, old, 'GET')).status).toBe(200);
  });
});

describe('company profile', () => {
  it('admins edit their own company, operators only read it', async () => {
    const code = await invite();
    const boss = (await call(signup.POST, { code, ...person('cboss'), company: profile })).body.token;
    const op = (await call(signup.POST, { code, ...person('cop') })).body.token;
    expect((await call(company.GET, undefined, op, 'GET')).body).toMatchObject({ complete: true, canEdit: false, company: { defaults: { lastDest: 'ARE' } } });
    expect((await call(company.PUT, { ...profile, name: 'X' }, op, 'PUT')).status).toBe(403);
    expect((await call(company.PUT, { ...profile, phone: 'none' }, boss, 'PUT')).body.code).toBe('COMPANY_DETAILS');
    expect((await call(company.PUT, { ...profile, name: 'Blue Two' }, boss, 'PUT')).body.company.name).toBe('Blue Two');
  });

  it('a company from before profiles is asked to complete it', async () => {
    const [org] = await testDb.insert(schema.orgs).values({ name: 'Old Co' }).returning();
    const [u] = await testDb.insert(schema.users).values({ email: 'old@example.com', passwordHash: 'x', role: 'org_admin', orgId: org.id }).returning();
    expect((await call(company.GET, undefined, await signToken(u.id), 'GET')).body).toMatchObject({ complete: false, canEdit: true });
  });
});

describe('admin portal', () => {
  const all: [string, Handler, string][] = [
    ['companies', companies.GET, 'GET'], ['companies', companies.PATCH, 'PATCH'], ['users', users.GET, 'GET'], ['users', users.PATCH, 'PATCH'],
    ['invites', invites.GET, 'GET'], ['invites', invites.POST, 'POST'], ['invites', invites.PATCH, 'PATCH'],
    ['stats', stats.GET, 'GET'], ['logs', logs.GET, 'GET'],
  ];
  it('is closed to company admins and to anyone signed out', async () => {
    const boss = (await call(signup.POST, { code: await invite(), ...person('nosy'), company: profile })).body.token;
    for (const [name, h, method] of all) {
      expect((await call(h, {}, boss, method)).status, `${method} ${name}`).toBe(403);
      expect((await call(h, {}, undefined, method)).status, `${method} ${name}`).toBe(401);
    }
  });

  it('switching a company off locks its people out at once, and back on lets them in', async () => {
    const token = (await call(signup.POST, { code: await invite(), ...person('offco'), company: { ...profile, name: 'Off Co' } })).body.token;
    const list = (await call(companies.GET, undefined, admin, 'GET')).body.companies;
    const off = list.find((c: { name: string }) => c.name === 'Off Co');
    expect(off).toMatchObject({ users: 1, readsThisMonth: 0, active: true });
    await call(companies.PATCH, { id: off.id, active: false }, admin, 'PATCH');
    expect((await call(company.GET, undefined, token, 'GET')).body.code).toBe('ACCOUNT_DISABLED');
    expect((await call(login.POST, { email: 'offco@example.com', password: PASSWORD })).body.code).toBe('ACCOUNT_DISABLED');
    await call(companies.PATCH, { id: off.id, active: true, monthlyCap: 50 }, admin, 'PATCH');
    expect((await call(company.GET, undefined, token, 'GET')).status).toBe(200);
  });

  it('counts this month\'s reads per company', async () => {
    const [u] = await testDb.select().from(schema.users).where(eq(schema.users.email, 'offco@example.com'));
    const row = { userId: u.id, orgId: u.orgId, portal: 'p', model: 'm', durationMs: 1 };
    await testDb.insert(schema.extractions).values([{ ...row, ok: true }, { ...row, ok: true }, { ...row, ok: false }, { ...row, ok: true, createdAt: new Date('2020-01-01') }]);
    const c = (await call(companies.GET, undefined, admin, 'GET')).body.companies.find((x: { id: string }) => x.id === u.orgId);
    expect(c).toMatchObject({ readsThisMonth: 2, failedThisMonth: 1, monthlyCap: 50 });
  });

  it('cannot create or change a Genie admin', async () => {
    const list = (await call(users.GET, undefined, admin, 'GET')).body.users;
    expect(JSON.stringify(list)).not.toMatch(/hash/i);
    const id = (role: string) => list.find((u: { role: string }) => u.role === role).id;
    expect((await call(users.PATCH, { id: id('operator'), role: 'genie_admin' }, admin, 'PATCH')).status).toBe(400);
    expect((await call(users.PATCH, { id: id('genie_admin'), active: false }, admin, 'PATCH')).status).toBe(403);
    expect((await call(users.PATCH, { id: id('operator'), role: 'org_admin' }, admin, 'PATCH')).status).toBe(200);
  });
});

describe('audit log', () => {
  const log = async (query = '') => (await call(logs.GET, undefined, admin, 'GET', `?list=changes${query}`)).body;
  it('records who changed what, with old and new values, and skips changes that change nothing', async () => {
    const [org] = await testDb.insert(schema.orgs).values({ name: 'Audit Co' }).returning();
    const [u] = await testDb.insert(schema.users).values({ email: 'audited@example.com', passwordHash: 'x', orgId: org.id }).returning();
    const start = (await log()).total;
    expect((await call(companies.PATCH, { id: org.id, monthlyCap: 20, active: true }, admin, 'PATCH')).status).toBe(200);
    await call(companies.PATCH, { id: org.id, monthlyCap: null }, admin, 'PATCH');
    await call(companies.PATCH, { id: org.id, monthlyCap: null }, admin, 'PATCH');
    await call(users.PATCH, { id: u.id, role: 'org_admin', active: false }, admin, 'PATCH');
    const { rows, total } = await log();
    expect(total - start).toBe(4);
    const mine = rows.filter((r: { orgId: string }) => r.orgId === org.id);
    expect(mine).toContainEqual(expect.objectContaining({ action: 'company.limit', subject: 'Audit Co', before: null, after: 20, actorEmail: 'boss@example.com' }));
    expect(mine).toContainEqual(expect.objectContaining({ action: 'company.limit', before: 20, after: null }));
    expect(mine).toContainEqual(expect.objectContaining({ action: 'user.role', subject: 'audited@example.com', before: 'operator', after: 'org_admin' }));
    expect(mine).toContainEqual(expect.objectContaining({ action: 'user.active', before: true, after: false }));
    expect((await testDb.select().from(schema.users).where(eq(schema.users.id, u.id)))[0]).toMatchObject({ role: 'org_admin', active: false });
  });

  it('a change to a company that does not exist fails and logs nothing', async () => {
    const start = (await log()).total;
    expect((await call(companies.PATCH, { id: crypto.randomUUID(), active: false }, admin, 'PATCH')).status).toBe(404);
    expect((await log()).total).toBe(start);
  });

  it('records invites without the code', async () => {
    const code = await invite();
    const [i] = await testDb.select().from(schema.invites).where(eq(schema.invites.hint, code.slice(-4)));
    for (let n = 0; n < 2; n++) await call(invites.PATCH, { id: i.id }, admin, 'PATCH');
    const { rows } = await log('&about=invite');
    expect(rows.filter((r: { subject: string }) => r.subject === code.slice(-4)).map((r: { action: string }) => r.action).sort()).toEqual(['invite.cancel', 'invite.create']);
    expect(rows.every((r: { action: string }) => r.action.startsWith('invite.'))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(code);
  });
});

describe('dashboard and activity', () => {
  const HOUR = 3_600_000;
  const get = async (h: Handler, query: string) => (await call(h, undefined, admin, 'GET', query)).body;
  let orgId = '', quietId = '';
  beforeAll(async () => {
    await testDb.delete(schema.extractions);
    const [a] = await testDb.insert(schema.orgs).values({ name: 'Busy Co', monthlyCap: 1 }).returning();
    const [b] = await testDb.insert(schema.orgs).values({ name: 'Quiet Co' }).returning();
    [orgId, quietId] = [a.id, b.id];
    const row = (ms: number, more: object = {}) => ({ userId: adminId, orgId: a.id, portal: 'p', model: 'm', durationMs: 1000, ok: true, createdAt: new Date(Date.now() - ms), ...more });
    await testDb.insert(schema.extractions).values([
      row(1000), row(1000, { durationMs: 3000 }), row(1000, { durationMs: 9000 }),
      row(1000, { ok: false, error: '[AB12-CD34] SERVICE_BUSY: gemini busy (429)' }), row(1000, { ok: false, error: '[AB99-0000] TWO_FRONT_PAGES' }), row(1000, { ok: false, error: '[AB99-0001] SERVICE_BUSY: gemini busy (429)' }),
      row(8 * 24 * HOUR, { orgId: b.id }),
    ]);
    const results = [{ field: 'familyName', outcome: 'not_found' as const }, { field: 'givenName', outcome: 'filled' as const }, { field: 'mother', outcome: 'skipped' as const }];
    await testDb.insert(schema.fillEvents).values(Array.from({ length: 5 }, () => ({ userId: adminId, portal: 'oman', step: '1', extensionVersion: '1', results })));
  });

  it('tells the panel when the monthly limit is reached, counting only successful reads', async () => {
    const [u] = await testDb.insert(schema.users).values({ email: 'busy@example.com', passwordHash: 'x', orgId }).returning();
    const token = await signToken(u.id);
    const see = async (monthlyCap: number | null) => {
      await testDb.update(schema.orgs).set({ monthlyCap }).where(eq(schema.orgs.id, orgId));
      return (await call(company.GET, undefined, token, 'GET')).body;
    };
    expect((await see(4)).limitReached).toBe(false); // 3 good reads and 3 failed ones
    expect((await see(null)).limitReached).toBe(false);
    const full = await see(1);
    expect(full.limitReached).toBe(true);
    expect(full.company).not.toHaveProperty('monthlyCap');
    const refused = await call(extract.POST, {}, token);
    expect(refused).toMatchObject({ status: 402, body: { code: 'LIMIT_REACHED' } });
  });

  it('sends a sponsor letter only to the people of its own company', async () => {
    const [mine, other] = await testDb.insert(schema.orgs).values([{ name: 'Letter Co' }, { name: 'No Letter Co' }]).returning();
    const people = await testDb.insert(schema.users).values([
      { email: 'mine@example.com', passwordHash: 'x', orgId: mine.id }, { email: 'other@example.com', passwordHash: 'x', orgId: other.id }, { email: 'none@example.com', passwordHash: 'x' },
    ]).returning();
    const spot = { x: 0.5, y: 0.5 }, layout = { name: spot, nationality: spot, passportNumber: spot, dateOfBirth: spot, size: 0.015, left: 0.1 };
    await testDb.insert(schema.orgLetters).values({ orgId: mine.id, image: 'data:image/jpeg;base64,AA==', layout });
    const see = async (id: string) => (await call(company.GET, undefined, await signToken(id), 'GET', '?letter=1')).body;
    expect(await see(people[0].id)).toEqual({ letter: { image: 'data:image/jpeg;base64,AA==', layout } });
    expect(await see(people[1].id)).toEqual({ letter: null });
    expect(await see(people[2].id)).toEqual({ letter: null });
    expect((await call(company.GET, undefined, undefined, 'GET', '?letter=1')).status).toBe(401);
    expect(JSON.stringify((await call(company.GET, undefined, await signToken(people[0].id), 'GET')).body)).not.toContain('base64');
    await testDb.delete(schema.orgLetters);
    for (const p of people) await testDb.delete(schema.users).where(eq(schema.users.id, p.id));
    for (const o of [mine, other]) await testDb.delete(schema.orgs).where(eq(schema.orgs.id, o.id)); // later tests count companies
  });

  it('lets only Galamane admins add, move, replace and remove a sponsor letter, and logs each change', async () => {
    const [o] = await testDb.insert(schema.orgs).values({ name: 'Letters Ltd' }).returning();
    const [u] = await testDb.insert(schema.users).values({ email: 'letters@example.com', passwordHash: 'x', orgId: o.id, role: 'org_admin' }).returning();
    const own = await signToken(u.id), q = `?letter=${o.id}`, spot = { x: 0.5, y: 0.5 };
    const layout = { name: spot, nationality: spot, passportNumber: spot, dateOfBirth: spot, size: 0.015, left: 0.1 };
    const one = 'data:image/jpeg;base64,/9j/AAAA', two = 'data:image/png;base64,iVBORw0KGgoAAAA', good = { id: o.id, image: one, layout };
    for (const token of [own, undefined]) {
      expect((await call(companies.GET, undefined, token, 'GET', q)).status).toBe(token ? 403 : 401);
      expect((await call(companies.PUT, good, token, 'PUT')).status).toBe(token ? 403 : 401);
      expect((await call(companies.DELETE, undefined, token, 'DELETE', q)).status).toBe(token ? 403 : 401);
    }
    const missing = async () => [(await call(companies.GET, undefined, admin, 'GET')).body.companies.find((c: any) => c.id === o.id).letterAt === null, !(await call(company.GET, undefined, own, 'GET')).body.hasLetter];
    expect(await missing()).toEqual([true, true]);
    expect((await call(companies.GET, undefined, admin, 'GET', q)).body).toEqual({ letter: null });

    const bad = [{ image: 'data:image/svg+xml;base64,AAAA' }, { image: 'data:image/jpeg;base64,AAAA' }, { image: 'https://example.com/a.jpg' }, { image: one + 'A'.repeat(2_800_000) },
      { layout: { ...layout, name: { x: 1.2, y: 0.5 } } }, { layout: { ...layout, left: 0.6 } }, { layout: { ...layout, extra: 1 } }];
    for (const b of bad) expect((await call(companies.PUT, { ...good, ...b }, admin, 'PUT')).body.code).toBe('LETTER_DETAILS');
    expect((await call(companies.PUT, { ...good, id: '00000000-0000-4000-8000-000000000000' }, admin, 'PUT')).status).toBe(404);

    expect((await call(companies.PUT, good, admin, 'PUT')).status).toBe(200);
    expect(await missing()).toEqual([false, false]);
    expect((await call(companies.GET, undefined, admin, 'GET', q)).body).toEqual({ letter: { image: one, layout } });
    expect(JSON.stringify((await call(companies.GET, undefined, admin, 'GET')).body)).not.toContain('base64');
    await call(companies.PUT, { ...good, layout: { ...layout, size: 0.02 } }, admin, 'PUT');
    await call(companies.PUT, { ...good, image: two }, admin, 'PUT');
    expect((await call(company.GET, undefined, own, 'GET', '?letter=1')).body).toEqual({ letter: { image: two, layout } });
    for (let i = 0; i < 2; i++) expect((await call(companies.DELETE, undefined, admin, 'DELETE', q)).status).toBe(200);
    expect(await missing()).toEqual([true, true]);

    const log = await testDb.select().from(schema.adminAudit).where(eq(schema.adminAudit.orgId, o.id));
    expect(log.map((l) => [l.action, l.subject, l.after]).sort()).toEqual(['added', 'moved', 'removed', 'replaced'].map((a) => ['company.letter', 'Letters Ltd', a]));
    await testDb.delete(schema.adminAudit).where(eq(schema.adminAudit.orgId, o.id));
    await testDb.delete(schema.users).where(eq(schema.users.id, u.id));
    await testDb.delete(schema.orgs).where(eq(schema.orgs.id, o.id)); // later tests count companies
  });

  it('reads a passport from the front page alone, but not from the last page alone', async () => {
    const [u] = await testDb.insert(schema.users).values({ email: 'front@example.com', passwordHash: 'x' }).returning();
    const token = await signToken(u.id);
    const send = async (...names: string[]) => {
      const form = new FormData();
      for (const n of names) form.append(n, new File([n], `${n}.jpg`, { type: 'image/jpeg' }));
      readImages.mockReset().mockImplementation(async (images: unknown[]) => ({
        raw: { images: images.map((_, index) => ({ index, page_type: index ? 'last_page' : 'data_page' })), data_page: { passport_number: 'X1', mrz_line2: 'X' } },
        verified: { profile: {}, status: {}, warnings: [], mrz: { present: true, checkDigitsValid: true } },
        usage: { model: 'test', tokensIn: 1, tokensOut: 1 },
      }));
      const res = await extract.POST(new Request('http://test/?portal=test', { method: 'POST', body: form, headers: { authorization: `Bearer ${token}` } }));
      return { status: res.status, body: (await res.json()) as any, images: readImages.mock.calls[0]?.[0].length };
    };
    expect(await send('front')).toMatchObject({ status: 200, images: 1, body: { pages: { front: 'data_page', last: 'none' } } });
    expect(await send('front', 'last')).toMatchObject({ status: 200, images: 2, body: { pages: { last: 'last_page' } } });
    expect(await send('last')).toMatchObject({ status: 400, body: { code: 'BAD_REQUEST' }, images: undefined });
    await testDb.delete(schema.extractions).where(eq(schema.extractions.userId, u.id)); // later tests count reads
    await testDb.delete(schema.users).where(eq(schema.users.id, u.id));
  });

  it('compares periods and fills in empty days', async () => {
    const s = await get(stats.GET, '?days=7');
    expect(s.current).toMatchObject({ reads: 3, failed: 3, medianMs: 3000, companies: 1 });
    expect(s.previous).toMatchObject({ reads: 1, failed: 0 });
    expect(s.series).toHaveLength(7);
    expect(s.series.reduce((n: number, d: { ok: number }) => n + d.ok, 0)).toBe(3);
    expect(s.reasons).toEqual([{ code: 'SERVICE_BUSY', n: 2 }, { code: 'TWO_FRONT_PAGES', n: 1 }]);
    expect(s.top[0]).toMatchObject({ name: 'Busy Co', reads: 3, failed: 3 });
    expect((await get(stats.GET, `?days=30&org=${quietId}`)).current).toMatchObject({ reads: 1, failed: 0 });
  });

  it('lists what needs attention, and nothing else', async () => {
    const { attention } = await get(stats.GET, '?days=7');
    expect(attention).toEqual([
      { kind: 'failures', failed: 3, total: 6, reason: 'SERVICE_BUSY' },
      { kind: 'limit', id: orgId, name: 'Busy Co', used: 3, cap: 1 },
      { kind: 'autofill', portal: 'oman', field: 'familyName', failed: 5, total: 5 },
      { kind: 'quiet', id: quietId, name: 'Quiet Co', lastRead: expect.any(String) },
    ]);
  });

  it('filters activity, and finds a read from a pasted error report', async () => {
    const list = (q: string) => get(logs.GET, `?list=reads${q}`);
    expect((await list('')).total).toBe(7);
    const pages = [await list('&size=5'), await list('&size=5&page=1')];
    expect(pages.map((p) => [p.rows.length, p.total, p.pageSize])).toEqual([[5, 7, 5], [2, 7, 5]]);
    expect(new Set(pages.flatMap((p) => p.rows.map((r: { id: string }) => r.id))).size).toBe(7);
    expect((await list(`&org=${orgId}&result=failed`)).total).toBe(3);
    expect((await list(`&to=${new Date(Date.now() - 24 * HOUR).toISOString()}`)).total).toBe(1);
    const hit = await list(`&ref=${encodeURIComponent('Reference: ab12-cd34\nTime: now')}`);
    expect(hit.rows).toEqual([expect.objectContaining({ ref: 'AB12-CD34', code: 'SERVICE_BUSY', detail: 'gemini busy (429)', company: 'Busy Co' })]);
    expect((await list('&ref=ab99')).total).toBe(2);
    expect((await list('&ref=%25')).total).toBe(3);
    expect(JSON.stringify(await list(''))).not.toMatch(/hash/i);
  });

  it('refuses unknown filters', async () => {
    for (const q of ['?days=8', '?org=x']) expect((await call(stats.GET, undefined, admin, 'GET', q)).status).toBe(400);
    for (const q of ['', '?list=other', '?list=reads&page=-1', '?list=reads&size=101']) expect((await call(logs.GET, undefined, admin, 'GET', q)).status).toBe(400);
  });
});

describe('staff and password reset', () => {
  const staff = (token: string, body?: object) => call(body ? company.POST : company.GET, body, token, body ? 'POST' : 'GET', '?staff=1');
  const NEXT = 'another long secret';
  let boss = '', op = '', opId = '', bossId = '';
  const reset = (code: string, next = NEXT) => call(password.POST, { code, next });
  const signIn = async (who: string, pass: string) => (await call(login.POST, { email: `${who}@example.com`, password: pass }));
  beforeAll(async () => {
    const code = await invite();
    boss = (await call(signup.POST, { code, ...person('sboss'), company: { name: 'Staff Co' } })).body.token;
    op = (await call(signup.POST, { code, ...person('sop') })).body.token;
    const { people } = (await staff(boss)).body;
    opId = people.find((p: any) => p.email === 'sop@example.com').id; bossId = people.find((p: any) => p.email === 'sboss@example.com').id;
  });

  it('a company admin sees only their own company, and operators see nothing', async () => {
    const { people, invites: open } = (await staff(boss)).body;
    expect(people.map((p: any) => p.email)).toEqual(['sboss@example.com', 'sop@example.com']);
    expect(JSON.stringify(people)).not.toMatch(/hash/i);
    expect(open).toHaveLength(1);
    for (const token of [op, admin]) {
      expect((await staff(token)).body.code).toBe('NOT_ALLOWED');
      expect((await staff(token, { do: 'resetCode', id: opId })).body.code).toBe('NOT_ALLOWED');
    }
    expect((await call(company.GET, undefined, undefined, 'GET', '?staff=1')).status).toBe(401);
  });

  it('their invite code brings in operators of their own company, and can be cancelled', async () => {
    const { code } = (await staff(boss, { do: 'invite', maxUses: 2 })).body;
    expect((await call(signup.POST, { code, ...person('invited') })).body.user).toMatchObject({ role: 'operator', org: 'Staff Co' });
    const mine = (await staff(boss)).body.invites.find((i: any) => i.maxUses === 2);
    expect(mine).toMatchObject({ uses: 1, hint: code.slice(-4) });
    // Another company's admin cannot cancel it.
    const other = (await call(signup.POST, { code: await invite(), ...person('sother'), company: { name: 'Other Staff Co' } })).body.token;
    await staff(other, { do: 'cancelInvite', id: mine.id });
    expect((await call(signup.POST, { code })).status).toBe(200);
    for (const body of [{ do: 'resetCode', id: opId }, { do: 'setActive', id: opId, active: false }]) expect((await staff(other, body)).body.code).toBe('NOT_ALLOWED');
    await staff(boss, { do: 'cancelInvite', id: mine.id });
    expect((await call(signup.POST, { code })).body.code).toBe('INVITE_INVALID');
    expect((await staff(boss, { do: 'invite', maxUses: 500 })).body.code).toBe('BAD_REQUEST');
  });

  it('turns operators off and on, but never another admin or themselves', async () => {
    await staff(boss, { do: 'setActive', id: opId, active: false });
    expect((await signIn('sop', PASSWORD)).status).toBe(401);
    expect((await staff(boss, { do: 'resetCode', id: opId })).body.code).toBe('NOT_ALLOWED'); // someone who is off gets no code
    await staff(boss, { do: 'setActive', id: opId, active: true });
    expect((await signIn('sop', PASSWORD)).status).toBe(200);
    for (const body of [{ do: 'setActive', id: bossId, active: false }, { do: 'resetCode', id: bossId }, { do: 'resetCode', id: adminId }]) expect((await staff(boss, body)).body.code).toBe('NOT_ALLOWED');
    const log = (await call(logs.GET, undefined, admin, 'GET', '?list=changes&about=user')).body.rows;
    expect(log[0]).toMatchObject({ action: 'user.active', subject: 'sop@example.com', actorEmail: 'sboss@example.com', company: 'Staff Co' });
  });

  it('a reset code sets a new password once, signs out every device and ends a lock', async () => {
    const old = (await signIn('sop', PASSWORD)).body.token;
    for (let i = 0; i < 5; i++) await signIn('sop', 'wrong');
    expect((await signIn('sop', PASSWORD)).body.code).toBe('LOGIN_LOCKED');
    const { code } = (await staff(boss, { do: 'resetCode', id: opId })).body;
    expect(JSON.stringify(await testDb.select().from(schema.passwordResets))).not.toContain(code);
    expect((await reset(code, 'short')).body.code).toBe('PASSWORD_WEAK');
    expect((await reset('WRON-GCOD-E234')).body.code).toBe('RESET_INVALID');
    expect((await call(company.GET, undefined, old, 'GET')).status).toBe(200); // nothing changed yet
    const tries = await Promise.all([1, 2, 3].map(() => reset(code.toLowerCase())));
    expect(tries.map((t) => t.body.code ?? 'ok').sort()).toEqual(['RESET_INVALID', 'RESET_INVALID', 'ok']);
    expect(tries.find((t) => t.status === 200)!.body).toEqual({ email: 'sop@example.com' });
    expect((await call(company.GET, undefined, old, 'GET')).body.code).toBe('SESSION_EXPIRED');
    expect((await signIn('sop', PASSWORD)).status).toBe(401);
    expect((await signIn('sop', NEXT)).status).toBe(200);
  });

  it('only the newest code works, and not after 24 hours or once the person is off or Galamane staff', async () => {
    const make = async () => (await call(users.POST, { id: opId }, admin)).body.code as string;
    const first = await make(), second = await make();
    expect((await reset(first)).body.code).toBe('RESET_INVALID');
    const r = schema.passwordResets, u = schema.users;
    await testDb.update(r).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(r.userId, opId));
    expect((await reset(second)).body.code).toBe('RESET_INVALID');
    const third = await make();
    for (const set of [{ active: false }, { role: 'genie_admin' as const }]) {
      await testDb.update(u).set(set).where(eq(u.id, opId));
      expect((await reset(third)).body.code).toBe('RESET_INVALID');
      await testDb.update(u).set({ active: true, role: 'operator' }).where(eq(u.id, opId));
    }
    expect((await reset(third, 'yet another secret')).status).toBe(200);
    expect((await call(users.POST, { id: adminId }, admin)).body.code).toBe('NOT_ALLOWED');
    expect((await call(users.POST, { id: opId }, boss)).body.code).toBe('NOT_ALLOWED');
  });
});
