// Fictional SPECIMEN passport pages for testing extraction. Plain layout on purpose: not a copy of any real passport.
// node apps/extension/test/tools/make-specimen.mjs
//   -> samples/specimen-{front,last}.jpg      clean, upright
//   -> samples/specimen-1-{front,last}.jpg    phone-photo look: sideways, dim, slightly soft
//   -> samples/specimen-2-{front,last}.jpg    same look; no surname printed, married
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../samples');
mkdirSync(out, { recursive: true });

const RAHUL = { no: 'Z4821937', surname: 'NAIR', given: 'RAHUL KRISHNAN', sex: 'M', dob: '14/03/1990', pob: 'KOCHI, KERALA', poi: 'COCHIN', issued: '21/06/2019', expires: '20/06/2029',
  father: 'KRISHNAN NAIR', mother: 'LATHA NAIR', spouse: '', address: '12 EXAMPLE ROAD, SAMPLE NAGAR<br>KOCHI, PIN 000000, KERALA, INDIA' };
const MEERA = { no: 'Y7300158', surname: '', given: 'MEERA LAKSHMI', sex: 'F', dob: '02/09/1987', pob: 'CHENNAI, TAMIL NADU', poi: 'CHENNAI', issued: '11/01/2024', expires: '10/01/2034',
  father: 'SURESH KUMAR', mother: 'PADMA SURESH', spouse: 'ARJUN PRASAD', address: '45 SPECIMEN STREET, TEST COLONY<br>CHENNAI, PIN 000000, TAMIL NADU, INDIA' };

const cd = (s) => String([...s].reduce((n, c, i) => n + (c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3], 0) % 10);
const yymmdd = (d) => d.slice(8, 10) + d.slice(3, 5) + d.slice(0, 2);
function mrz(p) {
  const names = [p.surname, p.given].filter(Boolean).map((n) => n.replace(/ /g, '<')).join('<<');
  const l1 = `P<IND${names}`.padEnd(44, '<');
  const num = p.no.padEnd(9, '<'), dob = yymmdd(p.dob), exp = yymmdd(p.expires), opt = '<'.repeat(14);
  const a = num + cd(num), b = dob + cd(dob), c = exp + cd(exp), d = opt + cd(opt);
  const l2 = `${a}IND${b}${p.sex}${c}${d}${cd(a + b + c + d)}`;
  if (l1.length !== 44 || l2.length !== 44) throw new Error('bad MRZ length');
  return [l1, l2];
}

const f = (k, v) => `<div class="f"><small>${k}</small><b>${v || '&nbsp;'}</b></div>`;
const sheet = (body, foot = '') => `<style>
*{box-sizing:border-box}.page{width:1400px;height:980px;background:#eef1ea;font-family:Arial;color:#1b1b1b;padding:44px;position:relative;overflow:hidden}
h1{font-size:28px;margin:0 0 26px}.g{display:grid;grid-template-columns:1fr 1fr;gap:20px 40px}.f small{display:block;font-size:17px;color:#555}.f b{font-size:28px}
.ph{width:290px;height:370px;border:3px dashed #888;display:grid;place-items:center;font-size:24px;color:#777}.row{display:flex;gap:44px}
.wm{position:absolute;left:180px;top:380px;font-size:150px;font-weight:700;color:rgba(190,30,30,.12);transform:rotate(-18deg)}
.mrz{position:absolute;left:0;right:0;bottom:0;background:#fff;padding:26px 44px;font:bold 45px/1.5 Consolas,monospace;white-space:pre}</style>
<div class="page"><h1>SPECIMEN: TEST DATA, NOT A TRAVEL DOCUMENT</h1>${body}<div class="wm">SPECIMEN</div>${foot}</div>`;
const front = (p) => sheet(`<div class="row"><div class="ph">NO PHOTO</div><div class="g" style="flex:1">
${f('Type', 'P')}${f('Country code', 'IND')}${f('Passport No.', p.no)}${f('Nationality', 'INDIAN')}${f('Surname', p.surname)}${f('Given Name(s)', p.given)}
${f('Date of Birth', p.dob)}${f('Sex', p.sex)}${f('Place of Birth', p.pob)}${f('Place of Issue', p.poi)}${f('Date of Issue', p.issued)}${f('Date of Expiry', p.expires)}</div></div>`,
  `<div class="mrz">${mrz(p).join('\n').replace(/</g, '&lt;')}</div>`);
const last = (p) => sheet(`<div class="g" style="grid-template-columns:1fr;gap:34px">
${f('Name of Father / Legal Guardian', p.father)}${f('Name of Mother', p.mother)}${f('Name of Spouse', p.spouse)}${f('Address', p.address)}</div>`);

const clean = (html) => ({ width: 1400, height: 980, html: `<body style="margin:0">${html}</body>` });
const phone = (html) => ({ width: 1120, height: 1540, html: `<body style="margin:0;background:#4a4f57;overflow:hidden">
<div style="position:absolute;left:-140px;top:280px;transform:rotate(91.5deg);filter:brightness(.72) contrast(.9) blur(.7px)">${html}</div>
<div style="position:absolute;inset:0;background:radial-gradient(circle at 75% 20%,rgba(255,255,255,.28),transparent 32%),linear-gradient(200deg,transparent 45%,rgba(0,0,0,.3))"></div></body>` });

const files = {
  'specimen-front': clean(front(RAHUL)), 'specimen-last': clean(last(RAHUL)),
  'specimen-1-front': phone(front(RAHUL)), 'specimen-1-last': phone(last(RAHUL)),
  'specimen-2-front': phone(front(MEERA)), 'specimen-2-last': phone(last(MEERA)),
};
const browser = await chromium.launch();
const p = await browser.newPage();
for (const [name, s] of Object.entries(files)) {
  await p.setViewportSize({ width: s.width, height: s.height });
  await p.setContent(s.html);
  await p.screenshot({ path: resolve(out, `${name}.jpg`), type: 'jpeg', quality: 80 });
}
await browser.close();
console.log(`wrote ${Object.keys(files).length} specimen pages to`, out);
