import { createHash, randomInt } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { db, schema } from './db.js';
import type { NewCompany } from './profile.js';

export const INVITE_DAYS = 7;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

/** 12 random characters (about 59 bits), so codes cannot be guessed. */
export function newCode(): string {
  const c = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}
const normalize = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const hashCode = (code: string) => createHash('sha256').update(normalize(code)).digest('hex');

/** The invite and its company (null for a new company), or null if the code cannot be used. */
export async function findInvite(code: string) {
  const { invites, orgs } = schema;
  const [row] = await db().select({ id: invites.id, orgId: invites.orgId, company: orgs.name, orgActive: orgs.active }).from(invites)
    .leftJoin(orgs, eq(orgs.id, invites.orgId))
    .where(and(eq(invites.codeHash, hashCode(code)), isNull(invites.revokedAt), gt(invites.expiresAt, new Date()), lt(invites.uses, invites.maxUses)))
    .limit(1);
  return row && row.orgActive !== false ? row : null;
}

/**
 * Uses the invite once and creates the user, plus the company when the invite has none yet. One SQL statement, so it all
 * happens or nothing does. If two people use a new-company code at once, the row lock makes the second join the first's company.
 * Returns null if the code stopped being valid. Throws Postgres error 23505 if the email is taken.
 */
export async function redeemInvite(code: string, u: { name: string; email: string; passwordHash: string }, c?: NewCompany): Promise<{ id: string } | null> {
  const freshId = c ? sql`gen_random_uuid()` : sql`null::uuid`;
  const defaults = c?.defaults ? JSON.stringify(c.defaults) : null;
  const res = await db().execute(sql`
    with fresh as materialized (select ${freshId} as id),
    claimed as (
      update invites set uses = uses + 1, org_id = coalesce(org_id, (select id from fresh))
      where code_hash = ${hashCode(code)} and revoked_at is null and expires_at > now() and uses < max_uses
        and (org_id is not null or (select id from fresh) is not null)
      returning org_id
    ),
    org as (
      insert into orgs (id, name, country, contact_name, phone, email, licence_no, defaults)
      select org_id, ${c?.name ?? ''}::text, ${c?.country ?? null}::text, ${c?.contactName ?? null}::text, ${c?.phone ?? null}::text,
        ${c?.email ?? null}::text, ${c?.licenceNo ?? null}::text, ${defaults}::jsonb
      from claimed where org_id = (select id from fresh)
      returning id
    )
    insert into users (org_id, name, email, password_hash, role)
    select org_id, ${u.name}::text, ${u.email}::text, ${u.passwordHash}::text,
      (case when exists (select 1 from org) then 'org_admin' else 'operator' end)::role
    from claimed
    returning id`);
  return (res.rows[0] as { id: string } | undefined) ?? null;
}
