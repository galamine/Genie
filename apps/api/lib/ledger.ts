import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, ne, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from './db.js';
import { HttpError, readBody, readQuery, requireUser } from './http.js';
import { CURRENCY_CODES, MAX_AMOUNT, PAYMENT_MODES, type Profile, VISA_TYPES } from './profile.js';

/**
 * Agency accounts: the passport log, visa charges, payments and statements of one company.
 * Every query is limited to the signed-in person's company. Every change is one SQL statement, together with its
 * history row (Neon over HTTP has no interactive transactions).
 */
const { agencies, ledgerChanges, ledgerEntries: entries, ledgerSettings, orgs, passengers, users } = schema;
const KEEP_DAYS = 90, KEEP_READ_DAYS = 30, REPEAT_DAYS = 30, MAX_IMPORT = 500;

/** The company's own people only. Galamane staff are refused, even when they belong to a company. */
async function requireLedger(req: Request) {
  const user = await requireUser(req);
  if (user.role === 'genie_admin' || !user.orgId) throw new HttpError(403, 'NOT_ALLOWED');
  if (!(await ledgerOn(user.orgId))) throw new HttpError(403, 'LEDGER_OFF');
  return { userId: user.id, orgId: user.orgId, isAdmin: user.role === 'org_admin' };
}
type Who = Awaited<ReturnType<typeof requireLedger>>;

export async function ledgerOn(orgId: string): Promise<boolean> {
  const [org] = await db().select({ on: orgs.ledger }).from(orgs).where(eq(orgs.id, orgId)).limit(1);
  return !!org?.on;
}

// ---- Passport log ----

const cleanNumber = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Adds a passport to the log after a read. Reading the same passport again within a day updates the first entry,
 * so a second try does not look like a second passenger. `reportsFills`: this extension says when it fills the portal,
 * so the passenger is Read only until then. A passenger that is past that never goes back to it.
 */
export async function logPassenger(orgId: string, userId: string, p: Profile, reportsFills: boolean): Promise<{ id: string; billed: boolean; filled: boolean }> {
  await removeUnbilled();
  const name = [p.givenNames, p.surname].filter(Boolean).join(' ') || null, number = cleanNumber(p.passportNumber ?? '') || null;
  const { rows } = await db().execute(sql`
    with recent as (
      select id, read_only and ${reportsFills}::boolean as read_only from passengers where org_id = ${orgId}::uuid and passport_number = ${number}::text and created_at > now() - interval '1 day'
      order by created_at desc limit 1
    ),
    billed as (select 1 from ledger_entries where passenger_id in (select id from recent) and kind = 'charge' and cancelled_at is null),
    updated as (update passengers set name = ${name}::text, nationality = ${p.nationality}::text, read_only = read_only and ${reportsFills}::boolean where id in (select id from recent) and not exists (select 1 from billed)),
    added as (
      insert into passengers (org_id, name, passport_number, nationality, read_only, created_by)
      select ${orgId}::uuid, ${name}::text, ${number}::text, ${p.nationality}::text, ${reportsFills}::boolean, ${userId}::uuid where not exists (select 1 from recent) returning id, read_only
    )
    select id, exists (select 1 from billed) as billed, not read_only as filled from recent union all select id, false, not read_only from added`);
  return rows[0] as { id: string; billed: boolean; filled: boolean };
}

/** Passengers who were never billed go after 90 days, or 30 if they were only read, in every company. Runs daily (api/health.ts) and on every read. */
export async function removeUnbilled() {
  await db().execute(sql`delete from passengers p where p.created_at < now() - case when p.read_only then ${`${KEEP_READ_DAYS} days`}::interval else ${`${KEEP_DAYS} days`}::interval end and not exists (select 1 from ledger_entries e where e.passenger_id = p.id)`);
}

// ---- Reading ----

