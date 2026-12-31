import { eq, sql } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';
import { handle, HttpError, json, preflight, readBody, requireUser } from '../lib/http.js';
import { changeLedger, readLedger } from '../lib/ledger.js';
import { limitReached } from '../lib/limits.js';
import { companyComplete, CompanySchema } from '../lib/profile.js';
import { changeStaff, readStaff } from '../lib/staff.js';

export const OPTIONS = preflight;

const { orgs } = schema;
const profile = { name: orgs.name, country: orgs.country, contactName: orgs.contactName, phone: orgs.phone, email: orgs.email, licenceNo: orgs.licenceNo, defaults: orgs.defaults };

const asks = (req: Request, what: string) => new URL(req.url).searchParams.has(what);

/** Agency accounts (lib/ledger.ts) and a company's own staff (lib/staff.ts). They share this file because of the 12-function limit. */
export const POST = handle(async (req) => json(req, await (asks(req, 'staff') ? changeStaff(req) : changeLedger(req))));

/** The signed-in person's own company, and whether it can still read passports this month. */
export const GET = handle(async (req) => {
  if (asks(req, 'staff')) return json(req, await readStaff(req));
  if (asks(req, 'ledger')) return json(req, await readLedger(req));
  const user = await requireUser(req);
  // The sponsor letter is large, so it is only sent when asked for. It shares this file because of the 12-function limit.
  if (asks(req, 'letter')) {
    const { orgLetters } = schema;
    const [letter] = user.orgId ? await db().select({ image: orgLetters.image, layout: orgLetters.layout }).from(orgLetters).where(eq(orgLetters.orgId, user.orgId)).limit(1) : [];
    return json(req, { letter: letter ?? null });
  }
  const [row] = user.orgId ? await db().select({ ...profile, id: orgs.id, monthlyCap: orgs.monthlyCap, ledger: orgs.ledger, hasLetter: sql<boolean>`exists (select 1 from org_letters l where l.org_id = "orgs"."id")` }).from(orgs).where(eq(orgs.id, user.orgId)).limit(1) : [];
  if (!row) return json(req, { company: null, complete: true, canEdit: false, limitReached: false, ledger: false });
  const { id, monthlyCap, ledger, hasLetter, ...company } = row;
  return json(req, { company, complete: companyComplete(company), canEdit: user.role !== 'operator', limitReached: await limitReached(id, monthlyCap), ledger: ledger && user.role !== 'genie_admin', hasLetter });
});

export const PUT = handle(async (req) => {
  const user = await requireUser(req);
  if (user.role === 'operator' || !user.orgId) throw new HttpError(403, 'NOT_ALLOWED');
  const data = await readBody(req, CompanySchema, 'COMPANY_DETAILS');
  const [company] = await db().update(orgs).set(data).where(eq(orgs.id, user.orgId)).returning(profile);
  return json(req, { company, complete: true, canEdit: true });
});
