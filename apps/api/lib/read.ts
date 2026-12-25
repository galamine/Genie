import { extractWithGemini, type ExtractUsage, type RawExtraction } from './gemini.js';
import { classifyReadError, pageProblem } from './reading-errors.js';
import { verify, type VerifyResult } from './verify.js';

/** All attempts together must finish inside maxDuration (60 s, vercel.json). */
const READ_BUDGET_MS = 52_000;
/** Don't start another attempt with less time than this. */
const MIN_ATTEMPT_MS = 25_000;

export interface PassportReading { raw: RawExtraction; verified: VerifyResult; usage: ExtractUsage; careful: boolean }
type Images = Parameters<typeof extractWithGemini>[0];

/**
 * Fast read first. If the MRZ check digits don't hold, read again with full thinking: slower, but better on poor photos.
 * One retry on temporary failures. Throws the last Gemini error if nothing could be read.
 */
export async function readPassport(images: Images, extract = extractWithGemini): Promise<PassportReading> {
  const started = Date.now();
  const left = () => READ_BUDGET_MS - (Date.now() - started);
  const attempt = async (careful: boolean): Promise<PassportReading> => {
    const { raw, usage } = await extract(images, { careful, timeoutMs: left() });
    return { raw, usage, careful, verified: verify(raw) };
  };

  let fast: PassportReading;
  try { fast = await attempt(false); } catch (e) {
    if (!classifyReadError(e).retry || left() < MIN_ATTEMPT_MS) throw e;
    await new Promise((r) => setTimeout(r, 1000));
    return attempt(true);
  }

  const { images: pages, data_page: data } = fast.raw;
  if (fast.verified.mrz.checkDigitsValid || pageProblem(pages, data.passport_number, data.mrz_line2) || left() < MIN_ATTEMPT_MS) return fast;
  try {
    const slow = await attempt(true);
    slow.usage.tokensIn += fast.usage.tokensIn;
    slow.usage.tokensOut += fast.usage.tokensOut;
    return slow;
  } catch { return fast; } // the fast result is still usable: failed checks are flagged for the operator
}
