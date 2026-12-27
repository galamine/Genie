import { eq } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';
import { handle, HttpError, json, preflight, readBody, requireUser } from '../lib/http.js';
import { limitReached } from '../lib/limits.js';
import { companyComplete, CompanySchema } from '../lib/profile.js';

export const OPTIONS = preflight;

const { orgs } = schema;
const profile = { name: orgs.name, country: orgs.country, contactName: orgs.contactName, phone: orgs.phone, email: orgs.email, licenceNo: orgs.licenceNo, defaults: orgs.defaults };

/** The signed-in person's own company, and whether it can still read passports this month. */
export const GET = handle(async (req) => {
  const user = await requireUser(req);
  const [row] = user.orgId ? await db().select({ ...profile, id: orgs.id, monthlyCap: orgs.monthlyCap }).from(orgs).where(eq(orgs.id, user.orgId)).limit(1) : [];
  if (!row) return json(req, { company: null, complete: true, canEdit: false, limitReached: false });
  const { id, monthlyCap, ...company } = row;
  return json(req, { company, complete: companyComplete(company), canEdit: user.role !== 'operator', limitReached: await limitReached(id, monthlyCap) });
});

export const PUT = handle(async (req) => {
  const user = await requireUser(req);
  if (user.role === 'operator' || !user.orgId) throw new HttpError(403, 'NOT_ALLOWED');
  const data = await readBody(req, CompanySchema, 'COMPANY_DETAILS');
  const [company] = await db().update(orgs).set(data).where(eq(orgs.id, user.orgId)).returning(profile);
  return json(req, { company, complete: true, canEdit: true });
});
