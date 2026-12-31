/**
 * Create (or re-activate) a user, creating the org if needed. Prints a generated password once.
 * A Genie admin needs no org. Without --org, an existing Genie admin keeps the one they have.
 *   node --env-file=apps/api/.env --import tsx apps/api/scripts/user-add.ts --email ops@agency.example --org "Agency name" [--role operator|org_admin]
 *   ... --email admin@agency.example --role genie_admin [--org "Agency name"]
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';

const { values } = parseArgs({ options: { email: { type: 'string' }, org: { type: 'string' }, role: { type: 'string', default: 'operator' } } });
if (!values.email || (!values.org && values.role !== 'genie_admin')) {
  console.error('Usage: --email <email> --org "<org name>" [--role operator|org_admin|genie_admin]. Only a genie_admin can be added without --org.');
  process.exit(1);
}
const role = values.role as 'operator' | 'org_admin' | 'genie_admin';
if (!['operator', 'org_admin', 'genie_admin'].includes(role)) throw new Error('bad role');

const email = values.email.toLowerCase().trim();
let [org] = values.org ? await db().select().from(schema.orgs).where(eq(schema.orgs.name, values.org)).limit(1) : [];
if (!org && values.org) [org] = await db().insert(schema.orgs).values({ name: values.org }).returning();

const password = randomBytes(9).toString('base64url');
const passwordHash = await bcrypt.hash(password, 12);
const [existing] = await db().select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
if (existing) {
  await db().update(schema.users).set({ passwordHash, role, orgId: org?.id, active: true, sessionVersion: sql`${schema.users.sessionVersion} + 1` }).where(eq(schema.users.id, existing.id));
} else {
  await db().insert(schema.users).values({ email, passwordHash, role, orgId: org?.id });
}
console.log(`${existing ? 'Updated' : 'Created'} ${role} ${email}${org ? ` in "${org.name}"` : ''}`);
console.log(`Password (shown once, share it securely): ${password}`);
