import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { changeOrg, removeLetter, saveLetter } from '../../lib/audit.js';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, readBody, readQuery, requireAdmin } from '../../lib/http.js';
import { LetterLayoutSchema } from '../../lib/profile.js';

export const OPTIONS = preflight;

const Patch = z.object({ id: z.uuid(), active: z.boolean().optional(), ledger: z.boolean().optional(), monthlyCap: z.number().int().min(0).max(1_000_000).nullable().optional() }).strict()
  .refine((p) => p.active !== undefined || p.ledger !== undefined || p.monthlyCap !== undefined);

/** The sponsor letters share this file because of the 12-function limit. `letter` is the company's id. */
const LetterOf = z.object({ letter: z.uuid() }).strict();
const Letter = z.object({
  id: z.uuid(),
  // A JPG or PNG by its first bytes too, up to 2 MB.
  image: z.string().max(2_800_000).regex(/^data:image\/(jpeg;base64,\/9j\/|png;base64,iVBORw0KGgo)[A-Za-z0-9+/]+=*$/),
  layout: LetterLayoutSchema,
}).strict();

/** Every company with its team size and passport reads. Counts only: a company's passengers and accounts are never shown here. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  if (new URL(req.url).searchParams.has('letter')) {
    const { orgLetters: l } = schema;
    const [letter] = await db().select({ image: l.image, layout: l.layout }).from(l).where(eq(l.orgId, readQuery(req, LetterOf).letter)).limit(1);
    return json(req, { letter: letter ?? null });
  }
  const { orgs } = schema;
  const month = sql`date_trunc('month', now() at time zone 'utc') at time zone 'utc'`;
  const companies = await db().select({
    id: orgs.id, name: orgs.name, active: orgs.active, ledger: orgs.ledger, monthlyCap: orgs.monthlyCap, createdAt: orgs.createdAt,
    country: orgs.country, contactName: orgs.contactName, phone: orgs.phone, email: orgs.email, licenceNo: orgs.licenceNo,
    letterAt: sql<string | null>`(select l.updated_at from org_letters l where l.org_id = "orgs"."id")`,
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

export const PUT = handle(async (req) => {
  const admin = await requireAdmin(req);
  const { id, image, layout } = await readBody(req, Letter, 'LETTER_DETAILS');
  if (!(await saveLetter(admin.id, id, image, layout))) throw new HttpError(404, 'BAD_REQUEST');
  return json(req, { ok: true });
});

/** Removing a letter that is already gone is not an error. */
export const DELETE = handle(async (req) => {
  const admin = await requireAdmin(req);
  await removeLetter(admin.id, readQuery(req, LetterOf).letter);
  return json(req, { ok: true });
});
