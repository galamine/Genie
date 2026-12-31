import { and, asc, desc, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { cancelInvite, changeUser, createInvite } from './audit.js';
import { db, schema } from './db.js';
import { HttpError, readBody, requireUser } from './http.js';
import { hashCode, INVITE_DAYS, newCode } from './invites.js';
import { newReset } from './resets.js';

/**
 * A company admin's own staff. They see everyone in their company, but only change operators: another admin's access,
 * and who is an admin, stay with Galamane. Every change is in Galamane's audit log.
 */
async function requireCompanyAdmin(req: Request) {
  const user = await requireUser(req);
  if (user.role !== 'org_admin' || !user.orgId) throw new HttpError(403, 'NOT_ALLOWED');
  return { userId: user.id, orgId: user.orgId };
}

export async function readStaff(req: Request) {
  const { orgId } = await requireCompanyAdmin(req);
  const { users: u, invites: i } = schema;
  const [people, invites] = await Promise.all([
    db().select({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, createdAt: u.createdAt,
      lastRead: sql<string | null>`(select max(e.created_at) from extractions e where e.user_id = "users"."id")` })
      .from(u).where(and(eq(u.orgId, orgId), ne(u.role, 'genie_admin'))).orderBy(asc(u.email)),
    db().select({ id: i.id, hint: i.hint, uses: i.uses, maxUses: i.maxUses, expiresAt: i.expiresAt }).from(i)
      .where(and(eq(i.orgId, orgId), isNull(i.revokedAt), gt(i.expiresAt, new Date()), lt(i.uses, i.maxUses))).orderBy(desc(i.createdAt)),
  ]);
  return { people, invites };
}

const Change = z.discriminatedUnion('do', [
  z.object({ do: z.literal('invite'), maxUses: z.number().int().min(1).max(20) }).strict(),
  z.object({ do: z.literal('cancelInvite'), id: z.uuid() }).strict(),
  z.object({ do: z.literal('setActive'), id: z.uuid(), active: z.boolean() }).strict(),
  z.object({ do: z.literal('resetCode'), id: z.uuid() }).strict(),
]);

export async function changeStaff(req: Request) {
  const { userId, orgId } = await requireCompanyAdmin(req);
  const c = await readBody(req, Change);
  if (c.do === 'invite') {
    const code = newCode(), expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    await createInvite(userId, { codeHash: hashCode(code), hint: code.slice(-4), orgId, maxUses: c.maxUses, expiresAt });
    return { code, expiresAt };
  }
  if (c.do === 'cancelInvite') { await cancelInvite(userId, c.id, orgId); return { ok: true }; }
  const { users: u } = schema;
  const [operator] = await db().select({ id: u.id }).from(u).where(and(eq(u.id, c.id), eq(u.orgId, orgId), eq(u.role, 'operator'))).limit(1);
  if (!operator) throw new HttpError(403, 'NOT_ALLOWED');
  if (c.do === 'resetCode') return newReset(userId, c.id);
  await changeUser(userId, c.id, { active: c.active });
  return { ok: true };
}
