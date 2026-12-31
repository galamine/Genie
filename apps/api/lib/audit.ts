import { type SQL, sql } from 'drizzle-orm';
import { db } from './db.js';
import type { LetterLayout } from './profile.js';
import type { AuditAction } from './schema.js';

/**
 * Admin changes and their audit rows, whether made by Galamane or by a company's own admin (lib/staff.ts). Each function is one SQL statement, so a change can never be saved without its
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

/** Adds or replaces a company's sponsor letter. The log says what was done, never what is on the letter. Returns false if there is no such company. */
export async function saveLetter(actorId: string, orgId: string, image: string, layout: LetterLayout): Promise<boolean> {
  const res = await db().execute(sql`
    with org as (select id, name from orgs where id = ${orgId}::uuid),
    old as (select image from org_letters where org_id = ${orgId}::uuid),
    saved as (
      insert into org_letters (org_id, image, layout, updated_at) select id, ${image}::text, ${json(layout)}, now() from org
      on conflict (org_id) do update set image = excluded.image, layout = excluded.layout, updated_at = excluded.updated_at
    ),
    logged as (
      insert into admin_audit (actor_id, action, org_id, subject, after)
      select ${actorId}::uuid, 'company.letter', id, name,
        to_jsonb(case when not exists (select 1 from old) then 'added' when (select image from old) = ${image}::text then 'moved' else 'replaced' end)
      from org
    )
    select id from org`);
  return res.rows.length > 0;
}

/** Returns false if the company had no letter. */
export async function removeLetter(actorId: string, orgId: string): Promise<boolean> {
  const res = await db().execute(sql`
    with removed as (delete from org_letters where org_id = ${orgId}::uuid returning org_id),
    logged as (
      insert into admin_audit (actor_id, action, org_id, subject, after)
      select ${actorId}::uuid, 'company.letter', o.id, o.name, '"removed"'::jsonb from removed r join orgs o on o.id = r.org_id
    )
    select org_id from removed`);
  return res.rows.length > 0;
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

/** `orgId` limits it to one company's codes. */
export async function cancelInvite(actorId: string, id: string, orgId?: string) {
  await db().execute(sql`
    with cancelled as (update invites set revoked_at = now() where id = ${id} and revoked_at is null ${orgId ? sql`and org_id = ${orgId}::uuid` : sql``} returning org_id, hint, uses, max_uses)
    insert into admin_audit (actor_id, action, org_id, subject, before)
    select ${actorId}::uuid, 'invite.cancel', org_id, hint, jsonb_build_object('uses', uses, 'maxUses', max_uses) from cancelled`);
}

/** Replaces the person's earlier reset codes. Returns false for someone who is off, unknown or Galamane staff. */
export async function createReset(actorId: string, userId: string, r: { codeHash: string; expiresAt: Date }): Promise<boolean> {
  const res = await db().execute(sql`
    with target as (select id, org_id, email from users where id = ${userId}::uuid and active and role <> 'genie_admin'),
    cleared as (delete from password_resets where user_id in (select id from target)),
    created as (insert into password_resets (user_id, token_hash, expires_at) select id, ${r.codeHash}, ${r.expiresAt.toISOString()}::timestamptz from target)
    insert into admin_audit (actor_id, action, org_id, subject)
    select ${actorId}::uuid, 'user.reset', org_id, email from target returning id`);
  return res.rows.length > 0;
}
