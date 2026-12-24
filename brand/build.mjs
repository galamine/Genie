/**
 * Genie brand assets, generated from ONE geometry so symbol, wordmark and icons stay aligned.
 *   node brand/build.mjs      → brand/svg/*.svg, brand/png/*.png, apps/extension/public/icons/*.png, brand/index.html
 *
 * Grid (wordmark units): stroke S = 10, x-height runs y 34→70 (visible 29→75), i-dot centre y = 19, r = 7.
 * Symbol: four curling arms with blob ends (same stroke S), floating gold dot of the SAME radius placed on the
 * SAME line as the i-dot. Symbol is optically centred on the x-height and sits 2·S left of the g.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const C = { ink: '#0b0b0f', gold: '#e9b949', white: '#ffffff', paper: '#f7f6f2' };
const S = 10, DOT_R = 7, DOT_Y = 19;

// ---- Wordmark (lowercase genie; the i melts into the final e) ----
const wordPaths = [
  '<circle cx="20" cy="50" r="16"/>',                     // g bowl
  '<path d="M36 34V72C36 86 26 92 12 88"/>',               // g stem + round tail
  '<path d="M47 50H78A16 16 0 1 0 72 63"/>',               // e
  '<path d="M90 70V48A14 14 0 0 1 118 48V70"/>',           // n
  '<path d="M132 36V58C132 70 142 72 150 63"/>',           // i stem flowing into e
  '<path d="M149 50H180A16 16 0 1 0 174 63"/>',            // e
].join('');
const word = (ink, dot) => `<g fill="none" stroke="${ink}" stroke-width="${S}" stroke-linecap="round" stroke-linejoin="round">${wordPaths}</g><circle cx="132" cy="${DOT_Y}" r="${DOT_R}" fill="${dot}"/>`;
const WORD_BOX = { x: -6, y: 6, w: 196, h: 92 }; // tight box incl. dot and g tail

// ---- Symbol (fluid spark): a four-point sparkle with blob tips and soft concave sides, plus the floating wish ----
// Local coords centred at 0,0 = the x-height centre in the lockup. Vertical axis longer than horizontal (classic sparkle).
const RV = 31, RH = 22.5;
const SYM_DOT = { x: 18, y: DOT_Y - 52 };      // same height and radius as the i-dot in the lockup
const BBOX = { x: -RH - 2.5, y: SYM_DOT.y - DOT_R, x2: SYM_DOT.x + DOT_R, y2: RV + 1.5 };
const symbol = (ink, dot, w = 0) => {
  const k = 3.6 + w * 1.3, tr = 5.4 + w, dr = DOT_R + w * 0.6;
  const body = `M0 ${-RV}Q${k} ${-k} ${RH} 0Q${k} ${k} 0 ${RV}Q${-k} ${k} ${-RH} 0Q${-k} ${-k} 0 ${-RV}Z`;
  const tips = [[0, -RV + tr - 1.5], [RH - tr + 1.5, 0], [0, RV - tr + 1.5], [-RH + tr - 1.5, 0]]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${tr}"/>`).join('');
  return `<g fill="${ink}"><path d="${body}"/>${tips}<circle cx="0" cy="0" r="${k + 1.4}"/></g><circle cx="${SYM_DOT.x}" cy="${SYM_DOT.y}" r="${dr}" fill="${dot}"/>`;
};
const SYM_CY = 52;                               // centred on the x-height
const SYM_CX = -1 - 2 * S - BBOX.x2;             // 2·S gap before the g
const SYM_VB = `${BBOX.x - 2} ${BBOX.y - 2} ${BBOX.x2 - BBOX.x + 4} ${BBOX.y2 - BBOX.y + 4}`;

const svg = (vb, body, label) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="${label}">${body}</svg>\n`;

const files = {
  'genie-wordmark.svg': svg(`${WORD_BOX.x} ${WORD_BOX.y} ${WORD_BOX.w} ${WORD_BOX.h}`, word(C.ink, C.gold), 'genie'),
  'genie-wordmark-white.svg': svg(`${WORD_BOX.x} ${WORD_BOX.y} ${WORD_BOX.w} ${WORD_BOX.h}`, word(C.white, C.gold), 'genie'),
  'genie-wordmark-mono.svg': svg(`${WORD_BOX.x} ${WORD_BOX.y} ${WORD_BOX.w} ${WORD_BOX.h}`, word(C.ink, C.ink), 'genie'),
  'genie-symbol.svg': svg(SYM_VB, symbol(C.ink, C.gold), 'genie symbol'),
  'genie-symbol-white.svg': svg(SYM_VB, symbol(C.white, C.gold), 'genie symbol'),
  'genie-symbol-mono.svg': svg(SYM_VB, symbol(C.ink, C.ink), 'genie symbol'),
};

// Horizontal lockup
const lockup = (ink, dot) => `<g transform="translate(${SYM_CX} ${SYM_CY})">${symbol(ink, dot)}</g>${word(ink, dot)}`;
const LX = SYM_CX + BBOX.x - 2;
files['genie-lockup.svg'] = svg(`${LX} ${WORD_BOX.y} ${WORD_BOX.x + WORD_BOX.w - LX} ${WORD_BOX.h}`, lockup(C.ink, C.gold), 'genie');
files['genie-lockup-white.svg'] = svg(`${LX} ${WORD_BOX.y} ${WORD_BOX.x + WORD_BOX.w - LX} ${WORD_BOX.h}`, lockup(C.white, C.gold), 'genie');

// Stacked lockup (symbol centred over wordmark, gap 2·S)
const STACK_SYM_Y = WORD_BOX.y - 2 * S - BBOX.y2;
files['genie-lockup-stacked.svg'] = svg(`${WORD_BOX.x} ${STACK_SYM_Y + BBOX.y - 4} ${WORD_BOX.w} ${WORD_BOX.y + WORD_BOX.h - (STACK_SYM_Y + BBOX.y - 4)}`,
  `<g transform="translate(87 ${STACK_SYM_Y})">${symbol(C.ink, C.gold)}</g>${word(C.ink, C.gold)}`, 'genie');

// App tile (favicon / extension icon). Small sizes get a heavier stroke so the arms survive 16 px.
const tile = (bg, ink, dot, px) => {
  const w = px <= 16 ? 3 : px <= 32 ? 1.6 : 0;          // heavier at tiny sizes so it survives 16 px
  const pad = px <= 16 ? 4 : 6.5;
  const bw = BBOX.x2 - BBOX.x, bh = BBOX.y2 - BBOX.y;
  const sc = Math.min((48 - 2 * pad) / bw, (48 - 2 * pad) / bh);
  const tx = 24 - ((BBOX.x + BBOX.x2) / 2) * sc, ty = 24 - ((BBOX.y + BBOX.y2) / 2) * sc;
  return svg('0 0 48 48', `<rect width="48" height="48" rx="${px <= 16 ? 11 : 13}" fill="${bg}"/><g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${sc.toFixed(4)})">${symbol(ink, dot, w)}</g>`, 'genie');
};
files['genie-tile.svg'] = tile(C.ink, C.white, C.gold, 128);
files['genie-tile-gold.svg'] = tile(C.gold, C.ink, C.white, 128);
files['genie-tile-light.svg'] = tile(C.paper, C.ink, C.gold, 128);

mkdirSync(resolve(root, 'svg'), { recursive: true });
for (const [name, body] of Object.entries(files)) writeFileSync(resolve(root, 'svg', name), body);

// Preview sheet
const card = (title, name, bg = '#fff', h = 90) => `<figure style="margin:0;background:${bg};border-radius:16px;padding:22px;display:grid;place-items:center;gap:10px;border:1px solid #eceef2">
  <img src="svg/${name}" style="height:${h}px;max-width:100%"><figcaption style="font:12px system-ui;color:${bg === C.ink ? '#bbb' : '#666'}">${title}</figcaption></figure>`;
writeFileSync(resolve(root, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Genie brand</title>
<body style="margin:0;padding:32px;background:#f4f4f6;font:14px system-ui">
<h1 style="font-weight:600;margin:0 0 20px">genie · brand sheet</h1>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">
${card('Horizontal lockup', 'genie-lockup.svg', '#fff', 70)}${card('Lockup on ink', 'genie-lockup-white.svg', C.ink, 70)}${card('Stacked lockup', 'genie-lockup-stacked.svg', '#fff', 120)}
${card('Wordmark', 'genie-wordmark.svg')}${card('Wordmark on ink', 'genie-wordmark-white.svg', C.ink)}${card('Wordmark, one colour', 'genie-wordmark-mono.svg')}
${card('Symbol', 'genie-symbol.svg')}${card('Symbol on ink', 'genie-symbol-white.svg', C.ink)}${card('Symbol, one colour', 'genie-symbol-mono.svg')}
${card('App tile (favicon)', 'genie-tile.svg')}${card('Gold tile', 'genie-tile-gold.svg')}${card('Light tile', 'genie-tile-light.svg')}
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
  await page.setContent(`<body style="margin:0;background:transparent">${tile(C.ink, C.white, C.gold, px).replace('<svg ', `<svg width="${px}" height="${px}" `)}</body>`);
  const shot = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
  writeFileSync(resolve(root, 'png', `icon-${px}.png`), shot);
  if (px <= 128) writeFileSync(resolve(extIcons, `icon-${px}.png`), shot);
}
// Web Store small promo tile 440×280
await page.setViewportSize({ width: 440, height: 280 });
await page.setContent(`<body style="margin:0;width:440px;height:280px;background:${C.ink};display:grid;place-items:center">${files['genie-lockup-white.svg'].replace('<svg ', '<svg width="300" ')}</body>`);
writeFileSync(resolve(root, 'png', 'webstore-promo-440x280.png'), await page.screenshot());
await browser.close();
console.log(`wrote ${Object.keys(files).length} SVGs, PNG icons and brand/index.html`);
