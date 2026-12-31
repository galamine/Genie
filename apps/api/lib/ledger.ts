import { and, asc, desc, eq, gte, isNull, lt, lte, ne, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from './db.js';
import { HttpError, readBody, readQuery, requireUser } from './http.js';
import { CURRENCY_CODES, MAX_AMOUNT, PAYMENT_MODES, type Profile } from './profile.js';

/**
 * Agency accounts: the passport log, visa charges, payments and statements of one company.
 * Every query is limited to the signed-in person's company. Every change is one SQL statement, together with its
 * history row (Neon over HTTP has no interactive transactions).
 */
const { agencies, ledgerChanges, ledgerEntries: entries, ledgerSettings, orgs, passengers, users } = schema;
const KEEP_DAYS = 90, REPEAT_DAYS = 30, PAGE = 50;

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
 * so a second try does not look like a second passenger.
 */
export async function logPassenger(orgId: string, userId: string, p: Profile): Promise<{ id: string; billed: boolean }> {
  await removeUnbilled();
  const name = [p.givenNames, p.surname].filter(Boolean).join(' ') || null, number = cleanNumber(p.passportNumber ?? '') || null;
  const { rows } = await db().execute(sql`
    with recent as (
      select id from passengers where org_id = ${orgId}::uuid and passport_number = ${number}::text and created_at > now() - interval '1 day'
      order by created_at desc limit 1
    ),
    billed as (select 1 from ledger_entries where passenger_id in (select id from recent) and kind = 'charge' and cancelled_at is null),
    updated as (update passengers set name = ${name}::text, nationality = ${p.nationality}::text where id in (select id from recent) and not exists (select 1 from billed)),
    added as (
      insert into passengers (org_id, name, passport_number, nationality, created_by)
      select ${orgId}::uuid, ${name}::text, ${number}::text, ${p.nationality}::text, ${userId}::uuid where not exists (select 1 from recent) returning id
    )
    select id, exists (select 1 from billed) as billed from recent union all select id, false from added`);
  return rows[0] as { id: string; billed: boolean };
}

/** Passengers who were never billed go after 90 days, in every company. Runs daily (api/health.ts) and on every read. */
export async function removeUnbilled() {
  await db().execute(sql`delete from passengers p where p.created_at < now() - ${`${KEEP_DAYS} days`}::interval and not exists (select 1 from ledger_entries e where e.passenger_id = p.id)`);
}

// ---- Reading ----

const day = z.iso.date();
const Query = z.discriminatedUnion('ledger', [
  z.object({ ledger: z.literal('agencies') }).strict(),
  z.object({ ledger: z.literal('passengers'), page: z.coerce.number().int().min(0).max(10_000).default(0), status: z.enum(['unbilled', 'billed', 'free']).optional(), search: z.string().max(100).optional() }).strict(),
  z.object({ ledger: z.literal('statement'), agency: z.uuid(), from: day.optional(), to: day.optional() }).strict(),
  z.object({ ledger: z.literal('changes'), agency: z.uuid() }).strict(),
  z.object({ ledger: z.literal('settings') }).strict(),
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
  }
}

const activeCharge = and(eq(entries.passengerId, passengers.id), eq(entries.kind, 'charge'), isNull(entries.cancelledAt));
const unbilled = and(isNull(entries.id), isNull(passengers.noChargeAt));
/** Sums and counts arrive as text from one driver and as numbers from another. */
const total = (of: SQL) => sql`coalesce(${of}, 0)`.mapWith(Number);
const sumOf = (kind: schema.EntryKind) => total(sql`sum(${entries.amount}) filter (where ${entries.kind} = ${kind})`);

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
  const [rows, currency, [waiting]] = await Promise.all([
    db().select({
      id: agencies.id, name: agencies.name, active: agencies.active,
      visas: total(sql`count(${entries.id}) filter (where ${entries.kind} = 'charge')`),
      opening: sumOf('opening'), charged: sumOf('charge'), paid: sumOf('payment'),
    }).from(agencies).leftJoin(entries, and(eq(entries.agencyId, agencies.id), isNull(entries.cancelledAt)))
      .where(eq(agencies.orgId, orgId)).groupBy(agencies.id).orderBy(asc(sql`lower(${agencies.name})`)),
    currencyOf(orgId),
    db().select({ n: total(sql`count(*)`) }).from(passengers).leftJoin(entries, activeCharge).where(and(eq(passengers.orgId, orgId), unbilled)),
  ]);
  return { currency, unbilled: waiting.n, agencies: rows.map((a) => ({ ...a, balance: a.opening + a.charged - a.paid })) };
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
    q.status === 'unbilled' ? unbilled : q.status === 'billed' ? sql`${entries.id} is not null` : q.status === 'free' ? and(isNull(entries.id), sql`${passengers.noChargeAt} is not null`) : undefined,
    q.search ? sql`position(lower(${q.search.trim()}) in lower(concat_ws(' ', ${shown.name}, ${shown.passportNumber}))) > 0` : undefined,
  );
  const [rows, [{ n }], currency] = await Promise.all([
    db().select({
      id: passengers.id, createdAt: passengers.createdAt, ...shown, readBy: sql<string>`coalesce(${users.name}, ${users.email})`,
      status: sql<'billed' | 'free' | 'unbilled'>`case when ${entries.id} is not null then 'billed' when ${passengers.noChargeAt} is not null then 'free' else 'unbilled' end`,
      agencyId: entries.agencyId, agency: agencies.name, amount: entries.amount,
    }).from(passengers).innerJoin(users, eq(users.id, passengers.createdBy)).leftJoin(entries, activeCharge).leftJoin(agencies, eq(agencies.id, entries.agencyId))
      .where(where).orderBy(desc(passengers.createdAt), desc(passengers.id)).limit(PAGE).offset(q.page * PAGE),
    db().select({ n: total(sql`count(*)`) }).from(passengers).leftJoin(entries, activeCharge).where(where),
    currencyOf(orgId),
  ]);
  return { rows, total: n, pageSize: PAGE, currency };
}

