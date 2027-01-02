import { describe, expect, it } from 'vitest';
import { countryLabel } from './countries.js';
import { amountText, money, parseAmount } from './money.js';

const plain = (s: string) => s.replace(/\s/g, ' ');
describe('money', () => {
  it('reads what people type, exactly', () => {
    expect(parseAmount('8,500', 'INR')).toBe(850_000);
    expect(parseAmount(' 8500.5 ', 'INR')).toBe(850_050);
    expect(parseAmount('1.15', 'INR')).toBe(115); // 1.15 * 100 is 114.99999999999999
    expect(parseAmount('8.125', 'OMR')).toBe(8_125);
    expect(parseAmount('-200', 'INR')).toBe(-20_000);
    expect(parseAmount('-0', 'INR')).toBe(0);
  });
  it('refuses anything it cannot store exactly', () => {
    for (const bad of ['', 'abc', '1.234', '1e5', '--1', '99999999999']) expect(parseAmount(bad, 'INR')).toBeNull();
  });
  it('shows amounts', () => {
    expect([money(850_000, 'INR'), money(850_050, 'INR'), money(12_345_600, 'INR'), plain(money(8_125, 'OMR'))]).toEqual(['₹8,500', '₹8,500.50', '₹1,23,456', 'OMR 8.125']);
    expect([money(850_000, 'INR', true), plain(money(151_000, 'OMR', true)), money(0, 'INR', true)]).toEqual(['₹8,500.00', 'OMR 151.000', '₹0.00']);
    expect([amountText(850_000, 'INR'), amountText(850_050, 'INR'), amountText(100_000, 'INR')]).toEqual(['8500', '8500.50', '1000']);
  });
  it('names countries, and leaves passport-only codes alone', () => {
    expect([countryLabel('IND'), countryLabel('GBD'), countryLabel(null)]).toEqual(['India', 'GBD', '']);
  });
});
