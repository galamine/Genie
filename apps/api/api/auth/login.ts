import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, signToken, tooManyFailures } from '../../lib/http.js';

const Body = z.object({ email: z.string().email().transform((s) => s.toLowerCase().trim()), password: z.string().min(1) });

export const OPTIONS = preflight;

export const POST = handle(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'LOGIN_DETAILS');
  const { email, password } = parsed.data;

  if (await tooManyFailures(email)) throw new HttpError(429, 'LOGIN_LOCKED');

  const [user] = await db().select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const ok = !!user && user.active && (await bcrypt.compare(password, user.passwordHash));
  await db().insert(schema.loginAttempts).values({ email, ok });
  if (!ok) throw new HttpError(401, 'LOGIN_FAILED');

  const [org] = user.orgId ? await db().select().from(schema.orgs).where(eq(schema.orgs.id, user.orgId)).limit(1) : [];
  if (org && !org.active) throw new HttpError(401, 'ACCOUNT_DISABLED');
  return json(req, {
    token: await signToken(user.id, user.sessionVersion),
    user: { name: user.name, email: user.email, role: user.role, org: org?.name ?? null, ledger: !!org?.ledger },
  });
});
