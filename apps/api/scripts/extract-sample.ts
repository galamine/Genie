/**
 * Manual extraction check against real scans kept OUTSIDE git (samples/ is git-ignored).
 *   npm run extract:sample -w @genie/api -- samples/front.jpg samples/last.jpg
 *   (the last page is optional; set SUMMARY=1 to print statuses only, without personal data)
 * Needs GEMINI_API_KEY (and optionally GEMINI_MODEL) in apps/api/.env. No database is used.
 * Output contains personal data: it is printed to your terminal only.
 */
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { readPassport } from '../lib/read.js';

const files = process.argv.slice(2);
if (files.length < 1) { console.error('Usage: extract:sample <front> [last] [more images…]'); process.exit(1); }
const mime = (p: string) => ({ '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' })[extname(p).toLowerCase()] ?? 'image/jpeg';
const root = resolve(import.meta.dirname, '../../..');
const load = (p: string) => ({ data: readFileSync(resolve(root, p)), mimeType: mime(p) });

const t = Date.now();
const { raw, usage, careful, verified: result } = await readPassport(files.map(load));
const ms = Date.now() - t;
if (process.env.SUMMARY) {
  // No personal data: field statuses, reasons and value lengths only.
  const fields = Object.fromEntries(Object.entries(result.status).map(([k, v]) => {
    const val = (result.profile as Record<string, unknown>)[k];
    return [k, `${v.status.padEnd(8)} ${val == null ? '(empty)' : '(' + String(val).length + ' chars)'}  ${v.reason}`];
  }));
  console.log(JSON.stringify({ ms, careful, usage, pages: raw.images, mrz: result.mrz, warnings: result.warnings, qualityIssues: raw.quality_issues, fields }, null, 2));
} else {
  console.log(JSON.stringify({ ms, careful, usage, pages: raw.images, ...result }, null, 2));
}
