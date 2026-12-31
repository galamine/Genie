import { type SQL, sql } from 'drizzle-orm';
import type { AuditAction } from './schema.js';
import { db } from './db.js';

/**
 * Admin changes and their audit rows. Each function is one SQL statement, so a change can never be saved without its
 * audit row (Neon over HTTP has no interactive transactions).
 */
const json = (v: unknown) => sql`${JSON.stringify(v ?? null)}::jsonb`;

interface Field { column: 'monthly_cap' | 'active' | 'ledger' | 'role'; action: AuditAction; value: unknown }

/** Returns false if the row does not exist. Fields that already have the new value are not logged. */
async function change(table: 'orgs' | 'users', id: string, actorId: string, org: SQL, subject: SQL, fields: Field[]): Promise<boolean> {
  const sets = fields.map((f) => sql`${sql.identifier(f.column)} = ${f.value}`);
  const rows = fields.map((f) => sql`(${f.action}::text, coalesce(to_jsonb(old.${sql.identifier(f.column)}), 'null'::jsonb), ${json(f.value)})`);
  const res = await db().execute(sql`
    with old as (select * from ${sql.identifier(table)} where id = ${id} for update),
    changed as (update ${sql.identifier(table)} t set ${sql.join(sets, sql`, `)} from old where t.id = old.id returning t.id),
    logged as (
      insert into admin_audit (actor_id, action, org_id, subject, before, after)
      select ${actorId}::uuid, v.action, ${org}, ${subject}, v.was, v.now
      from old cross join lateral (values ${sql.join(rows, sql`, `)}) v(action, was, now)
      where v.was is distinct from v.now
    )
    select id from old`);
  return res.rows.length > 0;
}

export function changeOrg(actorId: string, id: string, set: { active?: boolean; ledger?: boolean; monthlyCap?: number | null }) {
  const fields: Field[] = [];
  if (set.active !== undefined) fields.push({ column: 'active', action: 'company.active', value: set.active });
  if (set.ledger !== undefined) fields.push({ column: 'ledger', action: 'company.ledger', value: set.ledger });
  if (set.monthlyCap !== undefined) fields.push({ column: 'monthly_cap', action: 'company.limit', value: set.monthlyCap });
  return change('orgs', id, actorId, sql`old.id`, sql`old.name`, fields);
}

export function changeUser(actorId: string, id: string, set: { active?: boolean; role?: 'operator' | 'org_admin' }) {
  const fields: Field[] = [];
  if (set.active !== undefined) fields.push({ column: 'active', action: 'user.active', value: set.active });
  if (set.role !== undefined) fields.push({ column: 'role', action: 'user.role', value: set.role });
  return change('users', id, actorId, sql`old.org_id`, sql`old.email`, fields);
}

export async function createInvite(actorId: string, i: { codeHash: string; hint: string; orgId: string | null; maxUses: number; expiresAt: Date }) {
  await db().execute(sql`
    with created as (
      insert into invites (code_hash, hint, org_id, max_uses, expires_at, created_by)
      values (${i.codeHash}, ${i.hint}, ${i.orgId}::uuid, ${i.maxUses}, ${i.expiresAt.toISOString()}::timestamptz, ${actorId}::uuid)
      returning org_id, hint
    )
    insert into admin_audit (actor_id, action, org_id, subject, after)
    select ${actorId}::uuid, 'invite.create', org_id, hint, ${json({ maxUses: i.maxUses })} from created`);
}

export async function cancelInvite(actorId: string, id: string) {
  await db().execute(sql`
    with cancelled as (update invites set revoked_at = now() where id = ${id} and revoked_at is null returning org_id, hint, uses, max_uses)
    insert into admin_audit (actor_id, action, org_id, subject, before)
    select ${actorId}::uuid, 'invite.cancel', org_id, hint, jsonb_build_object('uses', uses, 'maxUses', max_uses) from cancelled`);
}