const day = z.iso.date();
const Query = z.discriminatedUnion('ledger', [
  z.object({ ledger: z.literal('agencies') }).strict(),
  z.object({ ledger: z.literal('passengers'), page: z.coerce.number().int().min(0).max(10_000).default(0), size: z.coerce.number().int().min(1).max(100).default(50), status: z.enum(['unbilled', 'read', 'billed', 'free']).optional(), search: z.string().max(100).optional() }).strict(),
  z.object({ ledger: z.literal('statement'), agency: z.uuid(), from: day.optional(), to: day.optional() }).strict(),
  z.object({ ledger: z.literal('changes'), agency: z.uuid() }).strict(),
  z.object({ ledger: z.literal('settings') }).strict(),
  z.object({ ledger: z.literal('ages'), on: day }).strict(),
  z.object({ ledger: z.literal('month'), month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/) }).strict(),
]);
type Q<L> = Extract<z.output<typeof Query>, { ledger: L }>;

export async function readLedger(req: Request): Promise<unknown> {
  const { orgId } = await requireLedger(req);
  const q = readQuery(req, Query);
  switch (q.ledger) {
    case 'agencies': return listAgencies(orgId);
    case 'passengers': return listPassengers(orgId, q);
    case 'statement': return statement(orgId, q);
    case 'changes': return listChanges(orgId, q.agency);
    case 'settings': return settings(orgId);
    case 'ages': return ages(orgId, q.on);
    case 'month': return monthly(orgId, q.month);
  }
}

const activeCharge = and(eq(entries.passengerId, passengers.id), eq(entries.kind, 'charge'), isNull(entries.cancelledAt));
const waiting = and(isNull(entries.id), isNull(passengers.noChargeAt)), unbilled = and(waiting, eq(passengers.readOnly, false)), onlyRead = and(waiting, passengers.readOnly);
/** Sums and counts arrive as text from one driver and as numbers from another. */
const total = (of: SQL) => sql`coalesce(${of}, 0)`.mapWith(Number);
const sumOf = (kind: schema.EntryKind) => total(sql`sum(${entries.amount}) filter (where ${entries.kind} = ${kind})`);

const agencyFields = { id: agencies.id, name: agencies.name, active: agencies.active, usualPrice: agencies.usualPrice, creditLimit: agencies.creditLimit };

async function settings(orgId: string) {
  const [row] = await db().select({
    company: orgs.name, phone: orgs.phone, email: orgs.email,
    currency: ledgerSettings.currency, address: ledgerSettings.address, bankDetails: ledgerSettings.bankDetails, logo: ledgerSettings.logo,
  }).from(orgs).leftJoin(ledgerSettings, eq(ledgerSettings.orgId, orgs.id)).where(eq(orgs.id, orgId));
  return { ...row, currency: row.currency ?? 'INR' };
}

async function currencyOf(orgId: string) {
  const [row] = await db().select({ currency: ledgerSettings.currency }).from(ledgerSettings).where(eq(ledgerSettings.orgId, orgId));
  return row?.currency ?? 'INR';
}

async function listAgencies(orgId: string) {
  const [rows, currency, [toBill]] = await Promise.all([
    db().select({
      ...agencyFields,
      visas: total(sql`count(${entries.id}) filter (where ${entries.kind} = 'charge')`),
      opening: sumOf('opening'), charged: sumOf('charge'), paid: sumOf('payment'),
    }).from(agencies).leftJoin(entries, and(eq(entries.agencyId, agencies.id), isNull(entries.cancelledAt)))
      .where(eq(agencies.orgId, orgId)).groupBy(agencies.id).orderBy(asc(sql`lower(${agencies.name})`)),
    currencyOf(orgId),
    db().select({ n: total(sql`count(*)`) }).from(passengers).leftJoin(entries, activeCharge).where(and(eq(passengers.orgId, orgId), unbilled)),
  ]);
  return { currency, unbilled: toBill.n, agencies: rows.map((a) => ({ ...a, balance: a.opening + a.charged - a.paid })) };
}

