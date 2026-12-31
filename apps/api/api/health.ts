import { json, preflight, safeDetail } from '../lib/http.js';
import { removeUnbilled } from '../lib/ledger.js';

export const OPTIONS = preflight;

/** Also the version kill switch: extensions below minExtensionVersion must update before filling. */
export async function GET(req: Request) {
  // The daily job in vercel.json. It shares this file because of the 12-function limit. It only removes what has already
  // expired, so it does no harm if someone else calls it.
  if (req.headers.get('user-agent')?.startsWith('vercel-cron/')) {
    try { await removeUnbilled(); } catch (e) { console.error(`daily clean-up failed ${safeDetail(e)}`); return json(req, { ok: false }, 500); }
  }
  return json(req, {
    ok: true,
    minExtensionVersion: process.env.MIN_EXTENSION_VERSION || '0.1.0',
    latestExtensionVersion: process.env.LATEST_EXTENSION_VERSION || '0.1.0',
  });
}
