/**
 * Manual extraction check against real scans kept OUTSIDE git (samples/ is git-ignored).
 *   npm run extract:sample -w @genie/api -- samples/front.jpg samples/last.jpg
 *   (any number of images; set SUMMARY=1 to print statuses only, without personal data)
 * Needs GEMINI_API_KEY (and optionally GEMINI_MODEL) in apps/api/.env. No database is used.
 * Output contains personal data: it is printed to your terminal only.
 */
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { extractWithGemini } from '../lib/gemini.js';
import { verify } from '../lib/verify.js';

const files = process.argv.slice(2);
if (files.length < 2) { console.error('Usage: extract:sample <image> <image> [more images…]'); process.exit(1); }
const mime = (p: string) => ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' })[extname(p).toLowerCase()] ?? 'image/jpeg';
const root = resolve(import.meta.dirname, '../../..');
const load = (p: string) => ({ data: readFileSync(resolve(root, p)), mimeType: mime(p) });

const t = Date.now();
const { raw, usage } = await extractWithGemini(files.map(load));
const result = verify(raw);
const ms = Date.now() - t;
if (process.env.SUMMARY) {
  // No personal data: field statuses, reasons and value lengths only.
  const fields = Object.fromEntries(Object.entries(result.status).map(([k, v]) => {
    const val = (result.profile as Record<string, unknown>)[k];
    return [k, `${v.status.padEnd(8)} ${val == null ? '(empty)' : '(' + String(val).length + ' chars)'}  ${v.reason}`];
  }));
  console.log(JSON.stringify({ ms, usage, pages: raw.images, mrz: result.mrz, warnings: result.warnings, qualityIssues: raw.quality_issues, fields }, null, 2));
} else {
  console.log(JSON.stringify({ ms, usage, pages: raw.images, ...result }, null, 2));
}
