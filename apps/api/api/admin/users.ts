import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, readBody, requireAdmin } from '../../lib/http.js';

export const OPTIONS = preflight;

/** genie_admin cannot be given or taken here: that needs database access (scripts/user-role.ts). */
const Patch = z.object({ id: z.uuid(), active: z.boolean().optional(), role: z.enum(['operator', 'org_admin']).optional() }).strict()
  .refine((p) => p.active !== undefined || p.role !== undefined);

export const GET = handle(async (req) => {
  await requireAdmin(req);
  const { users: u } = schema;
  const users = await db().select({ id: u.id, orgId: u.orgId, name: u.name, email: u.email, role: u.role, active: u.active, createdAt: u.createdAt })
    .from(u).orderBy(asc(u.email));
  return json(req, { users });
});

export const PATCH = handle(async (req) => {
  await requireAdmin(req);
  const { id, ...set } = await readBody(req, Patch);
  const [target] = await db().select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, id)).limit(1);
  if (!target) throw new HttpError(404, 'BAD_REQUEST');
  if (target.role === 'genie_admin') throw new HttpError(403, 'NOT_ALLOWED');
  await db().update(schema.users).set(set).where(eq(schema.users.id, id));
  return json(req, { ok: true });
});