/** One agency's account for a period. The screen, the PDF and the Excel file all show these same numbers. */
async function statement(orgId: string, q: Q<'statement'>) {
  const mine = and(eq(entries.orgId, orgId), eq(entries.agencyId, q.agency));
  const [[agency], found, [before], [opening], header] = await Promise.all([
    db().select({ id: agencies.id, name: agencies.name, active: agencies.active }).from(agencies).where(and(eq(agencies.id, q.agency), eq(agencies.orgId, orgId))),
    db().select({
      id: entries.id, kind: entries.kind, amount: entries.amount, date: entries.date, name: entries.passengerName, passportNumber: entries.passportNumber, nationality: entries.nationality,
      mode: entries.mode, note: entries.note, addedBy: sql<string>`coalesce(${users.name}, ${users.email})`, cancelReason: entries.cancelReason,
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

// ---- Changing ----

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).nullable().transform((s) => s || null);
const amount = z.number().int().min(1).max(MAX_AMOUNT);
/** A day ahead is allowed, because the server's day (UTC) starts later than the one in Oman and India. */
const entryDate = day.refine((d) => d >= '2000-01-01' && d <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
const person = { name: text(200), passportNumber: z.string().transform(cleanNumber).pipe(text(20)), nationality: z.string().regex(/^[A-Z]{3}$/) };
const charge = { agencyId: z.uuid(), amount, date: entryDate, ...person };
const payment = { agencyId: z.uuid(), amount, date: entryDate, mode: z.enum(PAYMENT_MODES), note: optional(300) };
const opening = { amount: z.number().int().min(-MAX_AMOUNT).max(MAX_AMOUNT), date: entryDate };

/** `id` is made by the caller, so sending the same new entry twice saves it once. */
const Change = z.discriminatedUnion('do', [
  z.object({ do: z.literal('addCharge'), id: z.uuid(), passengerId: z.uuid().nullable(), repeatOk: z.boolean().default(false), ...charge }).strict(),
  z.object({ do: z.literal('addPayment'), id: z.uuid(), ...payment }).strict(),
  z.object({ do: z.literal('updatePassenger'), id: z.uuid(), ...person }).strict(),
  z.object({ do: z.literal('noCharge'), id: z.uuid(), on: z.boolean() }).strict(),
  z.object({ do: z.literal('addAgency'), name: text(120), opening: z.object(opening).strict() }).strict(),
  z.object({ do: z.literal('changeAgency'), id: z.uuid(), name: text(120), active: z.boolean() }).strict(),
  z.object({ do: z.literal('correct'), id: z.uuid(), set: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('charge'), ...charge }).strict(), z.object({ kind: z.literal('payment'), ...payment }).strict(), z.object({ kind: z.literal('opening'), ...opening }).strict(),
  ]) }).strict(),
  z.object({ do: z.literal('cancel'), id: z.uuid(), reason: text(300) }).strict(),
  z.object({ do: z.literal('settings'), currency: z.enum(CURRENCY_CODES), address: optional(500), bankDetails: optional(500), logo: z.string().max(400_000).regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/).nullable() }).strict(),
]);
type C<D> = Extract<z.output<typeof Change>, { do: D }>;
const ADMIN_ONLY = new Set<z.output<typeof Change>['do']>(['addAgency', 'changeAgency', 'correct', 'cancel', 'settings']);