async function listPassengers(orgId: string, q: Q<'passengers'>) {
  // A billed passenger is shown as billed, with any corrections.
  const shown = {
    name: sql<string | null>`coalesce(${entries.passengerName}, ${passengers.name})`,
    passportNumber: sql<string | null>`coalesce(${entries.passportNumber}, ${passengers.passportNumber})`,
    nationality: sql<string | null>`coalesce(${entries.nationality}, ${passengers.nationality})`,
  };
  const where = and(
    eq(passengers.orgId, orgId),
    q.status === 'unbilled' ? unbilled : q.status === 'read' ? onlyRead : q.status === 'billed' ? sql`${entries.id} is not null` : q.status === 'free' ? and(isNull(entries.id), sql`${passengers.noChargeAt} is not null`) : undefined,
    q.search ? sql`position(lower(${q.search.trim()}) in lower(concat_ws(' ', ${shown.name}, ${shown.passportNumber}))) > 0` : undefined,
  );
  const [rows, [{ n }], currency] = await Promise.all([
    db().select({
      id: passengers.id, createdAt: passengers.createdAt, ...shown, readBy: sql<string>`coalesce(${users.name}, ${users.email})`,
      status: sql<'billed' | 'free' | 'read' | 'unbilled'>`case when ${entries.id} is not null then 'billed' when ${passengers.noChargeAt} is not null then 'free' when ${passengers.readOnly} then 'read' else 'unbilled' end`,
      agencyId: entries.agencyId, agency: agencies.name, amount: entries.amount,
    }).from(passengers).innerJoin(users, eq(users.id, passengers.createdBy)).leftJoin(entries, activeCharge).leftJoin(agencies, eq(agencies.id, entries.agencyId))
      .where(where).orderBy(desc(passengers.createdAt), desc(passengers.id)).limit(q.size).offset(q.page * q.size),
    db().select({ n: total(sql`count(*)`) }).from(passengers).leftJoin(entries, activeCharge).where(where),
    currencyOf(orgId),
  ]);
  return { rows, total: n, pageSize: q.size, currency };
}

/** One agency's account for a period. The screen, the PDF and the Excel file all show these same numbers. */
async function statement(orgId: string, q: Q<'statement'>) {
  const mine = and(eq(entries.orgId, orgId), eq(entries.agencyId, q.agency));
  const [[agency], found, [before], [opening], header] = await Promise.all([
    db().select(agencyFields).from(agencies).where(and(eq(agencies.id, q.agency), eq(agencies.orgId, orgId))),
    db().select({
      id: entries.id, kind: entries.kind, amount: entries.amount, date: entries.date, name: entries.passengerName, passportNumber: entries.passportNumber, nationality: entries.nationality,
      visaType: entries.visaType, invoiceNumber: entries.invoiceNumber, mode: entries.mode, note: entries.note, addedBy: sql<string>`coalesce(${users.name}, ${users.email})`, cancelReason: entries.cancelReason,
    }).from(entries).innerJoin(users, eq(users.id, entries.createdBy))
      .where(and(mine, ne(entries.amount, 0), q.from ? gte(entries.date, q.from) : undefined, q.to ? lte(entries.date, q.to) : undefined))
      .orderBy(asc(entries.date), sql`${entries.kind} <> 'opening'`, asc(entries.createdAt), asc(entries.id)),
    db().select({ balance: total(sql`sum(case when ${entries.kind} = 'payment' then -${entries.amount} else ${entries.amount} end)`) }).from(entries)
      .where(and(mine, isNull(entries.cancelledAt), q.from ? lt(entries.date, q.from) : sql`false`)),
    db().select({ id: entries.id, amount: entries.amount, date: entries.date }).from(entries).where(and(mine, eq(entries.kind, 'opening'))),
    settings(orgId),
  ]);
  if (!agency) throw new HttpError(404, 'AGENCY_GONE');
  let balance = before.balance, debit = 0, credit = 0;
  const rows = found.map(({ amount, ...e }) => {
    const signed = e.kind === 'payment' ? -amount : amount;
    if (e.cancelReason === null) { balance += signed; if (signed > 0) debit += signed; else credit -= signed; }
    return { ...e, debit: signed > 0 ? signed : 0, credit: signed < 0 ? -signed : 0, balance };
  });
  return { agency, opening, header, from: q.from ?? null, to: q.to ?? null, broughtForward: before.balance, rows, totals: { debit, credit, balance } };
}

