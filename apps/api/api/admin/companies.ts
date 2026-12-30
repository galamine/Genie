import { asc, sql } from 'drizzle-orm';
import { z } from 'zod';
import { changeOrg } from '../../lib/audit.js';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, readBody, requireAdmin } from '../../lib/http.js';

export const OPTIONS = preflight;

const Patch = z.object({ id: z.uuid(), active: z.boolean().optional(), ledger: z.boolean().optional(), monthlyCap: z.number().int().min(0).max(1_000_000).nullable().optional() }).strict()
  .refine((p) => p.active !== undefined || p.ledger !== undefined || p.monthlyCap !== undefined);

/** Every company with its team size and passport reads. Counts only: a company's passengers and accounts are never shown here. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  const { orgs } = schema;
  const month = sql`date_trunc('month', now() at time zone 'utc') at time zone 'utc'`;
  const companies = await db().select({
    id: orgs.id, name: orgs.name, active: orgs.active, ledger: orgs.ledger, monthlyCap: orgs.monthlyCap, createdAt: orgs.createdAt,
    country: orgs.country, contactName: orgs.contactName, phone: orgs.phone, email: orgs.email, licenceNo: orgs.licenceNo,
    users: sql<number>`(select count(*)::int from users u where u.org_id = "orgs"."id")`,
    readsThisMonth: sql<number>`(select count(*)::int from extractions e where e.org_id = "orgs"."id" and e.ok and e.created_at >= ${month})`,
    failedThisMonth: sql<number>`(select count(*)::int from extractions e where e.org_id = "orgs"."id" and not e.ok and e.created_at >= ${month})`,
    lastRead: sql<string | null>`(select max(e.created_at) from extractions e where e.org_id = "orgs"."id")`,
  }).from(orgs).orderBy(asc(orgs.name));
  return json(req, { companies });
});

export const PATCH = handle(async (req) => {
  const admin = await requireAdmin(req);
  const { id, ...set } = await readBody(req, Patch);
  if (set.active === false && id === admin.orgId) throw new HttpError(403, 'NOT_ALLOWED'); // would lock the admin out
  if (!(await changeOrg(admin.id, id, set))) throw new HttpError(404, 'BAD_REQUEST');
  return json(req, { ok: true });
});
