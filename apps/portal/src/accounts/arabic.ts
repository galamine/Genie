/**
 * Arabic for the PDF. The PDF library draws a phrase of Arabic letters correctly, but puts separate words, numbers and
 * brackets in left-to-right order, and its own font has no Arabic. So each Arabic phrase is cut into parts here,
 * and the parts are given in the order they appear on paper.
 */
export interface Part { text: string; font?: 'Arabic' }
const AR = '\\u0600-\\u065F\\u066A-\\u06EF\\u06FA-\\u06FF\\u0750-\\u077F\\uFB50-\\uFDFF\\uFE70-\\uFEFF', DIGIT = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';
/** From the first Arabic letter to the last one, with the numbers and signs in between and right after it. */
const PHRASE = new RegExp(`\\(?[${AR}](?:[^\\n${AR}A-Za-z\\u00C0-\\u024F]*[${AR}${DIGIT}])*\\)?`, 'g');
const PIECES = new RegExp(`[${AR}]+(?: [${AR}]+)*|[${DIGIT}]+(?:[.,/:-][${DIGIT}]+)*|[^]`, 'g');
const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[' };
const LINE = 42;

export const hasArabic = (s: string) => new RegExp(`[${AR}\\u0660-\\u0669]`).test(s);

/** A phrase stays on one line, so a long one is cut into lines between words. */
function lines(phrase: string): string[] {
  const out = [''];
  for (const word of phrase.split(' ')) {
    if (out.at(-1) && out.at(-1)!.length + word.length >= LINE) out.push(word); else out[out.length - 1] += (out.at(-1) ? ' ' : '') + word;
  }
  return out;
}

const drawn = (line: string): Part[] => (line.match(PIECES) ?? []).reverse().map((piece) => {
  const text = (MIRROR[piece] ?? piece).replaceAll(' ', '\u00A0');
  return hasArabic(piece) ? { text, font: 'Arabic' } : { text };
});

/** Text for the PDF: unchanged when it has no Arabic. */
export function pdfText(s: string): string | Part[] {
  if (!hasArabic(s)) return s;
  const out: Part[] = [];
  let at = 0;
  for (const m of s.matchAll(PHRASE)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    lines(m[0]).forEach((line, i) => { if (i) out.push({ text: '\n' }); out.push(...drawn(line)); });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out;
}
