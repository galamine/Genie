import { describe, expect, it } from 'vitest';
import { readAgencies } from './import';

const TODAY = '2026-12-31', HEAD = ['Agency name', 'Opening balance', 'Balance type', 'Balance date'];
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const read = (rows: any[][], existing: string[] = [], currency: 'INR' | 'OMR' = 'INR') => readAgencies([HEAD, ...rows], currency, existing, TODAY);

describe('agencies from Excel', () => {
  it('reads amounts, advances and dates, and skips empty rows', () => {
    expect(read([['  Blue  Lagoon ', 12500.5, 'Owes us', day('2026-12-01')], [null, '', undefined, null], ['Palm', '8,000', 'advance', '05-11-2026'], ['Zero', 0, 'Advance', '2026-12-31'], ['Plain', -20, null, null]])).toEqual([
      { row: 2, name: 'Blue Lagoon', amount: 1_250_050, date: '2026-12-01', problems: [] },
      { row: 4, name: 'Palm', amount: -800_000, date: '2026-11-05', problems: [] },
      { row: 5, name: 'Zero', amount: 0, date: '2026-12-31', problems: [] },
      { row: 6, name: 'Plain', amount: -2000, date: TODAY, problems: [] },
    ]);
    expect(read([['A', 1.005, '', '']], [], 'OMR')[0].amount).toBe(1005);
    expect(read([['A', 0.1 + 0.2, '', '']])[0].amount).toBe(30);
  });

  it('says what is wrong with each row', () => {
    const problem = (...cells: any[]) => read([cells], ['Known Tours'])[0].problems;
    expect(problem('', 5)).toEqual(['Agency name is missing']);
    expect(problem('KNOWN tours', 5)).toEqual(['This agency is already in Genie']);
    expect(problem('A', 'many')).toEqual(['Opening balance is not an amount in INR']);
    expect(problem('A', null)).toEqual(['Opening balance is not an amount in INR']);
    expect(problem('A', 1.005)).toEqual(['Opening balance is not an amount in INR']);
    expect(problem('A', -5, 'Owes us')[0]).toMatch(/below zero/);
    expect(problem('A', 5, 'maybe')[0]).toMatch(/Balance type/);
    expect(problem('A', 5, '', '31-02-2026')[0]).toMatch(/not a date/);
    expect(problem('A', 5, '', day('2027-01-01'))).toEqual(['Balance date is in the future']);
    expect(read([['A', 1], ['a', 2]]).map((r) => r.problems.length)).toEqual([0, 1]);
  });

  it('finds the headings in another order or under a title, and refuses a sheet without them', () => {
    expect(readAgencies([['Our agencies'], [], ['Date', 'Amount due', 'Travel agency'], [day('2026-12-01'), 10, 'A']], 'INR', [], TODAY)).toEqual([{ row: 4, name: 'A', amount: 1000, date: '2026-12-01', problems: [] }]);
    expect(() => readAgencies([['A', 5]], 'INR', [], TODAY)).toThrow(/heading row/);
    expect(() => read([])).toThrow(/no agencies/);
    expect(() => read(Array.from({ length: 501 }, (_, i) => [`A${i}`, 1]))).toThrow(/up to 500/);
  });
});
