import { eq } from 'drizzle-orm';
import { db, schema } from '../lib/db.js';
import { handle, HttpError, json, preflight, requireUser, safeDetail } from '../lib/http.js';
import { logPassenger } from '../lib/ledger.js';
import { limitReached } from '../lib/limits.js';
import type { ExtractResponse } from '../lib/profile.js';
import { readPassport, type PassportReading } from '../lib/read.js';
import { classifyReadError, pageProblem } from '../lib/reading-errors.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 2 * 1024 * 1024; // per page, after client-side compression

export const OPTIONS = preflight;

export const POST = handle(async (req, ref) => {
  const user = await requireUser(req);
  const query = new URL(req.url).searchParams, portal = query.get('portal') ?? 'unknown';

  let ledger = false;
  // Optional monthly cap per org
  if (user.orgId) {
    const [org] = await db().select().from(schema.orgs).where(eq(schema.orgs.id, user.orgId)).limit(1);
    if (org && await limitReached(org.id, org.monthlyCap)) throw new HttpError(402, 'LIMIT_REACHED');
    ledger = !!org?.ledger && user.role !== 'genie_admin';
  }

  const form = await req.formData().catch(() => null);
  if (!form) throw new HttpError(400, 'BAD_REQUEST');
  const images: { data: Buffer; mimeType: string }[] = [];
  for (const name of ['front', 'last']) {
    const file = form.get(name);
    if (name === 'last' && file === null) continue; // the last page is optional
    if (!(file instanceof File)) throw new HttpError(400, 'BAD_REQUEST');
    if (!ALLOWED.has(file.type)) throw new HttpError(415, 'FILE_TYPE');
    if (file.size > MAX_BYTES) throw new HttpError(413, 'IMAGE_TOO_LARGE');
    images.push({ data: Buffer.from(await file.arrayBuffer()), mimeType: file.type });
  }

  if (images[1] && images[0].data.equals(images[1].data)) throw new HttpError(422, 'SAME_IMAGE');

  const started = Date.now();
  const log = (row: Partial<typeof schema.extractions.$inferInsert>) =>
    db().insert(schema.extractions).values({
      userId: user.id, orgId: user.orgId, portal, model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      ok: false, durationMs: Date.now() - started, ...row,
    }).catch((e) => console.error(`[${ref}] usage log failed ${safeDetail(e)}`));

  let result: PassportReading;
  try { result = await readPassport(images); } catch (e) {
    const { code, detail } = classifyReadError(e);
    await log({ ok: false, error: `[${ref}] ${code}: ${detail}` });
    throw new HttpError(502, code);
  }

  const { images: pages, data_page: data } = result.raw;
  const problem = pageProblem(pages, data.passport_number, data.mrz_line2);
  if (problem) {
    await log({ ok: false, error: `[${ref}] ${problem}`, tokensIn: result.usage.tokensIn, tokensOut: result.usage.tokensOut });
    throw new HttpError(422, problem);
  }

  const v = result.verified;
  const counts = { verified: 0, review: 0, flagged: 0 };
  for (const s of Object.values(v.status)) counts[s!.status]++;
  await log({ ok: true, model: result.usage.model, tokensIn: result.usage.tokensIn, tokensOut: result.usage.tokensOut, ...counts });

  // The passport log. A read is never lost because of it: the passenger can still be billed without an entry.
  const passenger = ledger
    ? await logPassenger(user.orgId!, user.id, v.profile, query.get('fills') === '1').catch((e) => { console.error(`[${ref}] passport log failed ${safeDetail(e)}`); return null; })
    : null;

  const types = result.raw.images.map((i) => i.page_type);
  const body: ExtractResponse = {
    profile: v.profile,
    status: v.status as ExtractResponse['status'],
    pages: { front: types[0] ?? 'other', last: images[1] ? types[1] ?? 'other' : 'none' },
    warnings: v.warnings,
    mrz: v.mrz,
    passenger,
    arabic: v.arabic,
  };
  return json(req, body);
});
