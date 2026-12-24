import { json, preflight } from '../lib/http.js';

export const OPTIONS = preflight;

/** Also the version kill switch: extensions below minExtensionVersion must update before filling. */
export function GET(req: Request) {
  return json(req, {
    ok: true,
    minExtensionVersion: process.env.MIN_EXTENSION_VERSION || '0.1.0',
    latestExtensionVersion: process.env.LATEST_EXTENSION_VERSION || '0.1.0',
  });
}
