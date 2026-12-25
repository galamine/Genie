import { and, eq, gte, sql } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';
import { extractWithGemini } from '../lib/gemini.js';
import { handle, HttpError, json, preflight, requireUser, safeDetail } from '../lib/http.js';
import type { ExtractResponse } from '../lib/profile.js';
import { classifyReadError, pageProblem } from '../lib/reading-errors.js';
import { verify } from '../lib/verify.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** All attempts together must finish inside maxDuration (60 s, vercel.json). A normal read takes 10-30 s. */
const READ_BUDGET_MS = 52_000;
const MIN_RETRY_MS = 25_000;
const MAX_BYTES = 2 * 1024 * 1024; // per page, after client-side compression

export const OPTIONS = preflight;

export const POST = handle(async (req, ref) => {
  const user = await requireUser(req);
  const portal = new URL(req.url).searchParams.get('portal') ?? 'unknown';

  // Optional monthly cap per org
  if (user.orgId) {
    const [org] = await db().select().from(schema.orgs).where(eq(schema.orgs.id, user.orgId)).limit(1);
    if (org?.monthlyCap != null) {
      const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
      const [row] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.extractions)
        .where(and(eq(schema.extractions.orgId, user.orgId), eq(schema.extractions.ok, true), gte(schema.extractions.createdAt, monthStart)));
      if ((row?.n ?? 0) >= org.monthlyCap) throw new HttpError(402, 'LIMIT_REACHED');
    }
  }

  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, 'BAD_REQUEST');
  const images: { data: Buffer; mimeType: string }[] = [];
  for (const name of ['front', 'last']) {
    const file = form.get(name);
    if (!(file instanceof File)) throw new HttpError(400, 'BAD_REQUEST');
    if (!ALLOWED.has(file.type)) throw new HttpError(415, 'FILE_TYPE');
    if (file.size > MAX_BYTES) throw new HttpError(413, 'IMAGE_TOO_LARGE');
    images.push({ data: Buffer.from(await file.arrayBuffer()), mimeType: file.type });
  }

  if (images[0].data.equals(images[1].data)) throw new HttpError(422, 'SAME_IMAGE');

  const started = Date.now();
  const log = (row: Partial<typeof schema.extractions.$inferInsert>) =>
    db().insert(schema.extractions).values({
      userId: user.id, orgId: user.orgId, portal, model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      ok: false, durationMs: Date.now() - started, ...row,
    }).catch((e) => console.error(`[${ref}] usage log failed ${safeDetail(e)}`));

  let result: Awaited<ReturnType<typeof extractWithGemini>>;
  for (let attempt = 1; ; attempt++) {
    const left = () => READ_BUDGET_MS - (Date.now() - started);
    try { result = await extractWithGemini(images, left()); break; } catch (e) {
      const { code, detail, retry } = classifyReadError(e);
      if (retry && attempt < 2 && left() > MIN_RETRY_MS) { await new Promise((r) => setTimeout(r, 1000)); continue; }
      await log({ ok: false, error: `[${ref}] ${code}: ${detail}` });
      throw new HttpError(502, code);
    }
  }

  const { images: pages, data_page: data } = result.raw;
  const problem = pageProblem(pages, data.passport_number, data.mrz_line2);
  if (problem) {
    await log({ ok: false, error: `[${ref}] ${problem}`, tokensIn: result.usage.tokensIn, tokensOut: result.usage.tokensOut });
    throw new HttpError(422, problem);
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
