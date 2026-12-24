import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, signToken, tooManyFailures } from '../../lib/http.js';

const Body = z.object({ email: z.string().email().transform((s) => s.toLowerCase().trim()), password: z.string().min(1) });

export const OPTIONS = preflight;

export const POST = handle(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Email and password are required');
  const { email, password } = parsed.data;

  if (await tooManyFailures(email)) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');

  const [user] = await db().select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const ok = !!user && user.active && (await bcrypt.compare(password, user.passwordHash));
  await db().insert(schema.loginAttempts).values({ email, ok });
  if (!ok) throw new HttpError(401, 'Wrong email or password');

  const [org] = user.orgId ? await db().select().from(schema.orgs).where(eq(schema.orgs.id, user.orgId)).limit(1) : [];
  return json(req, {
    token: await signToken(user.id),
    user: { email: user.email, role: user.role, org: org?.name ?? null },
  });
});
