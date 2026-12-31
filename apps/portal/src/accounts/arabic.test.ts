import { describe, expect, it } from 'vitest';
import { pdfText } from './arabic';

/** What stands on paper from left to right: phrase parts are drawn right to left by the font itself. */
const parts = (s: string) => (pdfText(s) as { text: string; font?: string }[]).map((p) => (p.font ? `<${p.text.replaceAll('\u00A0', ' ')}>` : p.text.replaceAll('\u00A0', ' ')));

describe('Arabic in the PDF', () => {
  it('leaves other text alone', () => expect(pdfText('Blue Lagoon (Kochi) 12')).toBe('Blue Lagoon (Kochi) 12'));
  it('keeps a phrase together, between Latin text', () => expect(parts('Agency شركة النور LLC')).toEqual(['Agency ', '<شركة النور>', ' LLC']));
  it('puts numbers and brackets in right-to-left order without turning the digits', () => {
    expect(parts('شارع 12 مسقط')).toEqual(['<مسقط>', ' ', '12', ' ', '<شارع>']);
    expect(parts('هاتف 9000-0000')).toEqual(['9000-0000', ' ', '<هاتف>']);
    expect(parts('مسقط (عمان)')).toEqual(['(', '<عمان>', ')', ' ', '<مسقط>']);
  });
  it('cuts a long phrase into lines between words, first words first', () => {
    const out = parts(Array.from({ length: 12 }, () => 'السياحة').join(' '));
    expect(out).toContain('\n');
    expect(out.join('').match(/السياحة/g)).toHaveLength(12);
  });
  it('keeps the lines of an address', () => expect(parts('مسقط\nTel 1')).toEqual(['<مسقط>', '\nTel 1']));
});