async function listChanges(orgId: string, agency: string) {
  const c = ledgerChanges;
  const rows = await db().select({ id: c.id, action: c.action, before: c.before, after: c.after, createdAt: c.createdAt, by: sql<string>`coalesce(${users.name}, ${users.email})` })
    .from(c).innerJoin(users, eq(users.id, c.actorId))
    .where(and(eq(c.orgId, orgId), sql`(${c.agencyId} = ${agency}::uuid or ${c.after}->>'agencyId' = ${agency})`)).orderBy(desc(c.createdAt), desc(c.id)).limit(200);
  return { rows, currency: await currencyOf(orgId) };
}

/** Raw rows: sums arrive as text or numbers, depending on the driver. */
const numbers = <K extends string>(row: Record<string, unknown>, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, Number(row[k] ?? 0)])) as Record<K, number>;

/** What each agency owes on a day, by age. Payments and advances clear the oldest charges first. */
async function ages(orgId: string, on: string) {
  const [{ rows }, currency] = await Promise.all([db().execute(sql`
    with e as (select * from ledger_entries where org_id = ${orgId}::uuid and cancelled_at is null and date <= ${on}::date),
    money as (
      select agency_id, sum(case when kind = 'payment' then -amount else amount end) as balance,
        sum(case when kind = 'payment' then amount else greatest(0, -amount) end) as credit
      from e group by agency_id
    ),
    debts as (
      select agency_id, ${on}::date - date as age, amount,
        sum(amount) over (partition by agency_id order by date, kind <> 'opening', created_at, id rows unbounded preceding) as up_to
      from e where kind <> 'payment' and amount > 0
    ),
    unpaid as (select d.agency_id, d.age, greatest(0, least(d.amount, d.up_to - m.credit)) as due from debts d join money m on m.agency_id = d.agency_id)
    select a.id, a.name, m.balance,
      sum(u.due) filter (where u.age <= 30) as d30, sum(u.due) filter (where u.age between 31 and 60) as d60,
      sum(u.due) filter (where u.age between 61 and 90) as d90, sum(u.due) filter (where u.age > 90) as older
    from money m join agencies a on a.id = m.agency_id left join unpaid u on u.agency_id = m.agency_id
    where m.balance <> 0 group by a.id, a.name, m.balance order by lower(a.name)`), currencyOf(orgId)]);
  return { currency, on, rows: rows.map((r) => ({ id: r.id, name: r.name, ...numbers(r, ['balance', 'd30', 'd60', 'd90', 'older']) })) };
}

/** Visas, charges and payments dated in one month, per agency and per person who added them. */
async function monthly(orgId: string, month: string) {
  const sums = sql`count(*) filter (where e.kind = 'charge') as visas, sum(e.amount) filter (where e.kind = 'charge') as charged, sum(e.amount) filter (where e.kind = 'payment') as paid`;
  const mine = sql`e.org_id = ${orgId}::uuid and e.cancelled_at is null and e.kind <> 'opening' and e.date >= ${`${month}-01`}::date and e.date < ${`${month}-01`}::date + interval '1 month'`;
  const [byAgency, byPerson, currency] = await Promise.all([
    db().execute(sql`select a.id, a.name, ${sums} from ledger_entries e join agencies a on a.id = e.agency_id where ${mine} group by a.id, a.name order by lower(a.name)`),
    db().execute(sql`select u.id, coalesce(u.name, u.email) as name, ${sums} from ledger_entries e join users u on u.id = e.created_by where ${mine} group by u.id order by lower(coalesce(u.name, u.email))`),
    currencyOf(orgId),
  ]);
  const clean = (r: { rows: Record<string, unknown>[] }) => r.rows.map((x) => ({ id: x.id, name: x.name, ...numbers(x, ['visas', 'charged', 'paid']) }));
  return { currency, month, agencies: clean(byAgency), people: clean(byPerson) };
}

