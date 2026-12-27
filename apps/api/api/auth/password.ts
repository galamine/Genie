import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../lib/db.js';
import { handle, HttpError, json, preflight, readBody, requireUser, signToken, tooManyFailures } from '../../lib/http.js';
import { goodPassword } from '../../lib/profile.js';

export const OPTIONS = preflight;

const Body = z.object({ current: z.string().min(1).max(200), next: z.string().max(200) }).strict();

/** Changes the signed-in person's password. Every other device is signed out; this one gets a new token. */
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const { current, next } = await readBody(req, Body);
  if (!goodPassword(next, user.email) || next === current) throw new HttpError(400, 'PASSWORD_WEAK');
  // Same limit as sign-in, so a stolen session cannot be used to guess the password.
  if (await tooManyFailures(user.email)) throw new HttpError(429, 'LOGIN_LOCKED');
  if (!(await bcrypt.compare(current, user.passwordHash))) {
    await db().insert(schema.loginAttempts).values({ email: user.email, ok: false });
    throw new HttpError(400, 'PASSWORD_WRONG'); // not 401: the session itself is fine
  }
  const { users } = schema;
  const [row] = await db().update(users).set({ passwordHash: await bcrypt.hash(next, 12), sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, user.id)).returning({ version: users.sessionVersion });
  return json(req, { token: await signToken(user.id, row.version) });
});
