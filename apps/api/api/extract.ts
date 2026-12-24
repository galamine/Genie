import { and, eq, gte, sql } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';
import { extractWithGemini } from '../lib/gemini.js';
import { handle, HttpError, json, preflight, requireUser } from '../lib/http.js';
import type { ExtractResponse } from '../lib/profile.js';
import { verify } from '../lib/verify.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 2 * 1024 * 1024; // per page, after client-side compression

export const OPTIONS = preflight;

export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const portal = new URL(req.url).searchParams.get('portal') ?? 'unknown';

  // Optional monthly cap per org
  if (user.orgId) {
    const [org] = await db().select().from(schema.orgs).where(eq(schema.orgs.id, user.orgId)).limit(1);
    if (org?.monthlyCap != null) {
      const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
      const [row] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.extractions)
        .where(and(eq(schema.extractions.orgId, user.orgId), eq(schema.extractions.ok, true), gte(schema.extractions.createdAt, monthStart)));
      if ((row?.n ?? 0) >= org.monthlyCap) throw new HttpError(402, 'Monthly extraction limit reached for your organisation');
    }
  }

  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, 'Expected multipart form data with "front" and "last" images');
  const images: { data: Buffer; mimeType: string }[] = [];
  for (const name of ['front', 'last']) {
    const file = form.get(name);
    if (!(file instanceof File)) throw new HttpError(400, `Missing ${name} page image`);
    if (!ALLOWED.has(file.type)) throw new HttpError(415, 'Only JPG, PNG or WebP images are accepted');
    if (file.size > MAX_BYTES) throw new HttpError(413, `${name} page image is too large`);
    images.push({ data: Buffer.from(await file.arrayBuffer()), mimeType: file.type });
  }

  const started = Date.now();
  const log = (row: Partial<typeof schema.extractions.$inferInsert>) =>
    db().insert(schema.extractions).values({
      userId: user.id, orgId: user.orgId, portal, model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      ok: false, durationMs: Date.now() - started, ...row,
    }).catch((e) => console.error('usage log failed', e instanceof Error ? e.message : e));

  let result;
  try {
    let attempt = 0;
    while (true) {
      try { result = await extractWithGemini(images); break; } catch (e) { if (++attempt >= 2) throw e; }
    }
  } catch (e) {
    await log({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' });
    throw new HttpError(502, 'Could not read the passport right now. Please try again.');
  }

  const v = verify(result.raw);
  const counts = { verified: 0, review: 0, flagged: 0 };
  for (const s of Object.values(v.status)) counts[s!.status]++;
  await log({ ok: true, model: result.usage.model, tokensIn: result.usage.tokensIn, tokensOut: result.usage.tokensOut, ...counts });

  const types = result.raw.images.map((i) => i.page_type);
  const body: ExtractResponse = {
    profile: v.profile,
    status: v.status as ExtractResponse['status'],
    pages: { front: types[0] ?? 'other', last: types[1] ?? 'other' },
    warnings: v.warnings,
    mrz: v.mrz,
  };
  return json(req, body);
});
