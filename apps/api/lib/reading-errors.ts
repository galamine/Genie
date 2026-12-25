import type { RawExtraction } from './gemini.js';
import type { ErrorCode } from './profile.js';

type RawPage = RawExtraction['images'][number];

/**
 * Turns a Gemini failure into an operator-facing code plus a log detail.
 * The detail is built from status codes only: raw messages can quote the model's reply, which holds passport data.
 */
export function classifyReadError(e: unknown): { code: ErrorCode; detail: string; retry: boolean } {
  const err = e as { name?: string; message?: string; status?: number };
  const name = err?.name ?? 'unknown', msg = err?.message ?? '', status = err?.status;
  if (/API_KEY_INVALID|API key|GEMINI_API_KEY/i.test(msg)) return { code: 'SERVICE_SETUP', detail: 'gemini key missing or rejected', retry: false };
  if (status === 401 || status === 403) return { code: 'SERVICE_SETUP', detail: `gemini access denied (${status})`, retry: false };
  if (status === 404) return { code: 'SERVICE_SETUP', detail: 'gemini model not found (404)', retry: false };
  if (status === 429 || status === 503) return { code: 'SERVICE_BUSY', detail: `gemini busy (${status})`, retry: true };
  if (status === 504 || /abort|timeout/i.test(name) || /timed? ?out|aborted/i.test(msg)) return { code: 'SERVICE_TIMEOUT', detail: 'gemini timeout', retry: false };
  if (status === 400) return { code: 'READ_FAILED', detail: 'gemini rejected the request (400)', retry: false };
  return { code: 'READ_FAILED', detail: `${name}${status ? ` (${status})` : ''}`, retry: true };
}

/** Wrong pages uploaded: tell the operator which one to replace instead of returning a form full of blanks. */
export function pageProblem(pages: RawPage[], passportNumber: string | null, mrz: string | null): ErrorCode | null {
  const types = pages.map((p) => p.page_type);
  if (types.length >= 2 && types.every((t) => t === 'data_page')) return 'TWO_FRONT_PAGES';
  if (!types.includes('data_page') && !passportNumber && !mrz) return 'NO_PHOTO_PAGE';
  return null;
}