// ---- Changing ----

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).nullable().transform((s) => s || null);
const amount = z.number().int().min(1).max(MAX_AMOUNT);
/** A day ahead is allowed, because the server's day (UTC) starts later than the one in Oman and India. */
const entryDate = day.refine((d) => d >= '2000-01-01' && d <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
const person = { name: text(200), passportNumber: z.string().transform(cleanNumber).pipe(text(20)), nationality: z.string().regex(/^[A-Z]{3}$/) };
/** An older extension or an open portal page does not send the visa type. */
const charge = { agencyId: z.uuid(), amount, date: entryDate, visaType: z.enum(VISA_TYPES).nullish(), ...person };
const payment = { agencyId: z.uuid(), amount, date: entryDate, mode: z.enum(PAYMENT_MODES), note: optional(300) };
const terms = { usualPrice: amount.nullable(), creditLimit: amount.nullable() };
const opening = { amount: z.number().int().min(-MAX_AMOUNT).max(MAX_AMOUNT), date: entryDate };

/** `id` is made by the caller, so sending the same new entry twice saves it once. */
const Change = z.discriminatedUnion('do', [
  z.object({ do: z.literal('addCharge'), id: z.uuid(), passengerId: z.uuid().nullable(), repeatOk: z.boolean().default(false), ...charge }).strict(),
  z.object({ do: z.literal('addPayment'), id: z.uuid(), ...payment }).strict(),
  z.object({ do: z.literal('updatePassenger'), id: z.uuid(), ...person }).strict(),
  z.object({ do: z.literal('filled'), id: z.uuid() }).strict(),
  z.object({ do: z.literal('noCharge'), id: z.uuid(), on: z.boolean() }).strict(),
  z.object({ do: z.literal('addAgency'), name: text(120), ...terms, opening: z.object(opening).strict() }).strict(),
  z.object({ do: z.literal('importAgencies'), agencies: z.array(z.object({ name: text(120), ...opening }).strict()).min(1).max(MAX_IMPORT) }).strict(),
  z.object({ do: z.literal('changeAgency'), id: z.uuid(), name: text(120), active: z.boolean(), ...terms }).strict(),
  z.object({ do: z.literal('correct'), id: z.uuid(), set: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('charge'), ...charge }).strict(), z.object({ kind: z.literal('payment'), ...payment }).strict(), z.object({ kind: z.literal('opening'), ...opening }).strict(),
  ]) }).strict(),
  z.object({ do: z.literal('cancel'), id: z.uuid(), reason: text(300) }).strict(),
  z.object({ do: z.literal('settings'), currency: z.enum(CURRENCY_CODES), address: optional(500), bankDetails: optional(500), logo: z.string().max(400_000).regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/).nullable() }).strict(),
]);
type C<D> = Extract<z.output<typeof Change>, { do: D }>;
const ADMIN_ONLY = new Set<z.output<typeof Change>['do']>(['addAgency', 'importAgencies', 'changeAgency', 'correct', 'cancel', 'settings']);

export async function changeLedger(req: Request): Promise<unknown> {
  const who = await requireLedger(req);
  const c = await readBody(req, Change, 'LEDGER_DETAILS');
  if (ADMIN_ONLY.has(c.do) && !who.isAdmin) throw new HttpError(403, 'NOT_ALLOWED');
  try {
    switch (c.do) {
      case 'addCharge': return await addCharge(who, c);
      case 'addPayment': await addPayment(who, c); break;
      case 'updatePassenger': await updatePassenger(who, c); break;
      case 'filled': await markFilled(who, c); break;
      case 'noCharge': await setNoCharge(who, c); break;
      case 'addAgency': await addAgency(who, c); break;
      case 'importAgencies': await importAgencies(who, c); break;
      case 'changeAgency': await changeAgency(who, c); break;
      case 'correct': await correct(who, c); break;
      case 'cancel': await cancel(who, c); break;
      case 'settings': await saveSettings(who, c); break;
    }
  } catch (e) {
    const { constraint } = ((e as { cause?: unknown }).cause ?? e) as { constraint?: string };
    if (constraint === 'one_active_charge') throw new HttpError(409, 'ALREADY_BILLED');
    if (constraint === 'agencies_name') throw new HttpError(409, 'AGENCY_EXISTS');
    throw e;
  }
  return { saved: true };
}

