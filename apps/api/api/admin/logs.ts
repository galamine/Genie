import { and, count, desc, eq, gte, like, lt } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, json, preflight, readQuery, requireAdmin } from '../../lib/http.js';

export const OPTIONS = preflight;

const page = z.coerce.number().int().min(0).max(10_000).default(0), size = z.coerce.number().int().min(1).max(100).default(50);
/** Two lists behind one address, because Vercel's Hobby plan allows 12 functions. */
const Query = z.discriminatedUnion('list', [
  z.object({
    list: z.literal('reads'), page, size, org: z.uuid().optional(), result: z.enum(['ok', 'failed']).optional(),
    from: z.iso.datetime().optional(), to: z.iso.datetime().optional(), ref: z.string().max(200).optional(),
  }).strict(),
  z.object({ list: z.literal('changes'), page, size, about: z.enum(['company', 'user', 'invite']).optional() }).strict(),
]);
type Filter<L> = Extract<z.output<typeof Query>, { list: L }>;

export const GET = handle(async (req) => {
  await requireAdmin(req);
  const q = readQuery(req, Query);
  return json(req, q.list === 'reads' ? await reads(q) : await changes(q));
});

/** Finds the reference in a pasted error report, or takes the start of one. */
function refPattern(text: string): string {
  const s = text.toUpperCase();
  const ref = s.match(/\b[0-9A-F]{4}-[0-9A-F]{4}\b/)?.[0] ?? s.replace(/[^0-9A-Z-]/g, '');
  return `[${ref}%`;
}

/** Every passport read. Counts and timings only: no passport data exists to show. */
async function reads(q: Filter<'reads'>) {
  const { extractions: e, users, orgs } = schema;
  const where = and(
    q.org ? eq(e.orgId, q.org) : undefined,
    q.result ? eq(e.ok, q.result === 'ok') : undefined,
    q.from ? gte(e.createdAt, new Date(q.from)) : undefined,
    q.to ? lt(e.createdAt, new Date(q.to)) : undefined,
    q.ref ? like(e.error, refPattern(q.ref)) : undefined,
  );
  const [found, [{ total }]] = await Promise.all([
    db().select({
      id: e.id, createdAt: e.createdAt, ok: e.ok, error: e.error, durationMs: e.durationMs, verified: e.verified, review: e.review, flagged: e.flagged,
      portal: e.portal, orgId: e.orgId, company: orgs.name, person: users.name, email: users.email,
    }).from(e).innerJoin(users, eq(users.id, e.userId)).leftJoin(orgs, eq(orgs.id, e.orgId)).where(where).orderBy(desc(e.createdAt), desc(e.id)).limit(q.size).offset(q.page * q.size),
    db().select({ total: count() }).from(e).where(where),
  ]);
  const rows = found.map(({ error, ...r }) => {
    const [, ref = null, code = null, detail = null] = error?.match(/^\[([^\]]+)\] ([A-Z_]+)(?:: (.*))?$/) ?? [];
    return { ...r, ref, code, detail };
  });
  return { rows, total, pageSize: q.size };
}

/** What Genie admins changed, newest first. */
async function changes(q: Filter<'changes'>) {
  const { adminAudit: a, users, orgs } = schema;
  const where = q.about ? like(a.action, `${q.about}.%`) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db().select({ id: a.id, createdAt: a.createdAt, action: a.action, subject: a.subject, before: a.before, after: a.after, orgId: a.orgId, company: orgs.name, actor: users.name, actorEmail: users.email })
      .from(a).innerJoin(users, eq(users.id, a.actorId)).leftJoin(orgs, eq(orgs.id, a.orgId)).where(where).orderBy(desc(a.createdAt), desc(a.id)).limit(q.size).offset(q.page * q.size),
    db().select({ total: count() }).from(a).where(where),
  ]);
  return { rows, total, pageSize: q.size };
}
