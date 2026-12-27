import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, signToken } from '../../lib/http.js';
import { findInvite, redeemInvite } from '../../lib/invites.js';
import { goodPassword, SignupSchema } from '../../lib/profile.js';

export const OPTIONS = preflight;

const CheckOnly = z.object({ code: z.string().min(1).max(60) }).strict();
const isDuplicate = (e: unknown) => [e, (e as { cause?: unknown })?.cause].some((x) => (x as { code?: string })?.code === '23505');

/**
 * { code } alone checks an invite: returns the company it belongs to, or null for a new one.
 * With the person's details it creates the account and signs them in. A new company must at least send its name.
 */
export const POST = handle(async (req) => {
  const body = await req.json().catch(() => null);
  const check = CheckOnly.safeParse(body);
  if (check.success) {
    const invite = await findInvite(check.data.code);
    if (!invite) throw new HttpError(400, 'INVITE_INVALID');
    return json(req, { company: invite.company });
  }

  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.every((i) => i.path[0] === 'company') ? 'COMPANY_DETAILS' : 'SIGNUP_DETAILS');
  const { code, name, email, password, company } = parsed.data;
  if (!goodPassword(password, email)) throw new HttpError(400, 'PASSWORD_WEAK');
  const invite = await findInvite(code); // before the costly password hash
  if (!invite) throw new HttpError(400, 'INVITE_INVALID');
  if (!invite.orgId && !company) throw new HttpError(400, 'COMPANY_DETAILS');

  const passwordHash = await bcrypt.hash(password, 12);
  let created: { id: string } | null;
  try { created = await redeemInvite(code, { name, email, passwordHash }, company); } catch (e) {
    if (isDuplicate(e)) throw new HttpError(409, 'EMAIL_TAKEN');
    throw e;
  }
  if (!created) throw new HttpError(400, 'INVITE_INVALID');

  const [row] = await db().select({ role: schema.users.role, org: schema.orgs.name }).from(schema.users)
    .leftJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId)).where(eq(schema.users.id, created.id)).limit(1);
  return json(req, { token: await signToken(created.id), user: { name, email, role: row.role, org: row.org } }, 201);
});
