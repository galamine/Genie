// Fictional SPECIMEN passport pages for testing extraction. Plain layout on purpose: not a copy of any real passport.
// node apps/extension/test/tools/make-specimen.mjs   -> samples/specimen-front.jpg, samples/specimen-last.jpg
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../samples');
mkdirSync(out, { recursive: true });

const cd = (s) => String([...s].reduce((n, c, i) => n + (c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3], 0) % 10);
const num = 'Z4821937<', dob = '900314', exp = '290620', opt = '<'.repeat(14);
const l1 = 'P<INDNAIR<<RAHUL<KRISHNAN'.padEnd(44, '<');
const a = num + cd(num), b = dob + cd(dob), c = exp + cd(exp), d = opt + cd(opt);
const l2 = `${a}IND${b}M${c}${d}${cd(a + b + c + d)}`;
if (l1.length !== 44 || l2.length !== 44) throw new Error('bad MRZ length');

const f = (k, v) => `<div class="f"><small>${k}</small><b>${v}</b></div>`;
const page = (title, body, foot = '') => `<style>
*{box-sizing:border-box}body{margin:0;width:1400px;height:980px;background:#eef1ea;font-family:Arial;color:#1b1b1b;padding:44px;position:relative;overflow:hidden}
h1{font-size:28px;margin:0 0 26px}.g{display:grid;grid-template-columns:1fr 1fr;gap:20px 40px}.f small{display:block;font-size:17px;color:#555}.f b{font-size:28px}
.ph{width:290px;height:370px;border:3px dashed #888;display:grid;place-items:center;font-size:24px;color:#777}.row{display:flex;gap:44px}
.wm{position:absolute;left:180px;top:380px;font-size:150px;font-weight:700;color:rgba(190,30,30,.12);transform:rotate(-18deg)}
.mrz{position:absolute;left:0;right:0;bottom:0;background:#fff;padding:26px 44px;font:bold 45px/1.5 Consolas,monospace;white-space:pre}</style>
<h1>${title}</h1>${body}<div class="wm">SPECIMEN</div>${foot}`;
const front = page('SPECIMEN: TEST DATA, NOT A TRAVEL DOCUMENT', `<div class="row"><div class="ph">NO PHOTO</div><div class="g" style="flex:1">
${f('Type', 'P')}${f('Country code', 'IND')}${f('Passport No.', 'Z4821937')}${f('Nationality', 'INDIAN')}${f('Surname', 'NAIR')}${f('Given Name(s)', 'RAHUL KRISHNAN')}
${f('Date of Birth', '14/03/1990')}${f('Sex', 'M')}${f('Place of Birth', 'KOCHI, KERALA')}${f('Place of Issue', 'COCHIN')}${f('Date of Issue', '21/06/2019')}${f('Date of Expiry', '20/06/2029')}</div></div>`,
  `<div class="mrz">${l1.replace(/</g, '&lt;')}\n${l2.replace(/</g, '&lt;')}</div>`);
const last = page('SPECIMEN: TEST DATA, NOT A TRAVEL DOCUMENT', `<div class="g" style="grid-template-columns:1fr;gap:34px">
${f('Name of Father / Legal Guardian', 'KRISHNAN NAIR')}${f('Name of Mother', 'LATHA NAIR')}${f('Name of Spouse', '&nbsp;')}${f('Address', '12 EXAMPLE ROAD, SAMPLE NAGAR<br>KOCHI, PIN 000000, KERALA, INDIA')}</div>`);

const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1400, height: 980 } });
for (const [n, html] of [['front', front], ['last', last]]) {
  await p.setContent(html);
  await p.screenshot({ path: resolve(out, `specimen-${n}.jpg`), type: 'jpeg', quality: 88 });
}
await browser.close();
console.log('wrote specimen-front.jpg and specimen-last.jpg to', out);
