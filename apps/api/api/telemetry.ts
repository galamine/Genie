import { z } from 'zod';
import { db, schema } from '../lib/db.js';
import { handle, HttpError, json, preflight, requireUser } from '../lib/http.js';

/** Fill telemetry: field ids and outcomes only. Values are rejected by the schema (no value field exists). */
const Body = z.object({
  portal: z.string().max(40),
  step: z.string().max(20),
  extensionVersion: z.string().max(20),
  results: z.array(z.object({
    field: z.string().max(80),
    outcome: z.enum(['filled', 'not_found', 'rejected', 'no_option', 'skipped']),
  }).strict()).max(60),
}).strict();

export const OPTIONS = preflight;

export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, 'Invalid telemetry');
  await db().insert(schema.fillEvents).values({ userId: user.id, ...parsed.data });
  return json(req, { ok: true });
});