export async function changeLedger(req: Request): Promise<unknown> {
  const who = await requireLedger(req);
  const c = await readBody(req, Change, 'LEDGER_DETAILS');
  if (ADMIN_ONLY.has(c.do) && !who.isAdmin) throw new HttpError(403, 'NOT_ALLOWED');
  try {
    switch (c.do) {
      case 'addCharge': return await addCharge(who, c);
      case 'addPayment': await addPayment(who, c); break;
      case 'updatePassenger': await updatePassenger(who, c); break;
      case 'noCharge': await setNoCharge(who, c); break;
      case 'addAgency': await addAgency(who, c); break;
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
    with added as (
      insert into ledger_entries (id, org_id, agency_id, kind, amount, date, passenger_id, passenger_name, passport_number, nationality, created_by)
      select ${c.id}::uuid, ${orgId}::uuid, a.id, 'charge', ${c.amount}::bigint, ${c.date}::date, ${c.passengerId}::uuid, ${c.name}::text, ${c.passportNumber}::text, ${c.nationality}::text, ${userId}::uuid
      from agencies a where a.id = ${c.agencyId}::uuid and a.org_id = ${orgId}::uuid and a.active
      on conflict (id) do nothing returning passenger_id
    ),
    billed as (
      update passengers p set name = ${c.name}::text, passport_number = ${c.passportNumber}::text, nationality = ${c.nationality}::text, no_charge_at = null, no_charge_by = null
      from added where p.id = added.passenger_id
    )
    select 1 from added`);
  if (!rows.length) await savedBefore(orgId, c.id);
  return { saved: true };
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

async function setNoCharge({ orgId, userId }: Who, { id, on }: C<'noCharge'>) {
  const rows = await db().update(passengers).set({ noChargeAt: on ? new Date() : null, noChargeBy: on ? userId : null })
    .where(and(eq(passengers.id, id), eq(passengers.orgId, orgId), notBilled)).returning({ id: passengers.id });
  if (!rows.length) throw new HttpError(409, 'ENTRY_GONE');
}

/** Every agency has one opening entry, even at zero, so it can be corrected like any other. */
async function addAgency({ orgId, userId }: Who, c: C<'addAgency'>) {
  await db().execute(sql`
    with added as (insert into agencies (org_id, name) values (${orgId}::uuid, ${c.name}) returning id)
    insert into ledger_entries (org_id, agency_id, kind, amount, date, created_by)
    select ${orgId}::uuid, id, 'opening', ${c.opening.amount}::bigint, ${c.opening.date}::date, ${userId}::uuid from added`);
}

async function changeAgency({ orgId, userId }: Who, c: C<'changeAgency'>) {
  const { rows } = await db().execute(sql`
    with old as (select * from agencies where id = ${c.id}::uuid and org_id = ${orgId}::uuid for update),
    changed as (update agencies a set name = ${c.name}, active = ${c.active} from old where a.id = old.id returning a.*),
    logged as (
      insert into ledger_changes (org_id, agency_id, action, before, after, actor_id)
      select old.org_id, old.id, 'agency', jsonb_build_object('agency', old.name, 'active', old.active), jsonb_build_object('agency', c.name, 'active', c.active), ${userId}::uuid
      from old join changed c on c.id = old.id where (old.name, old.active) is distinct from (c.name, c.active)
    )
    select id from old`);
  if (!rows.length) throw new HttpError(404, 'AGENCY_GONE');
}

/** An entry as it is kept in the history. */
const snapshot = (row: 'old' | 'changed') => {
  const r = sql.identifier(row);
  return sql`jsonb_build_object('kind', ${r}.kind, 'agencyId', ${r}.agency_id, 'agency', (select name from agencies where id = ${r}.agency_id), 'amount', ${r}.amount, 'date', ${r}.date,
    'name', ${r}.passenger_name, 'passportNumber', ${r}.passport_number, 'nationality', ${r}.nationality, 'mode', ${r}.mode, 'note', ${r}.note)`;
};

async function correct({ orgId, userId }: Who, { id, set }: C<'correct'>) {
  const values = [sql`amount = ${set.amount}::bigint`, sql`date = ${set.date}::date`];
  if (set.kind !== 'opening') {
    const [agency] = await db().select({ id: agencies.id }).from(agencies).where(and(eq(agencies.id, set.agencyId), eq(agencies.orgId, orgId)));
    if (!agency) throw new HttpError(404, 'AGENCY_GONE');
    values.push(sql`agency_id = ${set.agencyId}::uuid`);
  }
  if (set.kind === 'charge') values.push(sql`passenger_name = ${set.name}`, sql`passport_number = ${set.passportNumber}`, sql`nationality = ${set.nationality}`);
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
    if (used) throw new HttpError(409, 'CURRENCY_LOCKED'); // 8500 paise would become 8500 baisa
  }
  await db().insert(ledgerSettings).values({ orgId, ...set }).onConflictDoUpdate({ target: ledgerSettings.orgId, set });
}