/** After an insert that added nothing: fine if this very entry was saved before, otherwise the agency was refused. */
async function savedBefore(orgId: string, id: string) {
  const [row] = await db().select({ id: entries.id }).from(entries).where(and(eq(entries.id, id), eq(entries.orgId, orgId)));
  if (!row) throw new HttpError(409, 'AGENCY_GONE');
}

/** Replies { saved: true }, or { saved: false, repeat } when the same passport was charged lately and `repeatOk` is not set. */
async function addCharge({ orgId, userId }: Who, c: C<'addCharge'>) {
  if (!c.repeatOk) {
    const [repeat] = await db().select({ date: entries.date, agency: agencies.name }).from(entries).innerJoin(agencies, eq(agencies.id, entries.agencyId))
      .where(and(
        eq(entries.orgId, orgId), eq(entries.kind, 'charge'), isNull(entries.cancelledAt), eq(entries.passportNumber, c.passportNumber), ne(entries.id, c.id),
        c.passengerId ? sql`${entries.passengerId} is distinct from ${c.passengerId}::uuid` : undefined, // the same passenger is refused below
        sql`abs(${entries.date} - ${c.date}::date) <= ${REPEAT_DAYS}`,
      )).orderBy(desc(entries.date)).limit(1);
    if (repeat) return { saved: false, repeat };
  }
  if (c.passengerId) {
    const [known] = await db().select({ id: passengers.id }).from(passengers).where(and(eq(passengers.id, c.passengerId), eq(passengers.orgId, orgId)));
    if (!known) throw new HttpError(409, 'ENTRY_GONE');
  }
  const { rows } = await db().execute(sql`
    with allowed as (
      select id from agencies where id = ${c.agencyId}::uuid and org_id = ${orgId}::uuid and active and not exists (select 1 from ledger_entries where id = ${c.id}::uuid)
    ),
    numbered as (
      insert into ledger_settings as s (org_id, last_invoice) select ${orgId}::uuid, 1 from allowed
      on conflict (org_id) do update set last_invoice = s.last_invoice + 1 returning last_invoice
    ),
    added as (
      insert into ledger_entries (id, org_id, agency_id, kind, amount, date, passenger_id, passenger_name, passport_number, nationality, visa_type, invoice_number, created_by)
      select ${c.id}::uuid, ${orgId}::uuid, a.id, 'charge', ${c.amount}::bigint, ${c.date}::date, ${c.passengerId}::uuid, ${c.name}::text, ${c.passportNumber}::text, ${c.nationality}::text, ${c.visaType ?? null}::text, n.last_invoice, ${userId}::uuid
      from allowed a, numbered n
      on conflict (id) do nothing returning passenger_id
    ),
    billed as (
      update passengers p set name = ${c.name}::text, passport_number = ${c.passportNumber}::text, nationality = ${c.nationality}::text, read_only = false, no_charge_at = null, no_charge_by = null
      from added where p.id = added.passenger_id
    )
    select 1 from added`);
  if (!rows.length) await savedBefore(orgId, c.id);
  return { saved: true };
}

/** Numbers the charges that have no invoice number yet, oldest first, in every company. Run by `db:push`. */
export async function numberOldCharges(): Promise<number> {
  const { rows } = await db().execute(sql`
    with missing as (
      select id, org_id, row_number() over (partition by org_id order by created_at, id) as n, count(*) over (partition by org_id) as size
      from ledger_entries where kind = 'charge' and invoice_number is null
    ),
    counted as (
      insert into ledger_settings as s (org_id, last_invoice) select distinct org_id, size from missing
      on conflict (org_id) do update set last_invoice = s.last_invoice + excluded.last_invoice returning org_id, last_invoice
    )
    update ledger_entries e set invoice_number = c.last_invoice - m.size + m.n
    from missing m join counted c on c.org_id = m.org_id where e.id = m.id returning e.id`);
  return rows.length;
}

async function addPayment({ orgId, userId }: Who, c: C<'addPayment'>) {
  const { rows } = await db().execute(sql`
    insert into ledger_entries (id, org_id, agency_id, kind, amount, date, mode, note, created_by)
    select ${c.id}::uuid, ${orgId}::uuid, a.id, 'payment', ${c.amount}::bigint, ${c.date}::date, ${c.mode}::text, ${c.note}::text, ${userId}::uuid
    from agencies a where a.id = ${c.agencyId}::uuid and a.org_id = ${orgId}::uuid and a.active
    on conflict (id) do nothing returning id`);
  if (!rows.length) await savedBefore(orgId, c.id);
}

