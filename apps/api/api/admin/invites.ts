import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, readBody, requireAdmin } from '../../lib/http.js';
import { hashCode, INVITE_DAYS, newCode } from '../../lib/invites.js';

export const OPTIONS = preflight;

const Create = z.object({ orgId: z.uuid().nullable(), maxUses: z.number().int().min(1).max(100) }).strict();
const Cancel = z.object({ id: z.uuid() }).strict();

export const GET = handle(async (req) => {
  await requireAdmin(req);
  const { invites: i, orgs } = schema;
  const invites = await db().select({ id: i.id, hint: i.hint, orgId: i.orgId, company: orgs.name, maxUses: i.maxUses, uses: i.uses, expiresAt: i.expiresAt, revokedAt: i.revokedAt, createdAt: i.createdAt })
    .from(i).leftJoin(orgs, eq(orgs.id, i.orgId)).orderBy(desc(i.createdAt)).limit(200);
  return json(req, { invites });
});

/** The code is returned here and never again. */
export const POST = handle(async (req) => {
  const admin = await requireAdmin(req);
  const { orgId, maxUses } = await readBody(req, Create);
  if (orgId) {
    const [org] = await db().select({ id: schema.orgs.id }).from(schema.orgs).where(eq(schema.orgs.id, orgId)).limit(1);
    if (!org) throw new HttpError(404, 'BAD_REQUEST');
  }
  const code = newCode();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  await db().insert(schema.invites).values({ codeHash: hashCode(code), hint: code.slice(-4), orgId, maxUses, expiresAt, createdBy: admin.id });
  return json(req, { code, expiresAt }, 201);
});

/** Cancels a code. People who already signed up with it keep their accounts. */
export const PATCH = handle(async (req) => {
  await requireAdmin(req);
  const { id } = await readBody(req, Cancel);
  await db().update(schema.invites).set({ revokedAt: new Date() }).where(and(eq(schema.invites.id, id), isNull(schema.invites.revokedAt)));
  return json(req, { ok: true });
});
