import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { createReset } from './audit.js';
import { db, schema } from './db.js';
import { HttpError } from './http.js';
import { hashCode, newCode } from './invites.js';

/** Reset codes: an admin makes one and passes it on, so no email service is needed. */
const RESET_HOURS = 24;

/** The code is returned here and never again. */
export async function newReset(actorId: string, userId: string) {
  const code = newCode(), expiresAt = new Date(Date.now() + RESET_HOURS * 3_600_000);
  if (!(await createReset(actorId, userId, { codeHash: hashCode(code), expiresAt }))) throw new HttpError(403, 'NOT_ALLOWED');
  return { code, expiresAt };
}

/** Whose password the code resets, or null if it cannot be used. Never Galamane staff: a company admin can make codes. */
export async function findReset(code: string) {
  const { passwordResets: r, users, orgs } = schema;
  const [row] = await db().select({ email: users.email, orgActive: orgs.active }).from(r).innerJoin(users, eq(users.id, r.userId)).leftJoin(orgs, eq(orgs.id, users.orgId))
    .where(and(eq(r.tokenHash, hashCode(code)), isNull(r.usedAt), gt(r.expiresAt, new Date()), eq(users.active, true), ne(users.role, 'genie_admin'))).limit(1);
  return row && row.orgActive !== false ? { email: row.email } : null;
}

/** Uses the code once: new password, signed out everywhere, and any "too many attempts" wait is over. */
export async function useReset(code: string, passwordHash: string): Promise<boolean> {
  const { rows } = await db().execute(sql`
    with claimed as (update password_resets set used_at = now() where token_hash = ${hashCode(code)} and used_at is null and expires_at > now() returning user_id),
    changed as (
      update users u set password_hash = ${passwordHash}, session_version = session_version + 1
      from claimed where u.id = claimed.user_id and u.active and u.role <> 'genie_admin' returning u.email
    ),
    forgiven as (delete from login_attempts where not ok and email in (select email from changed))
    select email from changed`);
  return rows.length > 0;
}
