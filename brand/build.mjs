/**
 * Genie brand assets, generated from ONE geometry. The logo is the wordmark; there is no separate symbol.
 *   node brand/build.mjs      → brand/svg/*.svg, brand/png/*.png, brand/index.html,
 *                               apps/extension/public/icons/*.png, apps/portal/public/*.svg
 *
 * Grid: stroke S = 10, bowls r = 18 centred on y = 52 (x-height 34→70), gold spark over the i at y = 11.
 * Browsers need a square icon, so the tile is the wordmark's own g with the gold spark.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const C = { ink: '#0b0b0f', gold: '#e9b949', white: '#ffffff' };
const S = 10;

// ---- Letters ----
const G = '<circle cx="20" cy="52" r="18"/><path d="M38 34V72A18 18 0 0 1 6 83.3"/>';
const e = (cx) => `<path d="M${cx - 18} 52H${cx + 18}A18 18 0 1 0 ${cx + 10} 67"/>`;
const N = '<path d="M104 34V70M104 52A17 17 0 0 1 138 52V70"/>';
const I = '<path d="M154 34V70"/>';
const strokes = (ink, body, w = S) => `<g fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
/** Four-point spark, 21 × 28 at scale 1. SparkGlyph in the extension's icons.tsx uses the same path. */
const spark = (x, y, fill, scale = 1) => `<path transform="translate(${x} ${y}) scale(${scale})" fill="${fill}" d="M0 -14Q1.5 -1.5 10.5 0Q1.5 1.5 0 14Q-1.5 1.5 -10.5 0Q-1.5 -1.5 0 -14Z"/>`;

const svg = (vb, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="genie">${body}</svg>\n`;
const word = (ink, dot) => svg('-5 -5 218 103', strokes(ink, G + e(71) + N + I + e(187)) + spark(154, 11, dot));

// ---- App tile (favicon / extension icon). Small sizes get less padding and a heavier stroke so they survive 16 px. ----
const tile = (px) => {
  const small = px <= 32, sc = small ? 0.49 : 0.42;
  return svg('0 0 48 48', `<rect width="48" height="48" rx="${small ? 11 : 13}" fill="${C.ink}"/><g transform="translate(${24 - 30 * sc} ${24 - 52.5 * sc}) scale(${sc})">${strokes(C.white, G, small ? 12 : S)}${spark(53, 24, C.gold, small ? 1.25 : 1.1)}</g>`);
};

const files = {
  'genie-wordmark.svg': word(C.ink, C.gold),
  'genie-wordmark-white.svg': word(C.white, C.gold),
  'genie-wordmark-mono.svg': word(C.ink, C.ink),
  'genie-tile.svg': tile(128),
};

mkdirSync(resolve(root, 'svg'), { recursive: true });
for (const [name, body] of Object.entries(files)) writeFileSync(resolve(root, 'svg', name), body);
const portal = resolve(root, '../apps/portal/public');
mkdirSync(portal, { recursive: true });
writeFileSync(resolve(portal, 'genie-wordmark.svg'), files['genie-wordmark.svg']);
writeFileSync(resolve(portal, 'genie-tile.svg'), tile(32)); // shown as a browser tab icon

// Preview sheet
const card = (title, name, bg = '#fff', h = 90) => `<figure style="margin:0;background:${bg};border-radius:16px;padding:22px;display:grid;place-items:center;gap:10px;border:1px solid #eceef2">
  <img src="svg/${name}" style="height:${h}px;max-width:100%"><figcaption style="font:12px system-ui;color:${bg === C.ink ? '#bbb' : '#666'}">${title}</figcaption></figure>`;
writeFileSync(resolve(root, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Genie brand</title>
<body style="margin:0;padding:32px;background:#f4f4f6;font:14px system-ui">
<h1 style="font-weight:600;margin:0 0 20px">genie · brand sheet</h1>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">
${card('Wordmark', 'genie-wordmark.svg')}${card('Wordmark on ink', 'genie-wordmark-white.svg', C.ink)}${card('Wordmark, one colour', 'genie-wordmark-mono.svg')}
${card('App tile (browser icon)', 'genie-tile.svg')}
</div>
<h2 style="font-weight:600;margin:28px 0 12px">Favicon sizes</h2>
<div style="display:flex;gap:18px;align-items:end">${[16, 32, 48, 128].map((s) => `<div style="text-align:center"><img src="png/icon-${s}.png" width="${s}" height="${s}"><div style="font-size:11px;color:#666">${s}px</div></div>`).join('')}</div>
</body>`);

// PNGs (extension icons + favicon sizes + Web Store tile) rendered with the bundled Chromium.
const { chromium } = await import('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
mkdirSync(resolve(root, 'png'), { recursive: true });
const extIcons = resolve(root, '../apps/extension/public/icons');
mkdirSync(extIcons, { recursive: true });
for (const px of [16, 32, 48, 128, 512]) {
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<body style="margin:0;background:transparent">${tile(px).replace('<svg ', `<svg width="${px}" height="${px}" `)}</body>`);
  const shot = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
  writeFileSync(resolve(root, 'png', `icon-${px}.png`), shot);
  if (px <= 128) writeFileSync(resolve(extIcons, `icon-${px}.png`), shot);
}
// Web Store small promo tile 440×280
await page.setViewportSize({ width: 440, height: 280 });
await page.setContent(`<body style="margin:0;width:440px;height:280px;background:${C.ink};display:grid;place-items:center">${files['genie-wordmark-white.svg'].replace('<svg ', '<svg width="300" ')}</body>`);
writeFileSync(resolve(root, 'png', 'webstore-promo-440x280.png'), await page.screenshot());
await browser.close();
console.log(`wrote ${Object.keys(files).length} SVGs, PNG icons and brand/index.html`);
