// Renders the Genie spark mark to the PNG sizes Chrome needs (toolbar, extensions page, Web Store).
// node apps/extension/test/tools/make-icons.mjs
import { chromium } from 'playwright';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/icons');
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24">
  <rect width="24" height="24" rx="${s <= 16 ? 5 : 6.5}" fill="#0b0b0f"/>
  <path d="M12 3.6 13.9 10.1 20.4 12 13.9 13.9 12 20.4 10.1 13.9 3.6 12 10.1 10.1Z" fill="#e9b949"/>
  ${s >= 32 ? '<circle cx="17.9" cy="6.1" r="1.15" fill="#e9b949" opacity=".75"/>' : ''}</svg>`;
const browser = await chromium.launch();
const page = await browser.newPage();
for (const s of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(s)}</body></html>`);
  await page.screenshot({ path: `${out}/icon-${s}.png`, omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
}
await browser.close();
console.log('icons written to', out);
