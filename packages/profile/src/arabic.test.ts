import { describe, expect, it } from 'vitest';
import { cleanArabic, needsArabic } from './arabic.js';

describe('Arabic names', () => {
  it('keeps standard letters and single spaces only', () => {
    expect(cleanArabic('  مُحَمَّد   عَلِي ')).toBe('محمد علي');
    expect(cleanArabic('علی کریم')).toBe('علي كريم'); // Persian and Urdu forms
    expect(cleanArabic('Ali 12')).toBeNull();
    expect(cleanArabic(null)).toBeNull();
  });
  it('is for every passport but the Indian one', () => expect([needsArabic('PAK'), needsArabic('IND'), needsArabic(null)]).toEqual([true, false, false]));
});