const notBilled = sql`not exists (select 1 from ledger_entries e where e.passenger_id = ${passengers.id} and e.kind = 'charge' and e.cancelled_at is null)`;

/** The operator corrected what was read. Once billed, only an admin can correct the charge. */
async function updatePassenger({ orgId }: Who, { id, name, passportNumber, nationality }: C<'updatePassenger'>) {
  await db().update(passengers).set({ name, passportNumber, nationality }).where(and(eq(passengers.id, id), eq(passengers.orgId, orgId), notBilled));
}

/** Genie filled this passenger's passport number in the portal. A passenger who is gone, or another company's, is refused. */
async function markFilled({ orgId }: Who, { id }: C<'filled'>) {
  const rows = await db().update(passengers).set({ readOnly: false }).where(and(eq(passengers.id, id), eq(passengers.orgId, orgId))).returning({ id: passengers.id });
  if (!rows.length) throw new HttpError(409, 'ENTRY_GONE');
}

async function setNoCharge({ orgId, userId }: Who, { id, on }: C<'noCharge'>) {
  const rows = await db().update(passengers).set({ readOnly: false, noChargeAt: on ? new Date() : null, noChargeBy: on ? userId : null })
    .where(and(eq(passengers.id, id), eq(passengers.orgId, orgId), notBilled)).returning({ id: passengers.id });
  if (!rows.length) throw new HttpError(409, 'ENTRY_GONE');
}

/** Every agency has one opening entry, even at zero, so it can be corrected like any other. */
async function addAgency({ orgId, userId }: Who, c: C<'addAgency'>) {
  await db().execute(sql`
    with added as (insert into agencies (org_id, name, usual_price, credit_limit) values (${orgId}::uuid, ${c.name}, ${c.usualPrice}::bigint, ${c.creditLimit}::bigint) returning id)
    insert into ledger_entries (org_id, agency_id, kind, amount, date, created_by)
    select ${orgId}::uuid, id, 'opening', ${c.opening.amount}::bigint, ${c.opening.date}::date, ${userId}::uuid from added`);
}

/** Many agencies with their opening balances. One statement: all of them are added, or none. */
async function importAgencies({ orgId, userId }: Who, c: C<'importAgencies'>) {
  const given = JSON.stringify(c.agencies.map((a) => ({ id: randomUUID(), ...a })));
  await db().execute(sql`
    with given as (select * from jsonb_to_recordset(${given}::jsonb) as g(id uuid, name text, amount bigint, date date)),
    added as (insert into agencies (id, org_id, name) select id, ${orgId}::uuid, name from given returning id)
    insert into ledger_entries (org_id, agency_id, kind, amount, date, created_by)
    select ${orgId}::uuid, g.id, 'opening', g.amount, g.date, ${userId}::uuid from given g join added on added.id = g.id`);
}

async function changeAgency({ orgId, userId }: Who, c: C<'changeAgency'>) {
  const { rows } = await db().execute(sql`
    with old as (select * from agencies where id = ${c.id}::uuid and org_id = ${orgId}::uuid for update),
    changed as (update agencies a set name = ${c.name}, active = ${c.active}, usual_price = ${c.usualPrice}::bigint, credit_limit = ${c.creditLimit}::bigint from old where a.id = old.id returning a.*),
    logged as (
      insert into ledger_changes (org_id, agency_id, action, before, after, actor_id)
      select old.org_id, old.id, 'agency', ${agencySnapshot('old')}, ${agencySnapshot('c')}, ${userId}::uuid
      from old join changed c on c.id = old.id where ${agencySnapshot('old')} is distinct from ${agencySnapshot('c')}
    )
    select id from old`);
  if (!rows.length) throw new HttpError(404, 'AGENCY_GONE');
}

