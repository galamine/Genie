/**
 * Loads a company's sponsor letter. The scan carries a signature and stamp: keep it outside git (samples/ is ignored).
 *   node --env-file=apps/api/.env --import tsx apps/api/scripts/letter-set.ts --org "<company name>" --image samples/letter.jpg --layout samples/letter.json
 *   ... --org "<company name>" --remove
 * Layout: { "name": {"x","y"}, "nationality": …, "passportNumber": …, "dateOfBirth": …, "size", "left" }, all as parts of the image (0 to 1).
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';
import { LetterLayoutSchema } from '../lib/profile.js';

const { values } = parseArgs({ options: { org: { type: 'string' }, image: { type: 'string' }, layout: { type: 'string' }, remove: { type: 'boolean' } } });
const fail = (message: string): never => { console.error(message); process.exit(1); };
if (!values.org || (!values.remove && !(values.image && values.layout))) fail('Usage: --org <company name> (--image <jpg|png> --layout <json> | --remove)');

const found = await db().select({ id: schema.orgs.id, name: schema.orgs.name }).from(schema.orgs).where(eq(schema.orgs.name, values.org!));
if (found.length !== 1) fail(found.length ? 'More than one company has that name' : 'No company with that name');
const [org] = found;

if (values.remove) {
  const gone = await db().delete(schema.orgLetters).where(eq(schema.orgLetters.orgId, org.id)).returning({ orgId: schema.orgLetters.orgId });
  console.log(gone.length ? `Letter removed for ${org.name}` : `${org.name} had no letter`);
} else {
  const type = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' }[extname(values.image!).toLowerCase()] ?? fail('The letter must be a JPG or PNG image');
  const bytes = readFileSync(values.image!);
  if (bytes.length > 2 * 1024 * 1024) fail('The image must be 2 MB or smaller');
  const layout = LetterLayoutSchema.parse(JSON.parse(readFileSync(values.layout!, 'utf8')));
  const row = { image: `data:${type};base64,${bytes.toString('base64')}`, layout, updatedAt: new Date() };
  await db().insert(schema.orgLetters).values({ orgId: org.id, ...row }).onConflictDoUpdate({ target: schema.orgLetters.orgId, set: row });
  console.log(`Letter saved for ${org.name} (${Math.round(bytes.length / 1024)} KB)`);
}
process.exit(0);
