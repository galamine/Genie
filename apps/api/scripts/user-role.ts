/**
 * Change a user's role without touching their password. The only way to make a Genie admin.
 *   node --env-file=apps/api/.env --import tsx apps/api/scripts/user-role.ts --email <email> --role operator|org_admin|genie_admin
 */
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';

const { values } = parseArgs({ options: { email: { type: 'string' }, role: { type: 'string' } } });
const role = schema.roleEnum.enumValues.find((r) => r === values.role);
if (!values.email || !role) {
  console.error('Usage: --email <email> --role operator|org_admin|genie_admin');
  process.exit(1);
}
const rows = await db().update(schema.users).set({ role }).where(eq(schema.users.email, values.email.toLowerCase().trim())).returning({ email: schema.users.email });
console.log(rows.length ? `${rows[0].email} is now ${role}` : 'No user with that email');
process.exit(rows.length ? 0 : 1);