const agencySnapshot = (row: 'old' | 'c') => {
  const r = sql.identifier(row);
  return sql`jsonb_build_object('agency', ${r}.name, 'active', ${r}.active, 'usualPrice', ${r}.usual_price, 'creditLimit', ${r}.credit_limit)`;
};

/** An entry as it is kept in the history. */
const snapshot = (row: 'old' | 'changed') => {
  const r = sql.identifier(row);
  return sql`jsonb_build_object('kind', ${r}.kind, 'agencyId', ${r}.agency_id, 'agency', (select name from agencies where id = ${r}.agency_id), 'amount', ${r}.amount, 'date', ${r}.date,
    'name', ${r}.passenger_name, 'passportNumber', ${r}.passport_number, 'nationality', ${r}.nationality, 'visaType', ${r}.visa_type, 'mode', ${r}.mode, 'note', ${r}.note)`;
};

async function correct({ orgId, userId }: Who, { id, set }: C<'correct'>) {
  const values = [sql`amount = ${set.amount}::bigint`, sql`date = ${set.date}::date`];
  if (set.kind !== 'opening') {
    const [agency] = await db().select({ id: agencies.id }).from(agencies).where(and(eq(agencies.id, set.agencyId), eq(agencies.orgId, orgId)));
    if (!agency) throw new HttpError(404, 'AGENCY_GONE');
    values.push(sql`agency_id = ${set.agencyId}::uuid`);
  }
  if (set.kind === 'charge') values.push(sql`passenger_name = ${set.name}`, sql`passport_number = ${set.passportNumber}`, sql`nationality = ${set.nationality}`);
  if (set.kind === 'charge' && set.visaType !== undefined) values.push(sql`visa_type = ${set.visaType}`);
  if (set.kind === 'payment') values.push(sql`mode = ${set.mode}`, sql`note = ${set.note}`);
  const { rows } = await db().execute(sql`
    with old as (select * from ledger_entries where id = ${id}::uuid and org_id = ${orgId}::uuid and kind = ${set.kind} and cancelled_at is null for update),
    changed as (update ledger_entries e set ${sql.join(values, sql`, `)} from old where e.id = old.id returning e.*),
    logged as (
      insert into ledger_changes (org_id, entry_id, agency_id, action, before, after, actor_id)
      select old.org_id, old.id, old.agency_id, 'correct', ${snapshot('old')}, ${snapshot('changed')}, ${userId}::uuid
      from old join changed on changed.id = old.id where ${snapshot('old')} is distinct from ${snapshot('changed')}
    )
    select id from old`);
  if (!rows.length) throw new HttpError(409, 'ENTRY_GONE');
}

/** An opening balance is corrected (to zero if need be), never cancelled. */
async function cancel({ orgId, userId }: Who, { id, reason }: C<'cancel'>) {
  const { rows } = await db().execute(sql`
    with old as (
      update ledger_entries set cancelled_at = now(), cancel_reason = ${reason}
      where id = ${id}::uuid and org_id = ${orgId}::uuid and kind <> 'opening' and cancelled_at is null returning *
    )
    insert into ledger_changes (org_id, entry_id, agency_id, action, before, after, actor_id)
    select org_id, id, agency_id, 'cancel', ${snapshot('old')}, ${JSON.stringify({ reason })}::jsonb, ${userId}::uuid from old returning id`);
  if (!rows.length) throw new HttpError(409, 'ENTRY_GONE');
}

async function saveSettings({ orgId }: Who, { do: _, ...set }: C<'settings'>) {
  if (set.currency !== (await currencyOf(orgId))) {
    const [used] = await db().select({ id: entries.id }).from(entries).where(and(eq(entries.orgId, orgId), ne(entries.amount, 0))).limit(1);
    const [priced] = used ? [used] : await db().select({ id: agencies.id }).from(agencies).where(and(eq(agencies.orgId, orgId), or(isNotNull(agencies.usualPrice), isNotNull(agencies.creditLimit)))).limit(1);
    if (priced) throw new HttpError(409, 'CURRENCY_LOCKED'); // 8500 paise would become 8500 baisa
  }
  await db().insert(ledgerSettings).values({ orgId, ...set }).onConflictDoUpdate({ target: ledgerSettings.orgId, set });
}
